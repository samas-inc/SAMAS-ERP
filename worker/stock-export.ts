import { syncMarketplaceOrders } from "./marketplaces";
import type { Env } from "./index";
import { ikasToken } from "./ikas";
import { query } from "./shopify";

export const channels = ["trendyol", "hepsiburada", "shopify", "ikas"] as const;
type Market = (typeof channels)[number];
type Row = {
  sku: string;
  code: string;
  stock: number;
  reserved: number;
  entries: number;
};
type Target = {
  key: string;
  current: number;
  id?: string;
  location?: string;
  product?: string;
};
type Change = Target & { quantity: number };

export async function balances(env: Env, market: Market) {
  const result = await env.DB.prepare(
    `WITH mappings AS (
    SELECT marketplace AS market, marketplace_sku AS code, product_id FROM marketplace_product_mappings
    UNION ALL SELECT 'shopify',variant,product_id FROM shopify_mappings
    UNION ALL SELECT 'ikas',variant,product_id FROM ikas_mappings
  ), pending AS (
    SELECT COALESCE(m.product_id,s.product_id) AS pid,s.quantity AS qty
    FROM marketplace_shipment_lines s LEFT JOIN mappings m ON m.market=s.marketplace AND m.code=s.marketplace_sku COLLATE NOCASE
    WHERE s.status IN ('new','open','processing','awaiting') AND s.shipped_at IS NULL AND s.cancelled_at IS NULL AND s.stock_deducted=0
    UNION ALL
    SELECT m.product_id,l.value->>'quantity' FROM shopify_orders o, json_each(o.snapshot,'$.lines') l
    JOIN shopify_mappings m ON m.variant=l.value->>'marketplace_sku'
    WHERE l.value->>'status'='new' AND coalesce(l.value->>'archived',0)=0
      AND coalesce(l.value->>'payment_status','') NOT IN ('REFUNDED','VOIDED')
    UNION ALL
    SELECT m.product_id,l.value->>'quantity' FROM ikas_orders o, json_each(o.snapshot,'$.lines') l
    JOIN ikas_mappings m ON m.variant=l.value->>'marketplace_sku'
    WHERE l.value->>'status' IN ('new','preparing') AND l.value->>'order_date'>='2026-12-29T21:00:00.000Z'
  ), totals AS (
    SELECT product_id,SUM(CASE WHEN type='in' THEN quantity ELSE -quantity END) AS stock,COUNT(*) AS entries
    FROM stock_movements GROUP BY product_id
  ), reservations AS (SELECT pid,SUM(qty) AS reserved FROM pending GROUP BY pid)
  SELECT p.sku,m.code,COALESCE(t.stock,0) stock,COALESCE(r.reserved,0) reserved,COALESCE(t.entries,0) entries
  FROM mappings m JOIN products p ON p.id=m.product_id AND p.is_active=1
  LEFT JOIN totals t ON t.product_id=p.id LEFT JOIN reservations r ON r.pid=p.id WHERE m.market=? ORDER BY p.sku`,
  )
    .bind(market)
    .all<Row>();
  return result.results;
}

export function plan(rows: Row[], targets: Target[]) {
  const changes: Change[] = [];
  const skipped: string[] = [];
  for (const row of rows) {
    const matches = targets.filter((t) => t.key === row.code);
    const quantity = Math.max(0, Math.floor(row.stock - row.reserved));
    if (
      !row.entries ||
      matches.length !== 1 ||
      !Number.isSafeInteger(matches[0].current) ||
      !Number.isSafeInteger(quantity) ||
      quantity > 20000
    ) {
      skipped.push(row.code);
      continue;
    }
    if (matches[0].current !== quantity)
      changes.push({ ...matches[0], quantity });
  }
  return { changes, skipped };
}

async function request(
  url: string,
  headers: Record<string, string>,
  payload?: unknown,
) {
  const r = await fetch(url, {
    method: payload ? "POST" : "GET",
    headers: { ...headers, "Content-Type": "application/json" },
    redirect: "manual",
    body: payload ? JSON.stringify(payload) : undefined,
  });
  if (!r.ok) throw Error("API HTTP " + r.status);
  const body = (await r.json()) as Record<string, unknown>;
  if (body.errors) throw Error("API yetkisini ve depo erişimini kontrol edin");
  return body;
}

