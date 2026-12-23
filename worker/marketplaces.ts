import type { D1Database } from "@cloudflare/workers-types";

export interface MarketplaceEnv {
  DB: D1Database;
  TRENDYOL_SELLER_ID?: string;
  TRENDYOL_API_KEY?: string;
  TRENDYOL_API_SECRET?: string;
  TRENDYOL_TOKEN?: string;
  HEPSIBURADA_MERCHANT_ID?: string;
  HEPSIBURADA_USERNAME?: string;
  HEPSIBURADA_PASSWORD?: string;
}

type ShipmentLine = {
  packageId: string;
  lineId: string;
  orderNumber: string;
  sku: string;
  quantity: number;
  status: "shipped" | "cancelled";
  occurredAt: string;
};

const asObject = (v: unknown): Record<string, unknown> => v && typeof v === "object" ? v as Record<string, unknown> : {};
const str = (v: unknown) => v == null ? "" : String(v);

async function stableId(value: string) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const hex = [...digest.slice(0, 16)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-5${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

async function marketplaceFetch(url: string, authorization: string, userAgent: string) {
  const response = await fetch(url, { headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json" } });
  if (!response.ok) throw new Error(`Pazaryeri API ${response.status}: ${response.statusText}`);
  return await response.json() as unknown;
}

function trendyolLines(data: unknown, status: "shipped" | "cancelled"): ShipmentLine[] {
  const root = asObject(data);
  const packages = Array.isArray(root.content) ? root.content : Array.isArray(root) ? root : [];
  const result: ShipmentLine[] = [];
  for (const item of packages) {
    const pack = asObject(item);
    const packageId = str(pack.shipmentPackageId ?? pack.id);
    const orderNumber = str(pack.orderNumber ?? pack.orderId);
    const lines = Array.isArray(pack.lines) ? pack.lines : Array.isArray(pack.orderLines) ? pack.orderLines : [];
    for (const rawLine of lines) {
      const line = asObject(rawLine);
      const quantity = Number(line.quantity ?? line.orderLineItemQuantity);
      const sku = str(line.stockCode ?? line.barcode);
      const lineId = str(line.lineId ?? line.orderLineId ?? line.id);
      if (packageId && lineId && sku && quantity > 0) result.push({ packageId, lineId, orderNumber, sku, quantity, status, occurredAt: new Date(Number(pack.packageLastModifiedDate ?? pack.lastModifiedDate ?? Date.now())).toISOString() });
    }
  }
  return result;
}

async function fetchTrendyol(env: MarketplaceEnv): Promise<ShipmentLine[]> {
  if (!env.TRENDYOL_SELLER_ID || (!env.TRENDYOL_TOKEN && (!env.TRENDYOL_API_KEY || !env.TRENDYOL_API_SECRET))) throw new Error("Trendyol API bilgileri yapılandırılmamış.");
  const authorization = `Basic ${env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`)}`;
  const output: ShipmentLine[] = [];
  for (const status of ["shipped", "cancelled"] as const) {
    for (let page = 0; page < 50; page++) {
      const url = new URL(`https://apigw.trendyol.com/integration/order/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/v2/orders`);
      url.searchParams.set("status", status === "shipped" ? "Shipped" : "Cancelled");
      url.searchParams.set("page", String(page)); url.searchParams.set("size", "200");
      url.searchParams.set("orderByField", "PackageLastModifiedDate"); url.searchParams.set("orderByDirection", "DESC");
      const pageData = asObject(await marketplaceFetch(url.toString(), authorization, `${env.TRENDYOL_SELLER_ID} - SelfIntegration`));
      output.push(...trendyolLines(pageData, status));
      const totalPages = Number(pageData.totalPages ?? 1);
      if (page + 1 >= totalPages || !Array.isArray(pageData.content) || pageData.content.length === 0) break;
    }
  }
  return output;
}

function hepsiLines(data: unknown, status: "shipped" | "cancelled"): ShipmentLine[] {
  const root = asObject(data);
  const packages = Array.isArray(root.items) ? root.items : Array.isArray(root) ? root : Array.isArray(root.data) ? root.data : [];
  const result: ShipmentLine[] = [];
  for (const rawPackage of packages) {
    const pack = asObject(rawPackage);
    const packageId = str(pack.packageNumber ?? pack.PackageNumber ?? pack.id ?? pack.Id);
    const orderNumber = str(pack.orderNumber ?? pack.OrderNumber);
    const lines = Array.isArray(pack.items) ? pack.items : Array.isArray(pack.Items) ? pack.Items : Array.isArray(pack.lineItems) ? pack.lineItems : [rawPackage];
    for (const rawLine of lines) {
      const line = asObject(rawLine);
      const quantity = Number(line.quantity ?? line.Quantity);
      const sku = str(line.merchantSku ?? line.MerchantSku ?? line.sku ?? line.Sku);
      const lineId = str(line.id ?? line.Id ?? line.lineItemId ?? line.LineItemId);
      const resolvedPackageId = packageId || str(line.packageNumber ?? line.PackageNumber) || orderNumber;
      if (resolvedPackageId && lineId && sku && quantity > 0) result.push({ packageId: resolvedPackageId, lineId, orderNumber, sku, quantity, status, occurredAt: str(pack.shippedDate ?? pack.ShippedDate ?? line.cancelDate ?? line.CancelDate) || new Date().toISOString() });
    }
  }
  return result;
}

