import type { D1Database } from "@cloudflare/workers-types";
import { announce, type StreamEnv } from "./order-room";

export interface ShopifyEnv extends StreamEnv {
  DB: D1Database;
  SHOPIFY_SHOP?: string;
  SHOPIFY_CLIENT_ID?: string;
  SHOPIFY_CLIENT_SECRET?: string;
}

type Money = { shopMoney: { amount: string; currencyCode?: string } };
type Page<T> = { nodes: T[]; pageInfo: { hasNextPage: boolean; endCursor?: string } };
type Order = {
  id: string; name: string; createdAt: string; updatedAt: string; cancelledAt: string | null;
  test: boolean; closed: boolean; displayFinancialStatus: string; displayFulfillmentStatus: string; totalPriceSet: Money; totalDiscountsSet: Money;
  lineItems: Page<{ id: string; name: string; quantity: number; sku: string | null;
    variant: { id: string; barcode: string | null } | null; originalUnitPriceSet: Money }>;
  fulfillments: { id: string; createdAt: string; updatedAt: string; status: string; displayStatus: string;
    inTransitAt: string | null; deliveredAt: string | null;
    trackingInfo: { number: string | null; company: string | null; url: string | null }[];
    fulfillmentLineItems: Page<{ quantity: number; lineItem: { id: string } }> }[];
};
type Variant = { id: string; displayName: string; sku: string | null; barcode: string | null;
  image: { url: string } | null; product: { id: string; status: string; featuredImage: { url: string } | null } };

const fields = `id name createdAt updatedAt cancelledAt test closed displayFinancialStatus displayFulfillmentStatus
 totalPriceSet{shopMoney{amount currencyCode}} totalDiscountsSet{shopMoney{amount}}
 lineItems(first:40){pageInfo{hasNextPage} nodes{id name quantity sku variant{id barcode} originalUnitPriceSet{shopMoney{amount}}}}
 fulfillments(first:20){id createdAt updatedAt status displayStatus inTransitAt deliveredAt trackingInfo{number company url}
 fulfillmentLineItems(first:40){pageInfo{hasNextPage} nodes{quantity lineItem{id}}}}`;
const shortId = (id: string) => id.split("/").pop()!;
const cents = (money: Money) => Math.round(Number(money.shopMoney.amount) * 100);

