import { manageListings } from "./listings";
import { channels, exportStock } from "./stock-export";
import { ikasLoonaContact, confirmIkas, mapIkas, syncIkas, type IkasEnv } from "./ikas";
import { confirmDispatch, mapShopify, shopifyHook, shopifyView, syncShopify, type ShopifyEnv } from "./shopify";
import type { D1Database } from "@cloudflare/workers-types";
import { handleLoonaRequest } from "./loona";
import { getHepsiburadaLabel, getMarketplaceMappings, getTrendyolCommonLabel, ingestTrendyolWebhook, saveMarketplaceMapping, syncMarketplaceOrders, syncMarketplaces } from "./marketplaces";

import { announce, connectOrders, type StreamEnv } from "./order-room";
export { OrderRoom } from "./order-room";

export interface Env extends StreamEnv, ShopifyEnv, IkasEnv {
  DB: D1Database;
  ALLOWED_ORIGINS?: string;
  SESSION_SECRET?: string;
  TRENDYOL_SELLER_ID?: string;
  TRENDYOL_API_KEY?: string;
  TRENDYOL_API_SECRET?: string;
  TRENDYOL_TOKEN?: string;
  TRENDYOL_COMMON_LABEL_ENABLED?: string;
  TRENDYOL_WEBHOOK_API_KEY?: string;
  TRENDYOL_WEBHOOK_ID?: string;
  HEPSIBURADA_MERCHANT_ID?: string;
  HEPSIBURADA_USERNAME?: string;
  HEPSIBURADA_PASSWORD?: string;
}

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  cost_price_cents: number | null;
  sale_price_cents: number | null;
  minimum_stock: number;
  notes: string;
  image_url: string | null;
  created_at: string;
  updated_at: string;
};

type ProductInput = {
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPriceCents: number | null;
  salePriceCents: number | null;
  minimumStock: number;
  notes: string;
  imageUrl: string | null;
};

const columns = `
  id, sku, name, category, unit, cost_price_cents, sale_price_cents,
  minimum_stock, notes, image_url, created_at, updated_at
`;
const SESSION_DURATION_SECONDS = 10 * 365 * 24 * 60 * 60;

type SessionClaims = {
  username: string;
  issuedAt: number;
  expiresAt: number;
};

function json(data: unknown, status = 200, origin?: string) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  if (origin) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", "Content-Type");
    headers.set("Access-Control-Max-Age", "86400");
  }

  return new Response(JSON.stringify(data), { status, headers });
}

function toProduct(row: ProductRow) {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    category: row.category,
    unit: row.unit,
    costPriceCents: row.cost_price_cents,
    salePriceCents: row.sale_price_cents,
    minimumStock: row.minimum_stock,
    notes: row.notes,
    imageUrl: row.image_url,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function base64UrlToBytes(value: string) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64.padEnd(Math.ceil(base64.length / 4) * 4, "=");
  return Uint8Array.from(atob(padded), (character) => character.charCodeAt(0));
}