async function trendyol(env: Env) {
  const id = env.TRENDYOL_SELLER_ID;
  const headers = {
    Authorization:
      "Basic " +
      (env.TRENDYOL_TOKEN ||
        btoa(env.TRENDYOL_API_KEY + ":" + env.TRENDYOL_API_SECRET)),
    "User-Agent": id + " - SelfIntegration",
  };
  const targets: Target[] = [];
  for (let page = 0; page < 12; page++) {
    const body = await request(
      "https://apigw.trendyol.com/integration/product/sellers/" +
        id +
        "/products/approved?size=100&page=" +
        page,
      headers,
    );
    for (const p of body.content as {
      variants: {
        barcode: string;
        archived: boolean;
        blacklisted: boolean;
        locked: boolean;
        stock: { quantity: number };
      }[];
    }[])
      for (const v of p.variants)
        if (!v.archived && !v.blacklisted && !v.locked && v.barcode)
          targets.push({ key: v.barcode, current: v.stock?.quantity });
    if (page + 1 >= Number(body.totalPages ?? 1)) break;
  }
  return {
    targets,
    send: async (items: Change[]) => {
      const result = await request(
        "https://apigw.trendyol.com/integration/inventory/sellers/" +
          id +
          "/products/price-and-inventory",
        headers,
        { items: items.map((t) => ({ barcode: t.key, quantity: t.quantity })) },
      );
      if (!result.batchRequestId)
        throw Error("Trendyol işlem numarası dönmedi");
      return String(result.batchRequestId);
    },
  };
}

async function hepsi(env: Env) {
  const id = env.HEPSIBURADA_MERCHANT_ID;
  const url =
    "https://listing-external.hepsiburada.com/listings/merchantid/" + id;
  const headers = {
    Authorization: "Basic " + btoa(id + ":" + env.HEPSIBURADA_PASSWORD),
    "User-Agent": env.HEPSIBURADA_USERNAME!,
  };
  const targets: Target[] = [];
  for (let offset = 0; offset < 1200; offset += 100) {
    const body = await request(url + "?limit=100&offset=" + offset, headers);
    const listings = body.listings as {
      merchantSku: string;
      hepsiburadaSku: string;
      availableStock: number;
      isLocked: boolean;
    }[];
    for (const v of listings)
      if (v.hepsiburadaSku && !v.isLocked)
        targets.push({
          key: v.merchantSku || v.hepsiburadaSku,
          id: v.hepsiburadaSku,
          current: v.availableStock,
        });
    if (listings.length < 100 || offset + 100 >= Number(body.totalCount)) break;
  }
  return {
    targets,
    send: async (items: Change[]) => {
      const result = await request(
        url + "/stock-uploads",
        headers,
        items.map((t) => ({
          HepsiburadaSku: t.id,
          AvailableStock: t.quantity,
        })),
      );
      const ticket = result.id || result.inventoryUploadId || result.Id;
      if (!ticket) throw Error("Hepsiburada işlem numarası dönmedi");
      return String(ticket);
    },
  };
}

async function shopify(env: Env, rows: Row[]) {
  const targets: Target[] = [];
  for (let i = 0; i < rows.length; i += 50) {
    const { nodes } = await query<{
      nodes: ({
        id: string;
        inventoryItem: {
          id: string;
          tracked: boolean;
          inventoryLevels: {
            nodes: {
              location: {
                id: string;
                isActive: boolean;
                fulfillsOnlineOrders: boolean;
              };
              quantities: { quantity: number }[];
            }[];
          };
        };
      } | null)[];
    }>(
      env,
      'query($ids:[ID!]!){nodes(ids:$ids){... on ProductVariant{id inventoryItem{id tracked inventoryLevels(first:10){nodes{location{id isActive fulfillsOnlineOrders} quantities(names:["available"]){quantity}}}}}}}',
      {
        ids: rows
          .slice(i, i + 50)
          .map((r) => "gid://shopify/ProductVariant/" + r.code),
      },
    );
    for (const v of nodes) {
      if (!v?.inventoryItem?.tracked) continue;
      if (v.inventoryItem.inventoryLevels.nodes.length === 10) continue;
      const levels = v.inventoryItem.inventoryLevels.nodes.filter(
        (l) => l.location.fulfillsOnlineOrders,
      );
      if (levels.length === 1 && levels[0].location.isActive)
        targets.push({
          key: v.id.split("/").pop()!,
          current: levels[0].quantities[0]?.quantity,
          id: v.inventoryItem.id,
          location: levels[0].location.id,
        });
    }
  }
  return {
    targets,
    send: async (items: Change[]) => {
      const result = await query<{
        inventorySetQuantities: {
          userErrors: { message: string }[];
          inventoryAdjustmentGroup: unknown;
        };
      }>(
        env,
        "mutation($input:InventorySetQuantitiesInput!,$key:String!){inventorySetQuantities(input:$input) @idempotent(key:$key){userErrors{message} inventoryAdjustmentGroup{createdAt}}}",
        {
          key: crypto.randomUUID(),
          input: {
            name: "available",
            reason: "correction",
            quantities: items.map((t) => ({
              inventoryItemId: t.id,
              locationId: t.location,
              quantity: t.quantity,
              changeFromQuantity: t.current,
            })),
          },
        },
      );
      if (
        result.inventorySetQuantities.userErrors.length ||
        !result.inventorySetQuantities.inventoryAdjustmentGroup
      )
        throw Error("Shopify stok değişimini reddetti");
      return "";
    },
  };
}

