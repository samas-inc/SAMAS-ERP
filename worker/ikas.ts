import type { D1Database } from "@cloudflare/workers-types";
import { announce, type StreamEnv } from "./order-room";

export interface IkasEnv extends StreamEnv {
  DB: D1Database;
  IKAS_STORE?: string;
  IKAS_CLIENT_ID?: string;
  IKAS_CLIENT_SECRET?: string;
}
type Address = {
  firstName: string;
  lastName: string;
  addressLine1: string;
  addressLine2: string;
  district?: { name: string };
  city?: { name: string };
};
type Package = {
  id: string;
  orderPackageNumber: string;
  orderLineItemIds: string[];
  createdAt: number;
  orderPackageFulfillStatus: string;
  updatedAt: number;
  deleted: boolean;
  trackingInfo?: { trackingNumber: string; cargoCompany: string };
};
type Order = {
  id: string;
  merchantId: string;
  orderNumber: string;
  orderedAt: number;
  updatedAt: number;
  cancelledAt: number | null;
  deliveredAt: number | null;
  status: string;
  orderPaymentStatus: string;
  shippingAddress?: Address;
  totalFinalPrice: number;
  currencyCode: string;
  orderPackages: Package[];
  orderLineItems: {
    id: string;
    quantity: number;
    price: number;
    discountPrice: number | null;
    status: string;
    deleted: boolean;
    variant: { id: string; name: string; barcodeList?: string[] };
  }[];
};
type Product = {
  id: string;
  name: string;
  deleted: boolean;
  variants: {
    id: string;
    sku: string;
    barcodeList?: string[];
    isActive: boolean;
    images?: { imageId: string }[];
  }[];
};
const orderFields = `id merchantId orderNumber orderedAt updatedAt cancelledAt deliveredAt status orderPaymentStatus
  totalFinalPrice currencyCode shippingAddress{firstName lastName addressLine1 addressLine2 district{name} city{name}}
  orderPackages{id createdAt updatedAt deleted orderPackageNumber orderPackageFulfillStatus orderLineItemIds trackingInfo{trackingNumber cargoCompany}}
  orderLineItems{id quantity price discountPrice status deleted variant{id name barcodeList}}`;
const productFields =
  "id name deleted variants{id sku barcodeList isActive images{imageId}}";