async function getValidSession(token: string | null, secret: string | undefined): Promise<SessionClaims | null> {
  if (!token || !secret) return null;
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;

  try {
    const key = await crypto.subtle.importKey(
      "raw",
      new TextEncoder().encode(secret),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlToBytes(signature),
      new TextEncoder().encode(payload),
    );
    if (!valid) return null;

    const claims = JSON.parse(new TextDecoder().decode(base64UrlToBytes(payload))) as {
      username?: unknown;
      issuedAt?: unknown;
      expiresAt?: unknown;
    };
    const now = Math.floor(Date.now() / 1000);
    if (
      typeof claims.username === "string" &&
      claims.username.length > 0 &&
      typeof claims.issuedAt === "number" &&
      Number.isInteger(claims.issuedAt) &&
      typeof claims.expiresAt === "number" &&
      Number.isInteger(claims.expiresAt) &&
      claims.issuedAt <= now + 60 &&
      claims.expiresAt > now &&
      claims.expiresAt - claims.issuedAt <= SESSION_DURATION_SECONDS
    ) {
      return {
        username: claims.username,
        issuedAt: claims.issuedAt,
        expiresAt: claims.expiresAt,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function validateInput(value: unknown): ProductInput | string {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return "Geçerli bir ürün bilgisi gönderin.";
  }

  const input = value as Record<string, unknown>;
  const sku = typeof input.sku === "string" ? input.sku.trim().toLocaleUpperCase("tr-TR") : "";
  const name = typeof input.name === "string" ? input.name.trim() : "";
  const category = typeof input.category === "string" ? input.category.trim() : "";
  const unit = typeof input.unit === "string" ? input.unit.trim() : "";
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  const imageUrl = input.imageUrl === undefined ? null : input.imageUrl;
  const costPriceCents = input.costPriceCents;
  const salePriceCents = input.salePriceCents;
  const minimumStock = input.minimumStock;

  if (!sku || sku.length > 64) return "Stok kodu 1–64 karakter olmalıdır.";
  if (!name || name.length > 120) return "Ürün adı 1–120 karakter olmalıdır.";
  if (category.length > 80) return "Kategori en fazla 80 karakter olabilir.";
  if (!unit || unit.length > 24) return "Birim 1–24 karakter olmalıdır.";
  if (notes.length > 1000) return "Açıklama en fazla 1000 karakter olabilir.";
  if (imageUrl !== null && (typeof imageUrl !== "string" || imageUrl.length > 560 || !/^https:\/\/raw\.githubusercontent\.com\/samas-inc\/SAMAS-ERP\/main\/public\/product-images\/[0-9a-f-]{36}\.webp(?:\?v=[0-9a-f]{40})?$/i.test(imageUrl))) {
    return "Ürün görseli adresi geçersiz.";
  }
  for (const [label, amount] of [
    ["Alış fiyatı", costPriceCents],
    ["Satış fiyatı", salePriceCents],
  ] as const) {
    if (amount !== null && (!Number.isSafeInteger(amount) || (amount as number) < 0)) {
      return `${label} geçerli, sıfır veya daha büyük bir tutar olmalıdır.`;
    }
  }
  if (
    typeof minimumStock !== "number" ||
    !Number.isFinite(minimumStock) ||
    minimumStock < 0 ||
    minimumStock > 1_000_000_000
  ) {
    return "Minimum stok değeri sıfır veya daha büyük, geçerli bir sayı olmalıdır.";
  }

  return {
    sku,
    name,
    category,
    unit,
    costPriceCents: costPriceCents as number | null,
    salePriceCents: salePriceCents as number | null,
    minimumStock,
    notes,
    imageUrl: imageUrl as string | null,
  };
}

async function parseInput(request: Request) {
  try {
    return validateInput(await request.json());
  } catch {
    return "İstek gövdesi geçerli JSON olmalıdır.";
  }
}

async function handleRequest(request: Request, env: Env, origin?: string, context?: { waitUntil(promise: Promise<unknown>): void }) {
  const url = new URL(request.url);
  const method = request.method;

  if (url.pathname === "/health" && method === "GET") {
    return json({ status: "ok" }, 200, origin);
  }

  if (url.pathname === "/api/loona/rpc") {
    return handleLoonaRequest(request, env);
  }

  if (url.pathname === "/api/products" && method === "GET") {
    const { results } = await env.DB.prepare(
      `SELECT ${columns} FROM products WHERE is_active = 1 ORDER BY created_at DESC`,
    ).all<ProductRow>();
    return json({ products: results.map(toProduct) }, 200, origin);
  }

  if (url.pathname === "/api/inventory" && method === "GET") {
    const [categoryRows, movementRows] = await Promise.all([
      env.DB.prepare("SELECT name FROM categories ORDER BY name COLLATE NOCASE").all<{ name: string }>(),
      env.DB.prepare("SELECT id, product_id, type, quantity, occurred_at, note FROM stock_movements ORDER BY occurred_at DESC").all<{ id: string; product_id: string; type: "in" | "out"; quantity: number; occurred_at: string; note: string }>(),
    ]);
    return json({ categories: categoryRows.results.map((row) => row.name), movements: movementRows.results.map((row) => ({ id: row.id, productId: row.product_id, type: row.type, quantity: row.quantity, occurredAt: row.occurred_at, note: row.note })) }, 200, origin);
  }

  if (url.pathname === "/api/marketplaces/listings" && (method === "GET" || method === "POST")) {
    const market = channels.find(m => m === url.searchParams.get("marketplace"));
    if (!market) return json({error:"Pazaryeri seçin"},400,origin);
    const result = await manageListings(env,market,request);
    return json(result,result.error ? 400 : 200,origin);
  }

  if(url.pathname==="/api/marketplaces/stock-export"){
    const market=channels.find(m=>m===url.searchParams.get("marketplace"));
    if(!market)return json({error:"Pazaryeri seçin"},400,origin);
    if(method==="POST")return json(await exportStock(env,market),200,origin);
    if(method==="GET"){
      if(url.searchParams.get("preview")==="1")return json(await exportStock(env,market,true),200,origin);
      const row=await env.DB.prepare("SELECT started,report FROM stock_export WHERE market=?").bind(market).first<{started:number;report:string|null}>();
      return json(row?{started:row.started,...JSON.parse(row.report||"{}")}:{},200,origin);
    }
  }

  if (url.pathname === "/api/marketplace-mappings" && method === "GET") {
    const marketplace = url.searchParams.get("marketplace");
    if (marketplace === "ikas") return json(await shopifyView(env.DB,"ikas"),200,origin);
    if (marketplace === "shopify") return json(await shopifyView(env.DB),200,origin);
    if (marketplace !== "trendyol" && marketplace !== "hepsiburada") {
      return json({ error: "Geçerli bir pazaryeri seçin." }, 400, origin);
    }
    return json(await getMarketplaceMappings(env.DB, marketplace), 200, origin);
  }

  if (url.pathname === "/api/marketplace-mappings" && method === "POST") {
    const input = await request.json().catch(() => null) as { marketplace?: unknown; marketplaceSku?: unknown; productId?: unknown } | null;
    if (typeof input?.marketplace !== "string" || typeof input.marketplaceSku !== "string" || typeof input.productId !== "string") {
      return json({ error: "Pazaryeri, ürün kodu ve ERP ürünü gerekli." }, 400, origin);
    }
    const saved = input.marketplace === "ikas" ? await mapIkas(env.DB,input.marketplaceSku,input.productId)
      : input.marketplace === "shopify" ? await mapShopify(env.DB,input.marketplaceSku,input.productId)
      : await saveMarketplaceMapping(env.DB, input.marketplace, input.marketplaceSku, input.productId);
    if (!saved) return json({ error: "Eşleştirme kaydedilemedi. Ürünün aktif olduğundan emin olun." }, 400, origin);
    return json({ saved: true }, 200, origin);
  }

  const labelMatch = url.pathname.match(/^\/api\/marketplaces\/(trendyol|hepsiburada)\/labels\/([^/]+)$/);
  if (labelMatch && method === "POST") {
    let packageId = "";
    try { packageId = decodeURIComponent(labelMatch[2]).trim(); } catch { /* Invalid URL encoding is handled below. */ }
    if (!packageId || packageId.length > 160) return json({ error: "Geçerli bir paket numarası gerekli." }, 400, origin);
    try {
      const getLabel = labelMatch[1] === "trendyol" ? getTrendyolCommonLabel : getHepsiburadaLabel;
      return json(await getLabel(env, packageId), 200, origin);
    } catch (error) {
      return json({ error: error instanceof Error ? error.message : "Etiket alınamadı." }, 502, origin);
    }
  }

  const mappingMatch = url.pathname.match(/^\/api\/marketplace-mappings\/([0-9a-f-]{36})$/i);
  if (mappingMatch && method === "DELETE") {
    const sql = url.searchParams.get("marketplace") === "ikas" ? "DELETE FROM ikas_mappings WHERE id = ?"
      : url.searchParams.get("marketplace") === "shopify" ? "DELETE FROM shopify_mappings WHERE id = ?" : "DELETE FROM marketplace_product_mappings WHERE id = ?";
    const result = await env.DB.prepare(sql).bind(mappingMatch[1]).run();
    if (!result.meta.changes) return json({ error: "Eşleştirme bulunamadı." }, 404, origin);
    return json({ deleted: true }, 200, origin);
  }

  if (url.pathname === "/api/marketplaces/overview" && method === "GET") {
    const [states, packages, shopify, ikas] = await env.DB.batch([
      env.DB.prepare("SELECT marketplace,last_sync_at,last_error FROM marketplace_sync_state"),
      env.DB.prepare(`SELECT marketplace, MIN(order_date) AS date,
        MAX(status IN ('open','new','processing') AND shipped_at IS NULL AND cancelled_at IS NULL) AS active
        FROM marketplace_shipment_lines GROUP BY marketplace,package_id`),
      env.DB.prepare(`SELECT 'shopify' AS marketplace, o.snapshot->>'$.lines[0].order_date' AS date,
        COUNT(DISTINCT CASE WHEN l.value->>'status' IN ('new','preparing') OR
          (l.value->>'status'='processing' AND d.id IS NULL AND julianday(l.value->>'prepared_at') >= julianday(s.activated_at))
          THEN l.value->>'package_id' END) AS active
        FROM shopify_orders o JOIN json_each(o.snapshot,'$.lines') l
        LEFT JOIN marketplace_sync_state s ON s.marketplace='shopify'
        LEFT JOIN shopify_dispatch d ON d.id=l.value->>'id' AND d.reversed_at IS NULL GROUP BY o.id`),
      env.DB.prepare(`SELECT 'ikas' AS marketplace, o.snapshot->>'$.lines[0].order_date' AS date,
        MAX(l.value->>'status' IN ('new','preparing') AND l.value->>'payment_status'='PAID'
          AND julianday(l.value->>'order_date') >= julianday('2026-12-30T00:00:00+03:00')
          AND d.id IS NULL) AS active
        FROM ikas_orders o JOIN json_each(o.snapshot,'$.lines') l
        LEFT JOIN ikas_dispatch d ON d.id=l.value->>'id' AND d.reversed_at IS NULL GROUP BY o.id`)
    ]);
    const rows = [...packages.results, ...shopify.results, ...ikas.results] as { marketplace:string; date:string | null; active:number }[];
    const dates: Record<string, (string | null)[]> = {};
    const active: Record<string, number> = {};
    for (const name of ["trendyol","hepsiburada","shopify","ikas"]) {
      const orders = rows.filter(row => row.marketplace === name);
      dates[name] = orders.map(row => row.date);
      active[name] = orders.reduce((sum, row) => sum + Number(row.active), 0);
    }
    return json({dates, active, sync:states.results},200,origin);
  }

  if (url.pathname === "/api/marketplaces/sync" && method === "GET") {
    const state = await env.DB.prepare("SELECT marketplace, last_sync_at, last_error FROM marketplace_sync_state").all();
    return json(state.results, 200, origin);
  }

  const contact = url.pathname.match(/^\/api\/marketplaces\/ikas\/loona-contact\/([a-f0-9-]{36})$/i);
  if (contact && method === "GET") {
    const result = await ikasLoonaContact(env, contact[1]);
    return result ? json(result, 200, origin) : json({ error: "Loona siparişi bulunamadı." }, 404, origin);
  }
  const ikasDispatch = url.pathname.match(/^\/api\/marketplaces\/ikas\/dispatch\/([a-f0-9-]{36})\/([a-f0-9-]{36})$/i);
  if (ikasDispatch && method === "POST") {
    if (!await confirmIkas(env,ikasDispatch[1],ikasDispatch[2])) return json({error:"Paket durumunu ve eşleştirmeyi kontrol edin."},409,origin);
    context?.waitUntil(announce(env,"ikas"));
    return json({saved:true},200,origin);
  }
  const dispatch = url.pathname.match(/^\/api\/marketplaces\/shopify\/dispatch\/(\d+)\/(\d+)$/);
  if (dispatch && method === "POST") {
    if (!await confirmDispatch(env,dispatch[1],dispatch[2])) return json({error:"Gönderim durumu veya ürün eşleştirmesi değişti. Listeyi yenileyin."},409,origin);
    context?.waitUntil(announce(env,"shopify"));
    return json({saved:true},200,origin);
  }
  if (url.pathname === "/api/marketplaces/sync" && method === "POST") {
    const name = url.searchParams.get("marketplace");
    if (name !== "ikas" && name !== "shopify" && name !== "trendyol" && name !== "hepsiburada")
      return json({error:"Geçersiz pazaryeri."},400,origin);
    if (url.searchParams.get("mode") === "orders") {
      // One invocation per store keeps external API calls under separate subrequest limits.
      const now = Date.now();
      const lock = await env.DB.prepare(`INSERT INTO marketplace_poll(marketplace,fingerprint,checked_full_at,catalog_at)
        SELECT ?1,'',?2,0 FROM marketplace_sync_state WHERE marketplace=?3 AND last_sync_at IS NOT NULL
        ON CONFLICT(marketplace) DO UPDATE SET checked_full_at=excluded.checked_full_at
        WHERE marketplace_poll.checked_full_at <= ?4`)
        .bind("manual:" + name, now, name, now - 300000).run();
      if (!lock.meta.changes) return json({ skipped:true },200,origin);
      const task = name === "ikas" ? syncIkas(env,false) : name === "shopify" ? syncShopify(env,false,true)
        : syncMarketplaceOrders(env,name,false,true);
      context?.waitUntil(task);
      const result = await task;
      return result ? json(result,200,origin) : json({error:"Siparişler eşitlenemedi."},502,origin);
    }
    if (name === "ikas") {
      if (!env.IKAS_CLIENT_SECRET) return json({error:"ikas bağlantısı yapılandırılmamış."},503,origin);
      context?.waitUntil(syncIkas(env,true));
      return json({started:true},202,origin);
    }
    if (name === "shopify") {
      if (!env.SHOPIFY_CLIENT_SECRET) return json({error:"Shopify bağlantısı yapılandırılmamış."},503,origin);
      context?.waitUntil(syncShopify(env,true));
      return json({started:true},202,origin);
    }
    context?.waitUntil(syncMarketplaces(env, true, name));
    return json({ started: true }, 202, origin);
  }

  if (url.pathname === "/api/categories" && method === "POST") {
    const input = await request.json().catch(() => null) as { name?: unknown } | null;
    const name = typeof input?.name === "string" ? input.name.trim() : "";
    if (!name || name.length > 80) return json({ error: "Kategori adı 1–80 karakter olmalıdır." }, 400, origin);
    const nameKey = name.toLocaleLowerCase("tr-TR");
    try { await env.DB.prepare("INSERT INTO categories (id, name, name_key, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), name, nameKey, new Date().toISOString()).run(); }
    catch (error) { if (error instanceof Error && error.message.toLowerCase().includes("unique")) return json({ error: "Bu kategori zaten mevcut." }, 409, origin); throw error; }
    return json({ created: true }, 201, origin);
  }

  if ((url.pathname === "/api/stock-movements" || url.pathname === "/api/inventory/import-local") && method === "POST") {
    const body = await request.json().catch(() => null) as { movements?: unknown; categories?: unknown } | null;
    const rawMovements = Array.isArray(body?.movements) ? body.movements : [];
    const rawCategories = Array.isArray(body?.categories) ? body.categories : [];
    if (rawMovements.length > 5000 || rawCategories.length > 500) return json({ error: "Tek seferde çok fazla kayıt gönderildi." }, 413, origin);
    const movements = rawMovements.filter((v): v is { id: string; productId: string; type: "in" | "out"; quantity: number; occurredAt: string; note: string } => {
      if (!v || typeof v !== "object") return false;
      const m = v as Record<string, unknown>;
      return typeof m.id === "string" && /^[0-9a-f-]{36}$/i.test(m.id) && typeof m.productId === "string" && /^[0-9a-f-]{36}$/i.test(m.productId) && (m.type === "in" || m.type === "out") && typeof m.quantity === "number" && Number.isFinite(m.quantity) && m.quantity > 0 && typeof m.occurredAt === "string" && Number.isFinite(Date.parse(m.occurredAt)) && typeof m.note === "string" && m.note.length <= 240;
    });
    if (movements.length !== rawMovements.length) return json({ error: "Stok hareketlerinden biri geçersiz." }, 400, origin);
    const categories = rawCategories.filter((v): v is string => typeof v === "string" && v.trim().length > 0 && v.trim().length <= 80).map((name) => name.trim());
    if (categories.length !== rawCategories.length) return json({ error: "Kategori kayıtlarından biri geçersiz." }, 400, origin);
    const now = new Date().toISOString();
    const statements = [
      ...categories.map((name) => env.DB.prepare("INSERT OR IGNORE INTO categories (id, name, name_key, created_at) VALUES (?, ?, ?, ?)").bind(crypto.randomUUID(), name, name.toLocaleLowerCase("tr-TR"), now)),
      ...movements.map((m) => env.DB.prepare("INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at) SELECT ?, id, ?, ?, ?, ?, ?, ? FROM products WHERE id = ?").bind(m.id, m.type, m.quantity, m.occurredAt, m.note, now, now, m.productId)),
    ];
    if (statements.length) await env.DB.batch(statements);
    return json({ imported: true }, 201, origin);
  }

  const movementMatch = url.pathname.match(/^\/api\/stock-movements\/([0-9a-f-]{36})$/i);
  if (movementMatch && method === "DELETE") {
    const result = await env.DB.prepare("DELETE FROM stock_movements WHERE id = ?").bind(movementMatch[1]).run();
    if (!result.meta.changes) return json({ error: "Stok hareketi bulunamadı." }, 404, origin);
    return json({ deleted: true }, 200, origin);
  }

  if (movementMatch && method === "PUT") {
    const m = await request.json().catch(() => null) as Record<string, unknown> | null;
    if (!m || typeof m.productId !== "string" || !/^[0-9a-f-]{36}$/i.test(m.productId) || (m.type !== "in" && m.type !== "out") || typeof m.quantity !== "number" || !Number.isFinite(m.quantity) || m.quantity <= 0 || typeof m.occurredAt !== "string" || !Number.isFinite(Date.parse(m.occurredAt)) || typeof m.note !== "string" || m.note.length > 240) return json({ error: "Stok hareketi bilgileri geçersiz." }, 400, origin);
    const result = await env.DB.prepare("UPDATE stock_movements SET product_id = ?, type = ?, quantity = ?, occurred_at = ?, note = ?, updated_at = ? WHERE id = ?").bind(m.productId, m.type, m.quantity, m.occurredAt, m.note, new Date().toISOString(), movementMatch[1]).run();
    if (!result.meta.changes) return json({ error: "Stok hareketi bulunamadı." }, 404, origin);
    return json({ updated: true }, 200, origin);
  }

  if (url.pathname === "/api/products" && method === "POST") {
    const input = await parseInput(request);
    if (typeof input === "string") return json({ error: input }, 400, origin);

    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    try {
      await env.DB.prepare(
        `INSERT INTO products
         (id, sku, name, category, unit, cost_price_cents, sale_price_cents, minimum_stock, notes, image_url, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
        .bind(id, input.sku, input.name, input.category, input.unit, input.costPriceCents, input.salePriceCents, input.minimumStock, input.notes, input.imageUrl, now, now)
        .run();
    } catch (error) {
      if (error instanceof Error && error.message.toLowerCase().includes("unique")) {
        return json({ error: "Bu stok kodu zaten kullanılıyor." }, 409, origin);
      }
      throw error;
    }

    const product = await env.DB.prepare(`SELECT ${columns} FROM products WHERE id = ?`)
      .bind(id)
      .first<ProductRow>();
    if (!product) throw new Error("Created product could not be read back.");
    return json({ product: toProduct(product) }, 201, origin);
  }

  const productMatch = url.pathname.match(/^\/api\/products\/([0-9a-f-]{36})$/i);
  if (productMatch && method === "PUT") {
    const input = await parseInput(request);
    if (typeof input === "string") return json({ error: input }, 400, origin);

    try {
      const result = await env.DB.prepare(
        `UPDATE products SET sku = ?, name = ?, category = ?, unit = ?, cost_price_cents = ?,
         sale_price_cents = ?, minimum_stock = ?, notes = ?, image_url = ?, updated_at = ? WHERE id = ? AND is_active = 1`,
      )
        .bind(input.sku, input.name, input.category, input.unit, input.costPriceCents, input.salePriceCents, input.minimumStock, input.notes, input.imageUrl, new Date().toISOString(), productMatch[1])
        .run();
      if (!result.meta.changes) return json({ error: "Ürün bulunamadı." }, 404, origin);
    } catch (error) {
      if (error instanceof Error && error.message.toLowerCase().includes("unique")) {
        return json({ error: "Bu stok kodu zaten kullanılıyor." }, 409, origin);
      }
      throw error;
    }

    const product = await env.DB.prepare(`SELECT ${columns} FROM products WHERE id = ?`)
      .bind(productMatch[1])
      .first<ProductRow>();
    if (!product) throw new Error("Updated product could not be read back.");
    return json({ product: toProduct(product) }, 200, origin);
  }

  if (productMatch && method === "DELETE") {
    const result = await env.DB.prepare(
      "UPDATE products SET is_active = 0, updated_at = ? WHERE id = ? AND is_active = 1",
    )
      .bind(new Date().toISOString(), productMatch[1])
      .run();
    if (!result.meta.changes) return json({ error: "Ürün bulunamadı." }, 404, origin);
    return json({ archived: true }, 200, origin);
  }

  return json({ error: "İstenen adres bulunamadı." }, 404, origin);
}

const worker = {
  async scheduled(_controller: { cron: string; scheduledTime: number }, env: Env, context: { waitUntil(promise: Promise<unknown>): void }): Promise<void> {
    if (_controller.cron === "1,4,7,9,11 6,18 * * *") {
      const minute = new Date(_controller.scheduledTime).getUTCMinutes();
      if (minute === 1) context.waitUntil(syncMarketplaceOrders(env, "trendyol"));
      else {
        const market = channels[[4,7,9,11].indexOf(minute)];
        if (market) context.waitUntil(exportStock(env, market));
      }
      return;
    }
    context.waitUntil(syncMarketplaces(env));
    const now = new Date();
    context.waitUntil(syncIkas(env, now.getUTCMinutes() < 5));
    if (now.getUTCMinutes() < 5) context.waitUntil(syncShopify(env, now.getUTCHours() === 1));
  },
  async fetch(request: Request, env: Env, context: { waitUntil(promise: Promise<unknown>): void }): Promise<Response> {
    const url = new URL(request.url);
    const pathname = url.pathname;
    const allowedOrigins = (env.ALLOWED_ORIGINS ?? "http://localhost:3000")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean);
    const requestOrigin = request.headers.get("Origin");
    if (requestOrigin && !allowedOrigins.includes(requestOrigin)) {
      return json({ error: "Bu kaynaktan API erişimine izin verilmiyor." }, 403);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: requestOrigin
          ? {
              "Access-Control-Allow-Origin": requestOrigin,
              "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
              "Access-Control-Allow-Headers": "Content-Type, Authorization",
              "Access-Control-Max-Age": "86400",
              Vary: "Origin",
            }
          : {},
      });
    }

    if (pathname === "/api/order-stream") return connectOrders(request, env);
    if (pathname === "/api/hooks/shopify" && request.method === "POST") return shopifyHook(env,request);

    if (pathname === "/api/hooks/marketplace-orders" && request.method === "POST") {
      const webhookKey = env.TRENDYOL_WEBHOOK_API_KEY;
      if (!webhookKey) return json({ error: "Trendyol webhook anahtarı yapılandırılmamış." }, 503);
      if (request.headers.get("x-api-key") !== webhookKey) return json({ error: "Webhook doğrulanamadı." }, 401);
      try {
        const result = await ingestTrendyolWebhook(env, await request.json());
        if (result.changed) context.waitUntil(announce(env, "trendyol"));
        return json({ accepted: true, ...result });
      } catch (error) {
        console.error("Trendyol order webhook failed", error);
        return json({ error: "Webhook siparişi işlenemedi." }, 500);
      }
    }

    let session: SessionClaims | null = null;
    if (pathname.startsWith("/api/")) {
      if (!env.SESSION_SECRET) {
        return json({ error: "API oturum anahtarı yapılandırılmamış." }, 503);
      }
      const authorization = request.headers.get("Authorization");
      const token = authorization?.match(/^Bearer\s+(.+)$/i)?.[1] ?? null;
      session = await getValidSession(token, env.SESSION_SECRET);
      if (!session) return json({ error: "Oturum doğrulanamadı." }, 401);
    }

    try {
      return await handleRequest(request, env, requestOrigin ?? undefined, context);
    } catch (error) {
      console.error("Inventory API request failed", error);
      return json({ error: "Sunucu hatası. Lütfen daha sonra tekrar deneyin." }, 500, requestOrigin ?? undefined);
    }
  },
};

export default worker;