let cached: { token: string; expires: number; shop: string; client: string } | undefined;
export async function query<T>(env: ShopifyEnv, query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const { SHOPIFY_SHOP: shop, SHOPIFY_CLIENT_ID: client, SHOPIFY_CLIENT_SECRET: secret } = env;
  if (!shop || !/^[a-z0-9-]+\.myshopify\.com$/.test(shop) || !client || !secret) throw Error("Shopify ayarları eksik.");
  const base = "https://" + shop + "/admin/";
  if (!cached || cached.shop !== shop || cached.client !== client || cached.expires < Date.now()) {
    const auth = await fetch(base + "oauth/access_token", { method: "POST", redirect: "manual",
      body: new URLSearchParams({ grant_type: "client_credentials", client_id: client, client_secret: secret }) });
    if (!auth.ok) throw Error("Shopify kimlik doğrulaması başarısız.");
    const token = await auth.json() as { access_token: string; expires_in: number };
    cached = { shop, client, token: token.access_token, expires: Date.now() + (token.expires_in - 300) * 1000 };
  }
  const response = await fetch(base + "api/2026-10/graphql.json", {
    method: "POST", redirect: "manual", headers: { "X-Shopify-Access-Token": cached.token, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (response.status === 401) cached = undefined;
  if (!response.ok) throw Error("Shopify API hatası " + response.status);
  const result = await response.json() as { data?: T; errors?: { message: string }[] };
  if (result.errors?.length || !result.data) throw Error(result.errors?.[0]?.message.slice(0,180) || "Shopify veri döndürmedi.");
  return result.data;
}

export function normalizeOrder(o: Order) {
  if (o.lineItems.pageInfo.hasNextPage || o.fulfillments.length >= 20 ||
      o.fulfillments.some(f => f.fulfillmentLineItems.pageInfo.hasNextPage)) throw Error("Shopify sipariş satırları eksik. Stok güncellenmedi.");
  const orderId = shortId(o.id);
  const lines = o.lineItems.nodes.flatMap(item => {
    const common = {
      archived: o.closed, payment_status: o.displayFinancialStatus, package_status: o.displayFulfillmentStatus,
      marketplace: "shopify", order_id: orderId, order_number: o.name, order_date: o.createdAt,
      cancelled_at: o.cancelledAt, updated_at: o.updatedAt, marketplace_product_name: item.name,
      marketplace_sku: item.variant ? shortId(item.variant.id) : "silindi-" + shortId(item.id),
      barcode: item.variant?.barcode ?? null, customer_name: null, delivery_address: null,
      unit_price_cents: cents(item.originalUnitPriceSet), discount_cents: cents(o.totalDiscountsSet),
      package_total_cents: cents(o.totalPriceSet), currency: o.totalPriceSet.shopMoney.currencyCode,
    };
    function line(quantity: number, f?: Order["fulfillments"][number]) {
      const packageId = f ? shortId(f.id) : orderId;
      const tracking = f?.trackingInfo[0];
      const shipped = f?.inTransitAt || f?.deliveredAt ||
        (f && ["IN_TRANSIT","OUT_FOR_DELIVERY","DELIVERED","ATTEMPTED_DELIVERY"].includes(f.displayStatus) ? f.updatedAt : null);
      return { ...common, id: packageId + ":" + shortId(item.id), package_id: packageId, quantity,
        shipment_number: f ? packageId : null, prepared_at: f?.createdAt ?? null, shipped_at: shipped,
        status: o.cancelledAt ? "cancelled" : f?.deliveredAt || f?.displayStatus === "DELIVERED" ? "delivered" :
          shipped ? "shipped" : f ? "processing" : "new",
        tracking_number: tracking?.number ?? null, tracking_url: tracking?.url ?? null, cargo_company: tracking?.company ?? null };
    }
    let remaining = item.quantity;
    const rows = [];
    for (const f of o.fulfillments) {
      if (f.status !== "SUCCESS") continue;
      const qty = f.fulfillmentLineItems.nodes.filter(l => l.lineItem.id === item.id).reduce((n,l) => n + l.quantity, 0);
      if (!qty) continue;
      if (!Number.isSafeInteger(qty) || qty < 0 || qty > remaining) throw Error("Shopify gönderim adetleri uyuşmuyor.");
      remaining -= qty;
      rows.push(line(qty, f));
    }
    if (remaining > 0) rows.push(line(remaining));
    return rows;
  });
  return { lines, cancelled: o.cancelledAt, number: o.name };
}
type Snapshot = ReturnType<typeof normalizeOrder>;
type Line = Snapshot["lines"][number];

async function fetchOrder(env: ShopifyEnv, id: string) {
  const data = await query<{ order: Order | null }>(env, "query($id:ID!){order(id:$id){" + fields + "}}", { id: "gid://shopify/Order/" + id });
  if (!data.order || data.order.test) throw Error("Shopify siparişi doğrulanamadı.");
  return data.order;
}

// Re-read the winning snapshot inside the D1 transaction. Stale webhooks cannot override a cancellation.
export async function storeOrders(db: D1Database, orders: Order[]) {
  const statements = [];
  for (const o of orders) {
    if (o.test) continue;
    const id = shortId(o.id);
    const snapshot = normalizeOrder(o);
    const version = new Date(Math.max(Date.parse(o.updatedAt), ...o.fulfillments.map(f => Date.parse(f.updatedAt)))).toISOString();
    statements.push(
      db.prepare(`INSERT INTO shopify_orders(id,updated_at,snapshot) VALUES(?,?,?)
        ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at,snapshot=excluded.snapshot
        WHERE excluded.updated_at >= shopify_orders.updated_at AND excluded.snapshot <> shopify_orders.snapshot
          AND (json_extract(shopify_orders.snapshot,'$.cancelled') IS NULL OR json_extract(excluded.snapshot,'$.cancelled') IS NOT NULL)`)
        .bind(id, version, JSON.stringify(snapshot)),
      db.prepare(`INSERT INTO shopify_dispatch(id,order_id,product_id,quantity,shipped_at,order_number)
        SELECT l.value->>'id',o.id,m.product_id,l.value->>'quantity',COALESCE(l.value->>'shipped_at',l.value->>'prepared_at'),o.snapshot->>'number'
        FROM shopify_orders o, json_each(o.snapshot,'$.lines') l
        JOIN shopify_mappings m ON m.variant=l.value->>'marketplace_sku'
        JOIN products p ON p.id=m.product_id AND p.is_active=1
        WHERE o.id=? AND o.snapshot->>'cancelled' IS NULL AND (l.value->>'shipped_at' IS NOT NULL OR (l.value->>'status'='processing' AND julianday(l.value->>'prepared_at') >= julianday('2026-12-30T13:37:00Z')))
          AND julianday(l.value->>'prepared_at') >= julianday(m.since)
        ON CONFLICT(id) DO NOTHING`).bind(id),
      db.prepare(`UPDATE shopify_dispatch SET reversed_at=(SELECT snapshot->>'cancelled' FROM shopify_orders WHERE id=?1)
        WHERE order_id=?1 AND reversed_at IS NULL AND EXISTS(SELECT 1 FROM shopify_orders WHERE id=?1 AND snapshot->>'cancelled' IS NOT NULL)`).bind(id)
    );
  }
  return statements.length > 0 && (await db.batch(statements)).some(r => r.meta.changes > 0);
}

export async function confirmDispatch(env: ShopifyEnv, id: string, pkg: string) {
  const order = await fetchOrder(env, id);
  await storeOrders(env.DB, [order]);
  const lines = normalizeOrder(order).lines.filter(l => l.package_id === pkg && l.status === "processing");
  if (!lines.length) return false;
  const result = await env.DB.prepare(`INSERT INTO shopify_dispatch(id,order_id,product_id,quantity,shipped_at,order_number)
    SELECT l.value->>'id',o.id,m.product_id,l.value->>'quantity',?3,o.snapshot->>'number'
    FROM shopify_orders o, json_each(o.snapshot,'$.lines') l
    JOIN shopify_mappings m ON m.variant=l.value->>'marketplace_sku'
    JOIN products p ON p.id=m.product_id AND p.is_active=1
    WHERE o.id=?1 AND l.value->>'package_id'=?2 AND l.value->>'status'='processing'
      AND o.snapshot=?4 AND NOT EXISTS (
        SELECT 1 FROM json_each(o.snapshot,'$.lines') x
        LEFT JOIN shopify_mappings b ON b.variant=x.value->>'marketplace_sku'
        LEFT JOIN products bp ON bp.id=b.product_id AND bp.is_active=1
        WHERE x.value->>'package_id'=?2 AND (bp.id IS NULL OR julianday(x.value->>'prepared_at') < julianday(b.since)))
    ON CONFLICT(id) DO NOTHING`).bind(id, pkg, new Date().toISOString(), JSON.stringify(normalizeOrder(order))).run();
  return result.meta.changes > 0;
}

export async function syncShopify(env: ShopifyEnv, full = false, recentOnly = false) {
  if (!env.SHOPIFY_CLIENT_SECRET) return;
  const now = new Date().toISOString();
  try {
    const last = await env.DB.prepare("SELECT last_sync_at FROM marketplace_sync_state WHERE marketplace='shopify'").first<string>("last_sync_at");
    // Carrier events sometimes update only the fulfillment. Recheck recent orders as well.
    const filter = full || !last ? null : "updated_at:>='" + new Date(Date.parse(last)-3600000).toISOString()
      + (recentOnly ? "'" : "' OR created_at:>='" + new Date(Date.now()-14*86400000).toISOString() + "'");
    let cursor: string | null = null;
    let changed = false;
    do {
      const result: { orders: Page<Order> } = await query(env,
        "query($cursor:String,$filter:String){orders(first:10,after:$cursor,query:$filter,sortKey:UPDATED_AT,reverse:true){pageInfo{hasNextPage endCursor} nodes{" + fields + "}}}", { cursor, filter });
      if (await storeOrders(env.DB, result.orders.nodes)) changed = true;
      cursor = result.orders.pageInfo.hasNextPage ? result.orders.pageInfo.endCursor! : null;
    } while (cursor);
    if (!last || full) {
      const variants: Variant[] = [];
      do {
        const result: { productVariants: Page<Variant> } = await query(env,
          "query($cursor:String){productVariants(first:150,after:$cursor){pageInfo{hasNextPage endCursor} nodes{id displayName sku barcode image{url} product{id status featuredImage{url}}}}}", { cursor });
        variants.push(...result.productVariants.nodes);
        cursor = result.productVariants.pageInfo.hasNextPage ? result.productVariants.pageInfo.endCursor! : null;
      } while (cursor);
      const update = await env.DB.prepare("INSERT INTO shopify_catalog VALUES(1,?) ON CONFLICT(id) DO UPDATE SET variants=excluded.variants WHERE shopify_catalog.variants<>excluded.variants")
        .bind(JSON.stringify(variants)).run();
      if (update.meta.changes) changed = true;
    }
    await env.DB.prepare(`INSERT INTO marketplace_sync_state(marketplace,last_sync_at,activated_at) VALUES('shopify',?,?)
      ON CONFLICT(marketplace) DO UPDATE SET last_sync_at=excluded.last_sync_at,last_error=NULL,activated_at=COALESCE(activated_at,excluded.activated_at)`).bind(now,now).run();
    if (changed || full) await announce(env, "shopify");
    return { changed };
  } catch (e) {
    await env.DB.prepare(`INSERT INTO marketplace_sync_state(marketplace,last_error) VALUES('shopify',?)
      ON CONFLICT(marketplace) DO UPDATE SET last_error=excluded.last_error WHERE last_error IS NOT excluded.last_error`)
      .bind(e instanceof Error ? e.message.slice(0,200) : "Shopify eşitlemesi başarısız.").run();
  }
}

export async function shopifyHook(env: ShopifyEnv, request: Request) {
  const secret = env.SHOPIFY_CLIENT_SECRET;
  if (!secret || request.headers.get("X-Shopify-Shop-Domain") !== env.SHOPIFY_SHOP) return new Response(null,{status:401});
  const raw = await request.arrayBuffer();
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), {name:"HMAC",hash:"SHA-256"},false,["verify"]);
  const sig = request.headers.get("X-Shopify-Hmac-Sha256") || "";
  if (!/^[A-Za-z0-9+/]{43}=$/.test(sig) || !await crypto.subtle.verify("HMAC",key,Uint8Array.from(atob(sig), c=>c.charCodeAt(0)),raw)) return new Response(null,{status:401});
  const data = JSON.parse(new TextDecoder().decode(raw));
  const topic = request.headers.get("X-Shopify-Topic") || "";
  const id = String(topic.startsWith("orders/") ? data.id : data.order_id);
  if (data.test || !/^\d+$/.test(id)) return new Response(null,{status:204});
  try {
    const order = await fetchOrder(env,id);
    if (await storeOrders(env.DB,[order])) await announce(env,"shopify");
    return new Response(null,{status:204});
  } catch {
    return new Response(null,{status:503});
  }
}

export async function mapShopify(db:D1Database, variant:string, product:string) {
  if (!/^\d+$/.test(variant)) return false;
  const r = await db.prepare(`INSERT INTO shopify_mappings(id,variant,product_id,since)
    SELECT ?,?,id,? FROM products WHERE id=? AND is_active=1 ON CONFLICT(variant) DO NOTHING`)
    .bind(crypto.randomUUID(),variant,new Date().toISOString(),product).run();
  return !!r.meta.changes;
}

export async function shopifyView(db:D1Database, platform: "shopify" | "ikas" = "shopify") {
  const [products,mappings,sync,raw,stored,dispatched] = await db.batch<Record<string, string>>([
    db.prepare("SELECT id,sku,name,image_url AS imageUrl FROM products WHERE is_active=1 ORDER BY name"),
    db.prepare(`SELECT m.id,'${platform}' AS marketplace,m.variant AS marketplace_sku,m.since,p.sku AS product_sku,p.name AS product_name,p.image_url AS product_image_url FROM ${platform}_mappings m JOIN products p ON p.id=m.product_id WHERE p.is_active=1`),
    db.prepare("SELECT marketplace,last_sync_at,last_error,activated_at FROM marketplace_sync_state"),
    db.prepare(`SELECT variants FROM ${platform}_catalog WHERE id=1`),
    db.prepare(`SELECT snapshot FROM ${platform}_orders ORDER BY updated_at DESC`),
    db.prepare(`SELECT id,shipped_at FROM ${platform}_dispatch WHERE reversed_at IS NULL`)
  ]);
  const mapping = new Map(mappings.results.map(m=>[m.marketplace_sku,m]));
  const sent = new Map(dispatched.results.map(d=>[d.id,d.shipped_at]));
  const variants:Variant[]=JSON.parse(String(raw.results[0]?.variants ?? "[]"));
  const catalog = variants.map(v=>({ marketplace:platform,marketplace_sku:shortId(v.id),seller_stock_code:v.sku,
    barcode:v.barcode,title:v.displayName,image_url:v.image?.url || v.product.featuredImage?.url || null,is_active:Number(v.product.status==="ACTIVE") }));
  const activated=sync.results.find(s=>s.marketplace===platform)?.activated_at;
  const orders = stored.results.flatMap(row=>(JSON.parse(String(row.snapshot)) as Snapshot).lines).map((l:Line)=>{
    const m=mapping.get(l.marketplace_sku);
    const at=sent.get(l.id);
    return {...l,product_name:m?.product_name,product_sku:m?.product_sku,product_image_url:m?.product_image_url,
      status:l.status !== "processing" ? l.status : at ? "shipped" : activated && l.prepared_at && Date.parse(l.prepared_at)<Date.parse(activated) ? "historical" : "processing",shipped_at:l.shipped_at || at || null,stock_deducted:Number(!!at),
      eligible:!!m && !!l.prepared_at && Date.parse(l.prepared_at)>=Date.parse(String(m.since))};
  }).sort((a,b)=>Date.parse(b.order_date)-Date.parse(a.order_date));
  const pending=new Set(catalog.filter(v=>v.is_active).map(v=>v.marketplace_sku));
  for(const l of orders) if(platform === "ikas" || /^\d+$/.test(l.marketplace_sku)) pending.add(l.marketplace_sku);
  return { marketplace:platform, products:products.results,mappings:mappings.results,sync:sync.results,orders,catalog,returns:[],
    unmatched:[...pending].filter(v=>!mapping.has(v)).map(marketplace_sku=>({marketplace:platform,marketplace_sku})),
    catalogSummary:{total:catalog.length,active:catalog.filter(v=>v.is_active).length,
      activePackages:new Set(orders.filter(o=>["new","processing","preparing"].includes(o.status)).map(o=>o.package_id)).size} };
}