async function fetchHepsiburada(env: MarketplaceEnv): Promise<ShipmentLine[]> {
  if (!env.HEPSIBURADA_MERCHANT_ID || !env.HEPSIBURADA_USERNAME || !env.HEPSIBURADA_PASSWORD) throw new Error("Hepsiburada API bilgileri yapılandırılmamış.");
  const merchantId = encodeURIComponent(env.HEPSIBURADA_MERCHANT_ID);
  const authorization = `Basic ${btoa(`${env.HEPSIBURADA_USERNAME}:${env.HEPSIBURADA_PASSWORD}`)}`;
  const output: ShipmentLine[] = [];
  for (const [path, status] of [["packages/merchantid", "shipped"], ["orders/merchantid", "cancelled"]] as const) {
    for (let offset = 0; offset < 2500; offset += 50) {
      const suffix = status === "shipped" ? `${merchantId}/shipped` : `${merchantId}/cancelled`;
      const url = `https://oms-external.hepsiburada.com/${path}/${suffix}?limit=50&offset=${offset}`;
      const data = await marketplaceFetch(url, authorization, "SAMAS-ERP");
      const lines = hepsiLines(data, status);
      output.push(...lines);
      const root = asObject(data);
      const total = Number(root.totalCount ?? root.totalcount ?? root.total ?? 0);
      if (lines.length === 0 || (total > 0 && offset + 50 >= total)) break;
    }
  }
  return output;
}

async function applyLine(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada", line: ShipmentLine, activatedAt: string) {
  const mapping = await env.DB.prepare("SELECT product_id FROM marketplace_product_mappings WHERE marketplace = ? AND marketplace_sku = ? COLLATE NOCASE")
    .bind(marketplace, line.sku).first<{ product_id: string }>();
  const id = await stableId(`${marketplace}:${line.packageId}:${line.lineId}`);
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT OR IGNORE INTO marketplace_shipment_lines
    (id, marketplace, package_id, line_id, order_number, marketplace_sku, quantity, product_id, status, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)`)
    .bind(id, marketplace, line.packageId, line.lineId, line.orderNumber, line.sku, line.quantity, mapping?.product_id ?? null, now).run();
  // Product mapping can be added after the marketplace first reports the order.
  await env.DB.prepare("UPDATE marketplace_shipment_lines SET product_id = COALESCE(product_id, ?), updated_at = ? WHERE id = ?")
    .bind(mapping?.product_id ?? null, now, id).run();
  const stored = await env.DB.prepare("SELECT product_id, quantity, shipped_at, cancelled_at, stock_deducted FROM marketplace_shipment_lines WHERE id = ?")
    .bind(id).first<{ product_id: string | null; quantity: number; shipped_at: string | null; cancelled_at: string | null; stock_deducted: number }>();
  if (!stored) return;
  if (line.status === "shipped") {
    await env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'shipped', shipped_at = COALESCE(shipped_at, ?), updated_at = ? WHERE id = ? AND cancelled_at IS NULL")
      .bind(line.occurredAt, now, id).run();
    const shipped = await env.DB.prepare("SELECT product_id, quantity, shipped_at, stock_deducted FROM marketplace_shipment_lines WHERE id = ?")
      .bind(id).first<{ product_id: string | null; quantity: number; shipped_at: string | null; stock_deducted: number }>();
    if (!shipped?.product_id || shipped.stock_deducted || !shipped.shipped_at || Date.parse(shipped.shipped_at) < Date.parse(activatedAt)) return;
    await env.DB.batch([
      env.DB.prepare("UPDATE marketplace_shipment_lines SET stock_deducted = 1, updated_at = ? WHERE id = ? AND stock_deducted = 0 AND cancelled_at IS NULL").bind(now, id),
      env.DB.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
        SELECT ?, ?, 'out', ?, ?, ?, ?, ? WHERE changes() = 1`).bind(await stableId(`marketplace-shipped:${id}`), stored.product_id, stored.quantity, line.occurredAt, `${marketplace} siparişi ${line.orderNumber} kargoya teslim edildi`, now, now),
    ]);
  } else if (stored.shipped_at && !stored.cancelled_at && stored.stock_deducted) {
    await env.DB.batch([
      env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ? AND shipped_at IS NOT NULL AND cancelled_at IS NULL").bind(line.occurredAt, now, id),
      env.DB.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
        SELECT ?, ?, 'in', ?, ?, ?, ?, ? WHERE changes() = 1`).bind(await stableId(`marketplace-cancelled:${id}`), stored.product_id, stored.quantity, line.occurredAt, `${marketplace} iptali ${line.orderNumber} stoğa eklendi`, now, now),
    ]);
  } else {
    await env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, ?), updated_at = ? WHERE id = ? AND shipped_at IS NULL")
      .bind(line.occurredAt, now, id).run();
    // Hepsiburada's cancellation feed is line based and does not always include the package id.
    // Match the stable order line id to a previously shipped package before deciding whether stock must be restored.
    const shippedRows = await env.DB.prepare(`SELECT id, product_id, quantity FROM marketplace_shipment_lines
      WHERE marketplace = ? AND line_id = ? AND order_number = ? AND shipped_at IS NOT NULL AND cancelled_at IS NULL AND stock_deducted = 1`)
      .bind(marketplace, line.lineId, line.orderNumber).all<{ id: string; product_id: string | null; quantity: number }>();
    for (const shipped of shippedRows.results) {
      if (!shipped.product_id) continue;
      await env.DB.batch([
        env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ? AND shipped_at IS NOT NULL AND cancelled_at IS NULL").bind(line.occurredAt, now, shipped.id),
        env.DB.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
          SELECT ?, ?, 'in', ?, ?, ?, ?, ? WHERE changes() = 1`).bind(await stableId(`marketplace-cancelled:${shipped.id}`), shipped.product_id, shipped.quantity, line.occurredAt, `${marketplace} iptali ${line.orderNumber} stoğa eklendi`, now, now),
      ]);
    }
  }
}