export async function ikasToken(env: IkasEnv) {
  const {
    IKAS_STORE: store,
    IKAS_CLIENT_ID: id,
    IKAS_CLIENT_SECRET: secret,
  } = env;
  if (!store || !/^[a-z0-9-]+$/.test(store) || !id || !secret)
    throw Error("ikas ayarları eksik.");
  const auth = await fetch(
    "https://" + store + ".myikas.com/api/admin/oauth/token",
    {
      method: "POST",
      redirect: "manual",
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: id,
        client_secret: secret,
      }),
    },
  );
  if (!auth.ok) throw Error("ikas oturum hatası " + auth.status);
  const token = (await auth.json()) as { access_token: string };
  return token.access_token;
}
async function connect(env: IkasEnv) {
  const accessToken = await ikasToken(env);
  return async function list<T>(
    resource: "listOrder" | "listProduct",
    filter = "",
    fields = resource === "listOrder" ? orderFields : productFields,
  ) {
    const rows: T[] = [];
    for (let page = 1; ; page++) {
      const query =
        "{" +
        resource +
        "(" +
        filter +
        "pagination:{page:" +
        page +
        ",limit:100}){count data{" +
        fields +
        "}}}";
      const response = await fetch(
        "https://api.myikas.com/api/v1/admin/graphql",
        {
          method: "POST",
          headers: {
            Authorization: "Bearer " + accessToken,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ query }),
        },
      );
      if (!response.ok) throw Error("ikas API hatası " + response.status);
      const result = (await response.json()) as {
        errors?: unknown[];
        data?: Record<string, { count: number; data: T[] }>;
      };
      const batch = result.data?.[resource];
      if (result.errors?.length || !batch)
        throw Error("ikas verileri alınamadı. " + resource);
      rows.push(...batch.data);
      if (rows.length >= batch.count) return rows;
      if (!batch.data.length) throw Error("ikas eksik sayfa döndürdü.");
    }
  };
}
const iso = (time: number) => new Date(time).toISOString();
function snapshot(o: Order) {
  const a = o.shippingAddress;
  const items = o.orderLineItems.filter(
    (l) =>
      (!l.deleted || l.status === "CANCELLED" || o.cancelledAt) &&
      l.quantity > 0,
  );
  const discount = items.reduce((sum, l) => sum + Math.max(0, l.price - (l.discountPrice ?? l.price)), 0);
  const lines = items.map((l) => {
    const pkg = o.orderPackages
      .filter((p) => !p.deleted && p.orderLineItemIds.includes(l.id))
      .sort((x, y) => y.updatedAt - x.updatedAt)[0];
    const state = pkg?.orderPackageFulfillStatus || l.status;
    const cancelled =
      o.cancelledAt ||
      o.status === "CANCELLED" ||
      l.status === "CANCELLED" ||
      state === "CANCELLED";
    const refunded =
      o.status === "REFUNDED" ||
      l.status === "REFUNDED" ||
      /^(REFUNDED|RETURN_|REFUND_REQUEST)/.test(state);
    const delivered = state === "DELIVERED" || !!o.deliveredAt;
    const status = cancelled
      ? "cancelled"
      : refunded
        ? "refund"
        : o.orderPaymentStatus !== "PAID"
          ? "waiting"
          : delivered
            ? "delivered"
            : state === "FULFILLED"
              ? "processing"
              : pkg
                ? "preparing"
                : "new";
    return {
      id: o.id + ":" + l.id,
      order_id: o.id,
      marketplace: "ikas",
      payment_status: o.orderPaymentStatus,
      package_status: state,
      order_number: o.orderNumber,
      order_date: iso(o.orderedAt),
      updated_at: iso(o.updatedAt),
      package_id: pkg?.id || o.id,
      shipment_number: pkg?.orderPackageNumber || null,
      marketplace_sku: l.variant.id,
      marketplace_product_name: l.variant.name,
      barcode: l.variant.barcodeList?.[0] || null,
      customer_name: a
        ? [a.firstName, a.lastName].filter(Boolean).join(" ")
        : null,
      delivery_address: a
        ? [a.addressLine1, a.addressLine2, a.district?.name, a.city?.name]
            .filter(Boolean)
            .join(" ")
        : null,
      quantity: l.quantity,
      status,
      prepared_at: pkg ? iso(pkg.createdAt) : null,
      shipped_at: null,
      delivered_at: delivered
        ? iso(o.deliveredAt || pkg?.updatedAt || o.updatedAt)
        : null,
      cancelled_at: cancelled ? iso(o.cancelledAt || o.updatedAt) : null,
      tracking_number: pkg?.trackingInfo?.trackingNumber || null,
      cargo_company: pkg?.trackingInfo?.cargoCompany || null,
      tracking_url: null,
      unit_price_cents: Math.round((l.price * 100) / l.quantity),
      package_total_cents: Math.round(o.totalFinalPrice * 100),
      discount_cents: Math.round(discount * 100),
      currency: o.currencyCode,
    };
  });
  return JSON.stringify({
    number: o.orderNumber,
    cancelled: !!o.cancelledAt || o.status === "CANCELLED",
    lines,
  });
}

function save(db: D1Database, o: Order) {
  return db
    .prepare(
      `INSERT INTO ikas_orders VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET
    updated_at=excluded.updated_at,snapshot=excluded.snapshot WHERE excluded.updated_at>=ikas_orders.updated_at
    AND excluded.snapshot<>ikas_orders.snapshot AND (ikas_orders.snapshot->>'cancelled'=0 OR excluded.snapshot->>'cancelled'=1)`,
    )
    .bind(o.id, iso(o.updatedAt), snapshot(o));
}