async function ikas(env: Env) {
  const url = "https://api.myikas.com/api/v1/admin/graphql";
  const headers = { Authorization: "Bearer " + (await ikasToken(env)) };
  const targets: Target[] = [];
  for (let page = 1; page <= 12; page++) {
    const body = await request(url, headers, {
      query:
        "{listProductStockLocation(pagination:{page:" +
        page +
        ",limit:100}){count data{deleted productId variantId stockCount stockLocationId}}}",
    });
    const list = (
      body.data as {
        listProductStockLocation: {
          count: number;
          data: {
            deleted: boolean;
            productId: string;
            variantId: string;
            stockCount: number;
            stockLocationId: string;
          }[];
        };
      }
    ).listProductStockLocation;
    for (const v of list.data)
      if (!v.deleted)
        targets.push({
          key: v.variantId,
          current: v.stockCount,
          location: v.stockLocationId,
          product: v.productId,
        });
    if (list.count <= page * 100) break;
    if (page === 12 || !list.data.length) throw Error("Depo listesi eksik");
  }
  return {
    targets,
    send: async (items: Change[]) => {
      const body = await request(url, headers, {
        query:
          "mutation($input:SaveStockLocationsInput!){saveProductStockLocations(input:$input)}",
        variables: {
          input: {
            productStockLocationInputs: items.map((t) => ({
              productId: t.product,
              variantId: t.key,
              stockLocationId: t.location,
              stockCount: t.quantity,
            })),
          },
        },
      });
      if (
        (body.data as { saveProductStockLocations: boolean })
          .saveProductStockLocations !== true
      )
        throw Error("ikas stok değişimini doğrulamadı");
      return "";
    },
  };
}

export async function exportStock(env: Env, market: Market, preview = false) {
  const start = Date.now();
  if (!preview) {
    const lock = await env.DB.prepare(
      "INSERT INTO stock_export(market,started) VALUES(?,?) ON CONFLICT(market) DO UPDATE SET started=excluded.started,report=NULL WHERE started<=?",
    )
      .bind(market, start, start - 300000)
      .run();
    if (!lock.meta.changes)
      return { error: "Tekrar göndermek için 5 dakika bekleyin." };
  }
  let report;
  try {
    // Trendyol normally performs its full order pull every six hours.
    if (!preview) {
      const stale = await env.DB.prepare(
        "SELECT 1 FROM marketplace_sync_state WHERE marketplace='trendyol' AND (last_error IS NOT NULL OR last_sync_at IS NULL OR julianday(last_sync_at)<=julianday('now','-85 minutes'))",
      ).first();
      if (stale) await syncMarketplaceOrders(env, "trendyol");
    }
    const adapter =
      market === "shopify"
        ? await shopify(env, await balances(env, market))
        : market === "ikas"
          ? await ikas(env)
          : market === "trendyol"
            ? await trendyol(env)
            : await hepsi(env);
    const recent = await env.DB.prepare(
      "SELECT COUNT(*) n FROM marketplace_sync_state WHERE marketplace IN ('trendyol','hepsiburada','shopify','ikas') AND last_error IS NULL AND julianday(last_sync_at)>julianday('now','-90 minutes')",
    ).first<number>("n");
    const rows = await balances(env, market);
    const { changes, skipped } = plan(rows, adapter.targets);
    if (preview) return { recent, rows, changes, skipped };
    if (recent !== 4)
      throw Error("Siparişler güncel değil. Önce tümünü eşitleyin.");
    if (!adapter.targets.length && rows.length)
      throw Error("Mağaza stokları okunamadı");
    const ticket = changes.length ? await adapter.send(changes) : "";
    report = { ticket, sent: changes.length, skipped, total: rows.length };
  } catch (e) {
    report = {
      error:
        e instanceof Error &&
        /^(API |Siparişler|Mağaza|Trendyol |Hepsiburada |Shopify |ikas |Depo )/.test(
          e.message,
        )
          ? e.message.slice(0, 160)
          : "Stok aktarımı tamamlanamadı. Mağaza izinlerini kontrol edin.",
    };
  }
  if (!preview)
    await env.DB.prepare(
      "UPDATE stock_export SET report=? WHERE market=? AND started=?",
    )
      .bind(JSON.stringify(report), market, start)
      .run();
  return report;
}