async function runOne(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada") {
  try {
    await env.DB.prepare("INSERT OR IGNORE INTO marketplace_sync_state (marketplace, activated_at) VALUES (?, ?)")
      .bind(marketplace, new Date().toISOString()).run();
    const state = await env.DB.prepare("SELECT activated_at FROM marketplace_sync_state WHERE marketplace = ?")
      .bind(marketplace).first<{ activated_at: string | null }>();
    const activatedAt = state?.activated_at || new Date().toISOString();
    const lines = marketplace === "trendyol" ? await fetchTrendyol(env) : await fetchHepsiburada(env);
    for (const line of lines) await applyLine(env, marketplace, line, activatedAt);
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_sync_at, last_error) VALUES (?, ?, NULL) ON CONFLICT(marketplace) DO UPDATE SET last_sync_at = excluded.last_sync_at, last_error = NULL")
      .bind(marketplace, new Date().toISOString()).run();
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Bilinmeyen senkronizasyon hatası";
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_error) VALUES (?, ?) ON CONFLICT(marketplace) DO UPDATE SET last_error = excluded.last_error")
      .bind(marketplace, message).run();
    console.error(`${marketplace} inventory sync failed`, message);
  }
}

export async function syncMarketplaces(env: MarketplaceEnv) {
  await Promise.all([runOne(env, "trendyol"), runOne(env, "hepsiburada")]);
}

export async function getMarketplaceMappings(db: D1Database) {
  const [mappings, products, sync] = await Promise.all([
    db.prepare("SELECT m.id, m.marketplace, m.marketplace_sku, m.product_id, p.sku AS product_sku, p.name AS product_name, m.updated_at FROM marketplace_product_mappings m JOIN products p ON p.id = m.product_id ORDER BY m.marketplace, m.marketplace_sku").all(),
    db.prepare("SELECT id, sku, name FROM products WHERE is_active = 1 ORDER BY name COLLATE NOCASE").all(),
    db.prepare("SELECT marketplace, last_sync_at, last_error FROM marketplace_sync_state ORDER BY marketplace").all(),
  ]);
  const [unmatched, recent] = await Promise.all([
    db.prepare("SELECT DISTINCT s.marketplace, s.marketplace_sku FROM marketplace_shipment_lines s LEFT JOIN marketplace_product_mappings m ON m.marketplace = s.marketplace AND m.marketplace_sku = s.marketplace_sku COLLATE NOCASE WHERE m.id IS NULL ORDER BY s.marketplace, s.marketplace_sku").all(),
    db.prepare("SELECT s.id, s.marketplace, s.package_id, s.order_number, s.marketplace_sku, s.quantity, s.status, s.shipped_at, p.sku AS product_sku, p.name AS product_name FROM marketplace_shipment_lines s LEFT JOIN products p ON p.id = s.product_id ORDER BY s.updated_at DESC LIMIT 100").all(),
  ]);
  return { mappings: mappings.results, products: products.results, unmatched: unmatched.results, recent: recent.results, sync: sync.results };
}

export async function saveMarketplaceMapping(db: D1Database, marketplace: string, marketplaceSku: string, productId: string) {
  if (!(marketplace === "trendyol" || marketplace === "hepsiburada") || !marketplaceSku.trim() || marketplaceSku.length > 120 || !productId) return false;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const result = await db.prepare(`INSERT INTO marketplace_product_mappings (id, marketplace, marketplace_sku, product_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(marketplace, marketplace_sku) DO UPDATE SET product_id = excluded.product_id, updated_at = excluded.updated_at`)
    .bind(id, marketplace, marketplaceSku.trim(), productId, now, now).run();
  await db.prepare("UPDATE marketplace_shipment_lines SET product_id = ?, updated_at = ? WHERE marketplace = ? AND marketplace_sku = ? COLLATE NOCASE")
    .bind(productId, now, marketplace, marketplaceSku.trim()).run();
  return result.meta.changes > 0;
}