export async function syncIkas(env: IkasEnv, full: boolean) {
  if (!env.IKAS_CLIENT_SECRET) return;
  const db = env.DB,
    now = new Date().toISOString();
  try {
    const list = await connect(env);
    const last = await db
      .prepare(
        "SELECT last_sync_at FROM marketplace_sync_state WHERE marketplace='ikas'",
      )
      .first<string>("last_sync_at");
    const orders = await list<Order>(
      "listOrder",
      full || !last
        ? ""
        : "updatedAt:{gte:" + (Date.parse(last) - 600000) + "},",
    );
    let changed = false;
    for (let i = 0; i < orders.length; i += 40) {
      const results = await db.batch(
        orders.slice(i, i + 40).map((o) => save(db, o)),
      );
      if (results.some((r) => r.meta.changes)) changed = true;
    }
    if (full || !last) {
      const products = await list<Product>("listProduct");
      const merchant = orders[0]?.merchantId;
      const variants = products
        .filter((p) => !p.deleted)
        .flatMap((p) =>
          p.variants.map((v) => {
            const image = v.images?.[0]?.imageId;
            return {
              id: v.id,
              displayName: p.name,
              sku: v.sku,
              barcode: v.barcodeList?.[0] || null,
              image:
                image && merchant
                  ? {
                      url:
                        "https://cdn.myikas.com/images/" +
                        merchant +
                        "/" +
                        image +
                        "/540.webp",
                    }
                  : null,
              product: { id: p.id, status: v.isActive ? "ACTIVE" : "INACTIVE" },
            };
          }),
        );
      const result = await db
        .prepare(
          "INSERT INTO ikas_catalog VALUES(1,?) ON CONFLICT(id) DO UPDATE SET variants=excluded.variants WHERE variants<>excluded.variants",
        )
        .bind(JSON.stringify(variants))
        .run();
      if (result.meta.changes) changed = true;
    }
    await db
      .prepare(
        `INSERT INTO marketplace_sync_state(marketplace,last_sync_at,activated_at) VALUES('ikas',?,?)
      ON CONFLICT(marketplace) DO UPDATE SET last_sync_at=excluded.last_sync_at,last_error=NULL,
      activated_at=COALESCE(activated_at,excluded.activated_at) WHERE last_sync_at IS NULL OR last_sync_at<excluded.last_sync_at`,
      )
      .bind(now, now)
      .run();
    if (changed || full) await announce(env, "ikas");
    return { changed };
  } catch (error) {
    console.error("ikas sync", error instanceof Error ? error.message.slice(0,150) : "unknown");
    const message =
      error instanceof Error && error.message.startsWith("ikas")
        ? error.message
        : "ikas eşitlemesi başarısız.";
    await db
      .prepare(
        "INSERT INTO marketplace_sync_state(marketplace,last_error) VALUES('ikas',?) ON CONFLICT(marketplace) DO UPDATE SET last_error=excluded.last_error WHERE last_error IS NOT excluded.last_error",
      )
      .bind(message)
      .run();
  }
}

export async function ikasLoonaContact(env: IkasEnv, id: string) {
  const order = await env.DB.prepare(`SELECT o.id FROM ikas_orders o, json_each(o.snapshot, '$.lines') l
    LEFT JOIN ikas_mappings m ON m.variant = l.value->>'marketplace_sku'
    LEFT JOIN products p ON p.id = m.product_id AND p.is_active = 1
    WHERE o.id = ? AND (l.value->>'marketplace_product_name' LIKE '%loona%'
      OR p.name LIKE '%loona%' OR p.sku LIKE '%loona%') LIMIT 1`).bind(id).first();
  if (!order) return null;
  const list = await connect(env);
  const [row] = await list<{
    id: string;
    shippingAddress?: { phone?: string };
    customer?: { phone?: string; email?: string };
  }>("listOrder", 'id:{eq:"' + id + '"},', "id shippingAddress{phone} customer{phone email}");
  if (row?.id !== id) return null;
  return {
    telefon: row.shippingAddress?.phone?.trim() || row.customer?.phone?.trim() || "",
    email: row.customer?.email?.trim() || "",
  };
}

export async function mapIkas(
  db: D1Database,
  variant: string,
  product: string,
) {
  if (!/^[a-f0-9-]{36}$/i.test(variant)) return false;
  const result = await db
    .prepare(
      `INSERT INTO ikas_mappings(id,variant,product_id,since)
    SELECT ?,?,id,? FROM products WHERE id=? AND is_active=1 ON CONFLICT(variant) DO NOTHING`,
    )
    .bind(crypto.randomUUID(), variant, new Date().toISOString(), product)
    .run();
  return !!result.meta.changes;
}
export async function confirmIkas(env: IkasEnv, id: string, pkg: string) {
  const list = await connect(env);
  const [o] = await list<Order>("listOrder", 'id:{eq:"' + id + '"},');
  if (!o || o.id !== id) return false;
  const db = env.DB;
  const [, result] = await db.batch([
    save(db, o),
    db
      .prepare(
        `INSERT INTO ikas_dispatch(id,order_id,product_id,quantity,shipped_at,order_number)
    SELECT l.value->>'id',o.id,m.product_id,l.value->>'quantity',?3,o.snapshot->>'number'
    FROM ikas_orders o,json_each(o.snapshot,'$.lines') l
    JOIN ikas_mappings m ON m.variant=l.value->>'marketplace_sku'
    WHERE o.id=?1 AND o.snapshot=?4 AND l.value->>'package_id'=?2 AND l.value->>'status'='processing'
    AND NOT EXISTS(SELECT 1 FROM json_each(o.snapshot,'$.lines') x
      LEFT JOIN ikas_mappings b ON b.variant=x.value->>'marketplace_sku'
      LEFT JOIN products p ON p.id=b.product_id AND p.is_active=1
      WHERE x.value->>'package_id'=?2 AND (p.id IS NULL OR x.value->>'status'<>'processing' OR x.value->>'prepared_at'<b.since))
    ON CONFLICT(id) DO NOTHING`,
      )
      .bind(id, pkg, new Date().toISOString(), snapshot(o)),
  ]);
  return !!result.meta.changes;
}
