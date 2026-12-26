import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";

export interface MarketplaceEnv {
  DB: D1Database;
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

type ShipmentLine = {
  packageId: string;
  lineId: string;
  orderNumber: string;
  sku: string;
  quantity: number;
  status: "new" | "processing" | "shipped" | "delivered" | "cancelled";
  occurredAt: string;
  orderDate: string | null;
  customerName: string | null;
  cargoCompany: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  barcode: string | null;
  productName: string | null;
  unitPriceCents: number | null;
  discountCents: number | null;
  packageTotalCents: number | null;
  deliveryAddress: string | null;
  shipmentNumber: string | null;
  trendyolCargoTrackingNumber: string | null;
  trendyolCargoPayer: "seller" | "trendyol" | null;
};

const asObject = (v: unknown): Record<string, unknown> => v && typeof v === "object" ? v as Record<string, unknown> : {};
const str = (v: unknown) => v == null ? "" : String(v);
const nonEmpty = (value: unknown) => str(value).trim() || null;
function isoDate(value: unknown): string | null {
  if (value == null || value === "") return null;
  const numeric = Number(value);
  const date = Number.isFinite(numeric) && numeric > 0 ? new Date(numeric) : new Date(str(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}
function cents(value: unknown): number | null {
  const amount = Number(value);
  return Number.isFinite(amount) ? Math.round(amount * 100) : null;
}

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

function trendyolLines(data: unknown, status: ShipmentLine["status"]): ShipmentLine[] {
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
      const sku = nonEmpty(line.barcode) || str(line.stockCode);
      const lineId = str(line.lineId ?? line.orderLineId ?? line.id);
    const histories = Array.isArray(pack.packageHistories) ? pack.packageHistories.map(asObject) : [];
    const shippedHistory = histories.find((history) => str(history.status).toLowerCase() === "shipped");
    const rawDate = status === "shipped" || status === "delivered"
      ? shippedHistory?.createdDate ?? pack.originShipmentDate ?? pack.packageLastModifiedDate ?? pack.lastModifiedDate
      : pack.packageLastModifiedDate ?? pack.lastModifiedDate;
    const numericDate = Number(rawDate);
    const occurredAt = Number.isFinite(numericDate) && numericDate > 0
      ? new Date(numericDate).toISOString()
      : new Date(str(rawDate) || Date.now()).toISOString();
    const customerName = [pack.customerFirstName, pack.customerLastName].map(str).filter(Boolean).join(" ") || null;
    const lineTotal = Number(line.lineGrossAmount);
    const unitPrice = line.lineUnitPrice ?? line.unitPrice ?? (Number.isFinite(lineTotal) && quantity > 0 ? lineTotal / quantity : null);
    if (packageId && lineId && sku && quantity > 0) result.push({
      packageId, lineId, orderNumber, sku, quantity, status, occurredAt,
      orderDate: isoDate(pack.orderDate ?? pack.createdDate),
      customerName,
      cargoCompany: nonEmpty(pack.cargoProviderName),
      trackingNumber: nonEmpty(pack.cargoTrackingNumber ?? pack.cargoSenderNumber),
      trendyolCargoTrackingNumber: nonEmpty(pack.cargoTrackingNumber),
      trendyolCargoPayer: pack.whoPays === 1 || pack.whoPays === "1" ? "seller" : "trendyol",
      trackingUrl: nonEmpty(pack.cargoTrackingLink),
      barcode: nonEmpty(line.barcode),
      productName: nonEmpty(line.productName),
      unitPriceCents: cents(line.lineUnitPrice ?? unitPrice),
      discountCents: cents(pack.packageTotalDiscount ?? pack.totalDiscount ?? line.lineTotalDiscount ?? (Number(line.lineSellerDiscount ?? 0) + Number(line.lineTyDiscount ?? 0))),
      packageTotalCents: cents(pack.packageTotalPrice ?? pack.totalPrice),
      deliveryAddress: (() => {
        const address = asObject(pack.shipmentAddress);
        return nonEmpty(address.fullAddress || [address.address1, address.address2, address.district, address.city, address.postalCode].map(str).filter(Boolean).join(", "));
      })(),
      shipmentNumber: nonEmpty(pack.shipmentNumber),
    });
    }
  }
  return result;
}

async function fetchTrendyol(env: MarketplaceEnv, previousSync: string | null): Promise<ShipmentLine[]> {
  if (!env.TRENDYOL_SELLER_ID || (!env.TRENDYOL_TOKEN && (!env.TRENDYOL_API_KEY || !env.TRENDYOL_API_SECRET))) throw new Error("Trendyol API bilgileri yapılandırılmamış.");
  // Trendyol token is already the Base64 Basic Auth credential. Prefer it when
  // configured; otherwise build the credential from the API key/secret pair.
  const credentials = env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`);
  const authorization = `Basic ${credentials}`;
  const output: ShipmentLine[] = [];
  const statuses = [
    { api: "Awaiting", local: "new" },
    { api: "Verified", local: "new" },
    { api: "Created", local: "new" },
    { api: "Picking", local: "processing" },
    { api: "Invoiced", local: "processing" },
    { api: "Shipped", local: "shipped" },
    { api: "AtCollectionPoint", local: "shipped" },
    { api: "Delivered", local: "delivered" },
    { api: "UnDelivered", local: "shipped" },
    { api: "Cancelled,UnSupplied", local: "cancelled" },
  ] as const;
  const now = Date.now();
  const monthAgo = now - 30 * 24 * 60 * 60 * 1000;
  const parsedPreviousSync = previousSync ? Date.parse(previousSync) : Number.NaN;
  const rangeStart = Number.isFinite(parsedPreviousSync)
    ? Math.max(monthAgo, parsedPreviousSync - 24 * 60 * 60 * 1000)
    : monthAgo;
  const ranges: Array<{ start: number; end: number }> = [];
  const maxRangeMs = 13 * 24 * 60 * 60 * 1000;
  for (let start = rangeStart; start < now; start += maxRangeMs) {
    ranges.push({ start, end: Math.min(start + maxRangeMs, now) });
  }
  for (const { api, local } of statuses) {
    for (const range of ranges) {
      for (let page = 0; page < 50; page++) {
        const url = new URL(`https://apigw.trendyol.com/integration/order/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/v2/orders`);
        url.searchParams.set("status", api);
        url.searchParams.set("startDate", String(range.start)); url.searchParams.set("endDate", String(range.end));
        url.searchParams.set("page", String(page)); url.searchParams.set("size", "200");
        url.searchParams.set("orderByField", "PackageLastModifiedDate"); url.searchParams.set("orderByDirection", "DESC");
        const pageData = asObject(await marketplaceFetch(url.toString(), authorization, `${env.TRENDYOL_SELLER_ID} - SelfIntegration`));
        output.push(...trendyolLines(pageData, local));
        const totalPages = Number(pageData.totalPages ?? 1);
        if (page + 1 >= totalPages || !Array.isArray(pageData.content) || pageData.content.length === 0) break;
      }
    }
  }
  return output;
}

export async function getTrendyolCommonLabel(env: MarketplaceEnv, packageId: string) {
  if (env.TRENDYOL_COMMON_LABEL_ENABLED !== "true") {
    throw new Error("Trendyol ortak etiket yetkisi henüz açılmadı. Yetki açılana kadar sipariş Picking durumuna geçirilmedi.");
  }
  if (!env.TRENDYOL_SELLER_ID || (!env.TRENDYOL_TOKEN && (!env.TRENDYOL_API_KEY || !env.TRENDYOL_API_SECRET))) {
    throw new Error("Trendyol API bilgileri yapılandırılmamış.");
  }
  const credentials = env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`);
  const authorization = `Basic ${credentials}`;
  const userAgent = `${env.TRENDYOL_SELLER_ID} - SelfIntegration`;
  const orderLines = await env.DB.prepare(`SELECT line_id, quantity, status, trendyol_cargo_tracking_number, trendyol_cargo_payer
    FROM marketplace_shipment_lines WHERE marketplace = 'trendyol' AND package_id = ?`).bind(packageId)
    .all<{ line_id: string; quantity: number; status: string; trendyol_cargo_tracking_number: string | null; trendyol_cargo_payer: string | null }>();
  if (!orderLines.results.length) throw new Error("Bu paket eşitlenmiş Trendyol siparişlerinde bulunamadı.");
  if (orderLines.results.some((line) => line.trendyol_cargo_payer === "seller")) {
    throw new Error("Bu sipariş satıcı öder kargo modelinde. Trendyol’un ortak etiket API’si bu siparişe etiket üretmiyor; etiketi kargo firmasından alın.");
  }
  const trackingNumber = orderLines.results.find((line) => line.trendyol_cargo_tracking_number)?.trendyol_cargo_tracking_number;
  if (!trackingNumber) throw new Error("Webhook paketinde cargoTrackingNumber yok. Siparişleri eşitleyin; cargoSenderNumber bu etiket servisinde kullanılamaz.");
  if (orderLines.results.some((line) => line.status === "cancelled")) throw new Error("İptal edilmiş sipariş için Trendyol etiketi alınamaz.");

  if (orderLines.results.some((line) => line.status === "new" || line.status === "open")) {
    const lines = orderLines.results.map((line) => ({ lineId: Number(line.line_id), quantity: line.quantity }));
    if (lines.some((line) => !Number.isSafeInteger(line.lineId) || line.lineId <= 0 || !Number.isSafeInteger(line.quantity) || line.quantity <= 0)) {
      throw new Error("Paketin ürün satır bilgileri Picking durumuna geçirilemedi.");
    }
    const pickingUrl = `https://apigw.trendyol.com/integration/order/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/shipment-packages/${encodeURIComponent(packageId)}`;
    const pickingResponse = await fetch(pickingUrl, {
      method: "PUT",
      headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ lines, params: {}, status: "Picking" }),
    });
    if (!pickingResponse.ok) {
      const detail = (await pickingResponse.text()).slice(0, 300);
      throw new Error(`Trendyol siparişi Picking durumuna alınamadı (${pickingResponse.status}). ${detail}`);
    }
    const updatedAt = new Date().toISOString();
    await env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'processing', updated_at = ? WHERE marketplace = 'trendyol' AND package_id = ? AND status IN ('new', 'open')")
      .bind(updatedAt, packageId).run();
  }

  const url = `https://apigw.trendyol.com/integration/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/common-label/${encodeURIComponent(trackingNumber)}`;
  const created = await fetch(url, {
    method: "POST",
    headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ format: "ZPL", boxQuantity: 1 }),
  });
  if (!created.ok) {
    const detail = (await created.text()).slice(0, 500);
    throw new Error(`Trendyol etiket isteği ${created.status}: ${detail || created.statusText}`);
  }
  let barcodeRegistrationPending = false;
  const retryDelaysMs = [1_000, 2_000, 3_000, 5_000, 8_000];
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt++) {
    const response = await fetch(url, { headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json" } });
    if (!response.ok && response.status !== 404) {
      const detail = (await response.text()).slice(0, 500);
      if (response.status === 400 && detail.includes("BARCODE_NOT_FOUND_PACKAGE_CREATED")) {
        barcodeRegistrationPending = true;
        if (attempt < retryDelaysMs.length) {
          await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
          continue;
        }
        break;
      }
      throw new Error(`Trendyol etiketi alınamadı (${response.status}): ${detail || "Bu gönderi ortak etiket kapsamı dışında olabilir."}`);
    }
    if (response.ok) {
      const result = await response.json() as { data?: Array<{ label?: unknown; format?: unknown }> };
      const labels = Array.isArray(result.data)
        ? result.data.map((item) => item?.label).filter((label): label is string => typeof label === "string" && label.trim().length > 0)
        : [];
      if (labels.length) return { labels, format: "ZPL" as const };
    }
    if (attempt < retryDelaysMs.length) await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]));
  }
  if (barcodeRegistrationPending) {
    throw new Error("Trendyol barkodu henÃ¼z kaydetmedi. Paket Picking durumunda; kÄ±sa sÃ¼re sonra etiketi yeniden yazdÄ±rÄ±n.");
  }
  throw new Error("Trendyol bu gönderi için henüz etiket döndürmedi. Kargo firması ve sipariş durumunu kontrol edin.");
}

function hepsiLines(data: unknown, status: ShipmentLine["status"]): ShipmentLine[] {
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
      const rawDate = status === "cancelled"
        ? line.cancelDate ?? line.CancelDate ?? pack.cancelDate ?? pack.CancelDate
        : status === "delivered"
          ? pack.deliveredDate ?? pack.DeliveredDate ?? pack.deliveryDate ?? pack.DeliveryDate
          : status === "shipped"
            ? pack.shippedDate ?? pack.ShippedDate
            : line.orderDate ?? line.OrderDate ?? pack.orderDate ?? pack.OrderDate;
      const occurredAt = str(rawDate) || new Date().toISOString();
      const linePrice = asObject(line.unitPrice ?? line.price);
      const totalPrice = asObject(line.totalPrice);
      if (resolvedPackageId && lineId && sku && quantity > 0) result.push({
        packageId: resolvedPackageId, lineId, orderNumber, sku, quantity, status, occurredAt,
        orderDate: isoDate(line.orderDate ?? line.OrderDate ?? pack.orderDate ?? pack.OrderDate),
        customerName: nonEmpty(line.customerName ?? line.CustomerName ?? pack.customerName ?? pack.CustomerName),
        cargoCompany: nonEmpty(pack.cargoCompany ?? pack.CargoCompany ?? pack.cargoProviderName),
        trackingNumber: nonEmpty(pack.trackingInfoCode ?? pack.trackingNumber ?? pack.trackingCode ?? pack.barcode),
        trackingUrl: nonEmpty(pack.trackingInfoUrl ?? pack.trackingUrl),
        barcode: nonEmpty(line.barcode ?? line.Barcode),
        productName: nonEmpty(line.name ?? line.productName ?? line.ProductName),
        unitPriceCents: cents(linePrice.amount ?? line.priceAmount ?? Number(totalPrice.amount) / Math.max(1, quantity)),
        discountCents: cents(line.discountAmount ?? line.discount ?? 0),
        packageTotalCents: cents(pack.totalPrice ?? pack.TotalPrice ?? Number(totalPrice.amount)),
        deliveryAddress: nonEmpty(pack.deliveryAddress ?? pack.address ?? line.deliveryAddress),
        shipmentNumber: nonEmpty(pack.shipmentNumber ?? pack.ShipmentNumber),
        trendyolCargoTrackingNumber: null,
        trendyolCargoPayer: null,
      });
    }
  }
  return result;
}

async function fetchHepsiburada(env: MarketplaceEnv): Promise<ShipmentLine[]> {
  if (!env.HEPSIBURADA_MERCHANT_ID || !env.HEPSIBURADA_USERNAME || !env.HEPSIBURADA_PASSWORD) throw new Error("Hepsiburada API bilgileri yapılandırılmamış.");
  const merchantId = encodeURIComponent(env.HEPSIBURADA_MERCHANT_ID);
  const authorization = `Basic ${btoa(`${env.HEPSIBURADA_USERNAME}:${env.HEPSIBURADA_PASSWORD}`)}`;
  const output: ShipmentLine[] = [];
  const feeds = [
    { path: "orders/merchantid", suffix: "", status: "new" },
    { path: "packages/merchantid", suffix: "", status: "processing" },
    { path: "packages/merchantid", suffix: "/shipped", status: "shipped" },
    { path: "packages/merchantid", suffix: "/delivered", status: "delivered" },
    { path: "packages/merchantid", suffix: "/undelivered", status: "shipped" },
    { path: "orders/merchantid", suffix: "/cancelled", status: "cancelled" },
  ] as const;
  for (const { path, suffix, status } of feeds) {
    for (let offset = 0; offset < 2500; offset += 50) {
      const url = `https://oms-external.hepsiburada.com/${path}/${merchantId}${suffix}?limit=50&offset=${offset}`;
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

async function syncTrendyolCatalog(env: MarketplaceEnv) {
  if (!env.TRENDYOL_SELLER_ID) throw new Error("Trendyol Seller ID eksik.");
  const credentials = env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`);
  const authorization = `Basic ${credentials}`;
  const contents: Record<string, unknown>[] = [];
  for (let page = 0; page < 100; page++) {
    const url = new URL(`https://apigw.trendyol.com/integration/product/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/products/approved`);
    url.searchParams.set("page", String(page)); url.searchParams.set("size", "100");
    const response = asObject(await marketplaceFetch(url.toString(), authorization, `${env.TRENDYOL_SELLER_ID} - SelfIntegration`));
    const pageContents = Array.isArray(response.content) ? response.content.map(asObject) : [];
    contents.push(...pageContents);
    if (pageContents.length === 0 || page + 1 >= Number(response.totalPages ?? 1)) break;
  }
  if (contents.length === 0) throw new Error("Trendyol ürün kataloğu boş geldi; mevcut katalog korunuyor.");
  const now = new Date().toISOString();
  const rows = contents.flatMap((content) => {
    const contentId = str(content.contentId);
    const variants = Array.isArray(content.variants) ? content.variants.map(asObject) : [];
    const firstImage = Array.isArray(content.images) ? nonEmpty(asObject(content.images[0]).url) : null;
    return variants.map((variant) => {
      const barcode = nonEmpty(variant.barcode);
      const sku = barcode || nonEmpty(variant.stockCode);
      if (!sku) return null;
      const price = asObject(variant.price);
      const stock = asObject(variant.stock);
      return env.DB.prepare(`INSERT INTO marketplace_catalog_products
        (id, marketplace, content_id, product_main_id, marketplace_sku, barcode, title, image_url, is_active, is_archived, quantity, sale_price_cents, updated_at, seller_stock_code)
        VALUES (?, 'trendyol', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(marketplace, marketplace_sku) DO UPDATE SET content_id = excluded.content_id,
          product_main_id = excluded.product_main_id, barcode = excluded.barcode, title = excluded.title,
          image_url = excluded.image_url, is_active = excluded.is_active, is_archived = excluded.is_archived,
          quantity = excluded.quantity, sale_price_cents = excluded.sale_price_cents, updated_at = excluded.updated_at,
          seller_stock_code = excluded.seller_stock_code
        WHERE marketplace_catalog_products.content_id IS NOT excluded.content_id
          OR marketplace_catalog_products.product_main_id IS NOT excluded.product_main_id
          OR marketplace_catalog_products.barcode IS NOT excluded.barcode
          OR marketplace_catalog_products.title IS NOT excluded.title
          OR marketplace_catalog_products.image_url IS NOT excluded.image_url
          OR marketplace_catalog_products.is_active IS NOT excluded.is_active
          OR marketplace_catalog_products.is_archived IS NOT excluded.is_archived
          OR marketplace_catalog_products.quantity IS NOT excluded.quantity
          OR marketplace_catalog_products.sale_price_cents IS NOT excluded.sale_price_cents
          OR marketplace_catalog_products.seller_stock_code IS NOT excluded.seller_stock_code`)
        .bind(`${contentId}:${sku}`, contentId, str(content.productMainId), sku, barcode, str(content.title), firstImage,
          variant.onSale ? 1 : 0, variant.archived ? 1 : 0, Number.isFinite(Number(stock.quantity)) ? Number(stock.quantity) : null,
          cents(price.salePrice), now, nonEmpty(variant.stockCode));
    }).filter((statement): statement is D1PreparedStatement => statement !== null);
  });
  for (let offset = 0; offset < rows.length; offset += 50) await env.DB.batch(rows.slice(offset, offset + 50));
  const presentSkus = new Set(contents.flatMap((content) => (Array.isArray(content.variants) ? content.variants.map(asObject) : []).map((v) => nonEmpty(v.barcode) || nonEmpty(v.stockCode)).filter((v): v is string => Boolean(v)).map((sku) => sku.toLowerCase())));
  const oldRows = await env.DB.prepare("SELECT marketplace_sku FROM marketplace_catalog_products WHERE marketplace = 'trendyol'").all<{ marketplace_sku: string }>();
  const removed = oldRows.results.filter((row) => !presentSkus.has(row.marketplace_sku.toLowerCase()));
  for (let offset = 0; offset < removed.length; offset += 50) {
    await env.DB.batch(removed.slice(offset, offset + 50).map((row) => env.DB.prepare("DELETE FROM marketplace_catalog_products WHERE marketplace = 'trendyol' AND marketplace_sku = ?").bind(row.marketplace_sku)));
  }
}

async function syncTrendyolReturns(env: MarketplaceEnv) {
  if (!env.TRENDYOL_SELLER_ID) throw new Error("Trendyol Seller ID eksik.");
  const credentials = env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`);
  const authorization = `Basic ${credentials}`;
  const statuses = ["Created", "WaitingInAction", "WaitingFraudCheck", "Accepted", "Cancelled", "Rejected", "Unresolved", "InAnalysis"];
  const returns = new Map<string, D1PreparedStatement>();
  const now = new Date().toISOString();
  for (const status of statuses) {
    for (let page = 0; page < 50; page++) {
      const url = new URL(`https://apigw.trendyol.com/integration/order/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/claims`);
      url.searchParams.set("claimItemStatus", status); url.searchParams.set("size", "100"); url.searchParams.set("page", String(page));
      const response = asObject(await marketplaceFetch(url.toString(), authorization, `${env.TRENDYOL_SELLER_ID} - SelfIntegration`));
      const claims = Array.isArray(response.content) ? response.content.map(asObject) : [];
      for (const claim of claims) {
        const outerItems = Array.isArray(claim.items) ? claim.items.map(asObject) : [];
        for (const item of outerItems) {
          const orderLine = asObject(item.orderLine);
          const claimItems = Array.isArray(item.claimItems) ? item.claimItems.map(asObject) : [];
          for (const claimItem of claimItems) {
            const claimId = str(claim.claimId ?? claim.id);
            const claimItemId = str(claimItem.id ?? claimItem.orderLineItemId ?? orderLine.id);
            const key = `${claimId}:${claimItemId}`;
            const customerName = [claim.customerFirstName, claim.customerLastName].map(str).filter(Boolean).join(" ") || null;
            const claimStatus = nonEmpty(asObject(claimItem.claimItemStatus).name) || status;
            returns.set(key, env.DB.prepare(`INSERT INTO marketplace_returns
              (id, marketplace, claim_id, claim_item_id, order_package_id, order_number, marketplace_sku, product_name, quantity,
               unit_price_cents, status, order_date, claim_date, customer_name, cargo_company, tracking_number, tracking_url, updated_at)
              VALUES (?, 'trendyol', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(marketplace, claim_id, claim_item_id) DO UPDATE SET order_package_id = excluded.order_package_id,
                order_number = excluded.order_number, marketplace_sku = excluded.marketplace_sku, product_name = excluded.product_name,
                quantity = excluded.quantity, unit_price_cents = excluded.unit_price_cents, status = excluded.status,
                order_date = excluded.order_date, claim_date = excluded.claim_date, customer_name = excluded.customer_name,
                cargo_company = excluded.cargo_company, tracking_number = excluded.tracking_number, tracking_url = excluded.tracking_url,
                updated_at = excluded.updated_at
              WHERE marketplace_returns.order_package_id IS NOT excluded.order_package_id
                OR marketplace_returns.order_number IS NOT excluded.order_number
                OR marketplace_returns.marketplace_sku IS NOT excluded.marketplace_sku
                OR marketplace_returns.product_name IS NOT excluded.product_name
                OR marketplace_returns.quantity IS NOT excluded.quantity
                OR marketplace_returns.unit_price_cents IS NOT excluded.unit_price_cents
                OR marketplace_returns.status IS NOT excluded.status
                OR marketplace_returns.order_date IS NOT excluded.order_date
                OR marketplace_returns.claim_date IS NOT excluded.claim_date
                OR marketplace_returns.customer_name IS NOT excluded.customer_name
                OR marketplace_returns.cargo_company IS NOT excluded.cargo_company
                OR marketplace_returns.tracking_number IS NOT excluded.tracking_number
                OR marketplace_returns.tracking_url IS NOT excluded.tracking_url`)
              .bind(await stableId(`trendyol-return:${key}`), claimId, claimItemId, str(claim.orderShipmentPackageId) || null,
                str(claim.orderNumber), nonEmpty(orderLine.merchantSku ?? orderLine.barcode), nonEmpty(orderLine.productName),
                Math.max(1, claimItems.length), cents(orderLine.price), claimStatus, isoDate(claim.orderDate), isoDate(claim.claimDate),
                customerName, nonEmpty(claim.cargoProviderName), nonEmpty(claim.cargoTrackingNumber), nonEmpty(claim.cargoTrackingLink), now));
          }
        }
      }
      if (claims.length === 0 || page + 1 >= Number(response.totalPages ?? 1)) break;
    }
  }
  const statements = [...returns.values()];
  for (let offset = 0; offset < statements.length; offset += 50) await env.DB.batch(statements.slice(offset, offset + 50));
}

async function applyLine(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada", line: ShipmentLine, activatedAt: string, productId: string | null) {
  const id = await stableId(`${marketplace}:${line.packageId}:${line.lineId}`);
  const now = new Date().toISOString();
  const statements = [
    env.DB.prepare(`INSERT OR IGNORE INTO marketplace_shipment_lines
      (id, marketplace, package_id, line_id, order_number, marketplace_sku, quantity, product_id, status, updated_at,
       order_date, customer_name, cargo_company, tracking_number, tracking_url, barcode, marketplace_product_name, unit_price_cents,
       discount_cents, package_total_cents, delivery_address, shipment_number, trendyol_cargo_tracking_number, trendyol_cargo_payer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, marketplace, line.packageId, line.lineId, line.orderNumber, line.sku, line.quantity, productId, now,
        line.orderDate, line.customerName, line.cargoCompany, line.trackingNumber, line.trackingUrl, line.barcode, line.productName, line.unitPriceCents,
        line.discountCents, line.packageTotalCents, line.deliveryAddress, line.shipmentNumber, line.trendyolCargoTrackingNumber, line.trendyolCargoPayer),
    env.DB.prepare(`UPDATE marketplace_shipment_lines SET product_id = COALESCE(product_id, ?), marketplace_sku = ?, updated_at = ?,
      order_date = COALESCE(?, order_date), customer_name = COALESCE(?, customer_name), cargo_company = COALESCE(?, cargo_company),
      tracking_number = COALESCE(?, tracking_number), tracking_url = COALESCE(?, tracking_url), barcode = COALESCE(?, barcode),
      marketplace_product_name = COALESCE(?, marketplace_product_name), unit_price_cents = COALESCE(?, unit_price_cents),
      discount_cents = COALESCE(?, discount_cents), package_total_cents = COALESCE(?, package_total_cents),
      delivery_address = COALESCE(?, delivery_address), shipment_number = COALESCE(?, shipment_number),
      trendyol_cargo_tracking_number = COALESCE(?, trendyol_cargo_tracking_number), trendyol_cargo_payer = COALESCE(?, trendyol_cargo_payer)
      WHERE id = ? AND (marketplace_sku != ? COLLATE NOCASE
        OR (product_id IS NULL AND ? IS NOT NULL)
        OR (order_date IS NULL AND ? IS NOT NULL)
        OR (customer_name IS NULL AND ? IS NOT NULL)
        OR (cargo_company IS NULL AND ? IS NOT NULL)
        OR (tracking_number IS NULL AND ? IS NOT NULL)
        OR (tracking_url IS NULL AND ? IS NOT NULL)
        OR (barcode IS NULL AND ? IS NOT NULL)
        OR (marketplace_product_name IS NULL AND ? IS NOT NULL)
        OR (unit_price_cents IS NULL AND ? IS NOT NULL)
        OR (discount_cents IS NULL AND ? IS NOT NULL)
        OR (package_total_cents IS NULL AND ? IS NOT NULL)
        OR (delivery_address IS NULL AND ? IS NOT NULL)
        OR (shipment_number IS NULL AND ? IS NOT NULL)
        OR (trendyol_cargo_tracking_number IS NULL AND ? IS NOT NULL)
        OR (trendyol_cargo_payer IS NULL AND ? IS NOT NULL))`)
      .bind(productId, line.sku, now, line.orderDate, line.customerName, line.cargoCompany, line.trackingNumber, line.trackingUrl,
        line.barcode, line.productName, line.unitPriceCents, line.discountCents, line.packageTotalCents, line.deliveryAddress, line.shipmentNumber,
        line.trendyolCargoTrackingNumber, line.trendyolCargoPayer,
        id, line.sku, productId, line.orderDate, line.customerName, line.cargoCompany, line.trackingNumber, line.trackingUrl, line.barcode,
        line.productName, line.unitPriceCents, line.discountCents, line.packageTotalCents, line.deliveryAddress, line.shipmentNumber,
        line.trendyolCargoTrackingNumber, line.trendyolCargoPayer),
  ];
  if (line.status === "new" || line.status === "processing") {
    statements.push(env.DB.prepare("UPDATE marketplace_shipment_lines SET status = ?, updated_at = ? WHERE id = ? AND shipped_at IS NULL AND cancelled_at IS NULL AND status IS NOT ?")
      .bind(line.status, now, id, line.status));
  } else if (line.status === "shipped" || line.status === "delivered") {
    statements.push(env.DB.prepare("UPDATE marketplace_shipment_lines SET status = ?, shipped_at = COALESCE(shipped_at, ?), updated_at = ? WHERE id = ? AND cancelled_at IS NULL AND (status IS NOT ? OR shipped_at IS NULL)")
      .bind(line.status, line.occurredAt, now, id, line.status));
    if (Date.parse(line.occurredAt) >= Date.parse(activatedAt)) {
      statements.push(env.DB.prepare("UPDATE marketplace_shipment_lines SET stock_deducted = 1, updated_at = ? WHERE id = ? AND product_id IS NOT NULL AND stock_deducted = 0 AND cancelled_at IS NULL")
        .bind(now, id));
      statements.push(env.DB.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
        SELECT ?, product_id, 'out', quantity, COALESCE(shipped_at, ?), ?, ?, ? FROM marketplace_shipment_lines WHERE id = ? AND changes() = 1`)
        .bind(await stableId(`marketplace-shipped:${id}`), line.occurredAt, `${marketplace} siparisi ${line.orderNumber} kargoya teslim edildi`, now, now, id));
    }
  } else {
    statements.push(env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, ?), updated_at = ? WHERE id = ? AND shipped_at IS NULL AND (status != 'cancelled' OR cancelled_at IS NULL)")
      .bind(line.occurredAt, now, id));
  }
  await env.DB.batch(statements);
  if (line.status !== "cancelled") return;
  // Some cancellation feeds use a different package id; restore every matching shipped line once.
  const shipped = await env.DB.prepare(`SELECT id, product_id, quantity FROM marketplace_shipment_lines
    WHERE marketplace = ? AND line_id = ? AND order_number = ? AND shipped_at IS NOT NULL AND cancelled_at IS NULL AND stock_deducted = 1`)
    .bind(marketplace, line.lineId, line.orderNumber).all<{ id: string; product_id: string | null; quantity: number }>();
  const restore = [];
  for (const item of shipped.results) {
    if (!item.product_id) continue;
    restore.push(
      env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ? AND cancelled_at IS NULL")
        .bind(line.occurredAt, now, item.id),
      env.DB.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
        SELECT ?, ?, 'in', ?, ?, ?, ?, ? WHERE changes() = 1`)
        .bind(await stableId(`marketplace-cancelled:${item.id}`), item.product_id, item.quantity, line.occurredAt, `${marketplace} cancellation ${line.orderNumber}`, now, now),
    );
  }
  if (restore.length) await env.DB.batch(restore);
}

function trendyolWebhookStatus(value: unknown): ShipmentLine["status"] | null {
  const status = str(value).replace(/[_\s-]/g, "").toLowerCase();
  if (["created", "verified", "awaiting"].includes(status)) return "new";
  if (["picking", "invoiced", "unpacked"].includes(status)) return "processing";
  if (["shipped", "atcollectionpoint", "undelivered"].includes(status)) return "shipped";
  if (status === "delivered") return "delivered";
  if (["cancelled", "unsupplied"].includes(status)) return "cancelled";
  return null;
}

export async function ingestTrendyolWebhook(env: MarketplaceEnv, payload: unknown) {
  const root = asObject(payload);
  const findPackages = (value: unknown, depth = 0): unknown[] => {
    if (Array.isArray(value)) return value;
    if (!value || typeof value !== "object" || depth > 2) return [];
    const object = asObject(value);
    for (const key of ["content", "packages", "shipmentPackages", "orders"]) {
      if (Array.isArray(object[key])) return object[key] as unknown[];
    }
    if (Array.isArray(object.lines) && (object.shipmentPackageId != null || object.id != null || object.packageId != null)) return [object];
    for (const key of ["data", "payload", "body", "shipmentPackage", "order"]) {
      const nested = findPackages(object[key], depth + 1);
      if (nested.length) return nested;
    }
    return [];
  };
  const packages = findPackages(payload);
  if (packages.length === 0) throw new Error("Webhook içinde sipariş paketi bulunamadı.");
  const mappingRows = await env.DB.prepare(`SELECT marketplace_sku, product_id FROM marketplace_product_mappings WHERE marketplace = 'trendyol'
    UNION ALL
    SELECT c.marketplace_sku, m.product_id FROM marketplace_catalog_products c JOIN marketplace_product_mappings m
      ON m.marketplace = c.marketplace AND m.marketplace_sku = c.seller_stock_code COLLATE NOCASE
    WHERE c.marketplace = 'trendyol' AND c.seller_stock_code IS NOT NULL
      AND (SELECT COUNT(*) FROM marketplace_catalog_products c2 WHERE c2.marketplace = c.marketplace AND c2.seller_stock_code = c.seller_stock_code COLLATE NOCASE) = 1`)
    .all<{ marketplace_sku: string; product_id: string }>();
  const productBySku = new Map(mappingRows.results.map((row) => [row.marketplace_sku.toLowerCase(), row.product_id]));
  const state = await env.DB.prepare("SELECT activated_at FROM marketplace_sync_state WHERE marketplace = 'trendyol'")
    .first<{ activated_at: string | null }>();
  const activatedAt = state?.activated_at || new Date(Date.now() - 5 * 60 * 1000).toISOString();
  let processed = 0;
  for (const item of packages) {
    const pack = asObject(item);
    const status = trendyolWebhookStatus(pack.shipmentPackageStatus ?? pack.status);
    if (!status) continue;
    const lines = trendyolLines({ content: [pack] }, status);
    for (const line of lines) {
      await applyLine(env, "trendyol", line, activatedAt, productBySku.get(line.sku.toLowerCase()) ?? null);
      processed++;
    }
  }
  return { received: packages.length, processed };
}

async function runOne(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada") {
  try {
    await env.DB.prepare("INSERT OR IGNORE INTO marketplace_sync_state (marketplace, activated_at) VALUES (?, ?)")
      .bind(marketplace, new Date().toISOString()).run();
    const state = await env.DB.prepare("SELECT activated_at, last_sync_at FROM marketplace_sync_state WHERE marketplace = ?")
      .bind(marketplace).first<{ activated_at: string | null; last_sync_at: string | null }>();
    const activatedAt = state?.activated_at || new Date().toISOString();
    const lines = marketplace === "trendyol" ? await fetchTrendyol(env, state?.last_sync_at ?? null) : await fetchHepsiburada(env);
    const mappingRows = await env.DB.prepare(`SELECT marketplace_sku, product_id FROM marketplace_product_mappings WHERE marketplace = ?
      UNION ALL
      SELECT c.marketplace_sku, m.product_id FROM marketplace_catalog_products c JOIN marketplace_product_mappings m
        ON m.marketplace = c.marketplace AND m.marketplace_sku = c.seller_stock_code COLLATE NOCASE
      WHERE c.marketplace = ? AND c.seller_stock_code IS NOT NULL
        AND (SELECT COUNT(*) FROM marketplace_catalog_products c2 WHERE c2.marketplace = c.marketplace AND c2.seller_stock_code = c.seller_stock_code COLLATE NOCASE) = 1`)
      .bind(marketplace, marketplace).all<{ marketplace_sku: string; product_id: string }>();
    const productBySku = new Map(mappingRows.results.map((row) => [row.marketplace_sku.toLowerCase(), row.product_id]));
    for (const line of lines) await applyLine(env, marketplace, line, activatedAt, productBySku.get(line.sku.toLowerCase()) ?? null);
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_sync_at, last_error) VALUES (?, ?, NULL) ON CONFLICT(marketplace) DO UPDATE SET last_sync_at = excluded.last_sync_at, last_error = NULL")
      .bind(marketplace, new Date().toISOString()).run();
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Bilinmeyen senkronizasyon hatası";
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_error) VALUES (?, ?) ON CONFLICT(marketplace) DO UPDATE SET last_error = excluded.last_error WHERE marketplace_sync_state.last_error IS NOT excluded.last_error")
      .bind(marketplace, message).run();
    console.error(`${marketplace} inventory sync failed`, message);
  }
}

export async function syncMarketplaces(env: MarketplaceEnv, forceTrendyol = false) {
  await runOne(env, "hepsiburada");
  const lastTrendyolSync = await env.DB.prepare("SELECT last_sync_at FROM marketplace_sync_state WHERE marketplace = 'trendyol'")
    .first<{ last_sync_at: string | null }>();
  const elapsed = lastTrendyolSync?.last_sync_at ? Date.now() - Date.parse(lastTrendyolSync.last_sync_at) : Number.POSITIVE_INFINITY;
  if (!forceTrendyol && elapsed < 6 * 60 * 60 * 1000) return;
  await runOne(env, "trendyol");
  const afterTrendyolSync = await env.DB.prepare("SELECT last_sync_at, last_error FROM marketplace_sync_state WHERE marketplace = 'trendyol'")
    .first<{ last_sync_at: string | null; last_error: string | null }>();
  if (env.TRENDYOL_WEBHOOK_ID && afterTrendyolSync?.last_sync_at && afterTrendyolSync.last_sync_at !== lastTrendyolSync?.last_sync_at && !afterTrendyolSync.last_error) {
    try {
      await ensureTrendyolWebhookActive(env);
    } catch (error) {
      console.error("Could not activate Trendyol order webhook", error instanceof Error ? error.message : "unknown error");
    }
  }
  try {
    await syncTrendyolCatalog(env);
    await syncTrendyolReturns(env);
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Trendyol katalog/iade senkronizasyonu başarısız.";
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_error) VALUES ('trendyol', ?) ON CONFLICT(marketplace) DO UPDATE SET last_error = excluded.last_error WHERE marketplace_sync_state.last_error IS NOT excluded.last_error")
      .bind(message).run();
    console.error("Trendyol catalog/returns sync failed", message);
  }
}

async function ensureTrendyolWebhookActive(env: MarketplaceEnv) {
  if (!env.TRENDYOL_WEBHOOK_ID || !env.TRENDYOL_SELLER_ID) return;
  const credentials = env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`);
  const authorization = `Basic ${credentials}`;
  const base = `https://apigw.trendyol.com/integration/webhook/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/webhooks`;
  const headers = { Authorization: authorization, "User-Agent": `${env.TRENDYOL_SELLER_ID} - SelfIntegration`, Accept: "application/json" };
  const listResponse = await fetch(base, { headers });
  if (!listResponse.ok) throw new Error(`Webhook list returned ${listResponse.status}`);
  const response = asObject(await listResponse.json());
  const webhooks = Array.isArray(response.content) ? response.content.map(asObject) : Array.isArray(response) ? response.map(asObject) : [];
  const current = webhooks.find((webhook) => str(webhook.id) === env.TRENDYOL_WEBHOOK_ID);
  if (!current) throw new Error("Configured Trendyol webhook was not found.");
  if (str(current.status).toUpperCase() === "ACTIVE") return;
  const activated = await fetch(`${base}/${encodeURIComponent(env.TRENDYOL_WEBHOOK_ID)}/activate`, { method: "PUT", headers });
  if (!activated.ok) throw new Error(`Webhook activation returned ${activated.status}`);
}

export async function getMarketplaceMappings(db: D1Database, marketplace: string) {
  const [mappings, products, sync, catalog, catalogSummary, returns] = await Promise.all([
    db.prepare("SELECT m.id, m.marketplace, m.marketplace_sku, m.product_id, p.sku AS product_sku, p.name AS product_name, p.image_url AS product_image_url, m.updated_at FROM marketplace_product_mappings m JOIN products p ON p.id = m.product_id WHERE m.marketplace = ? ORDER BY m.marketplace_sku").bind(marketplace).all(),
    db.prepare("SELECT id, sku, name, image_url AS imageUrl FROM products WHERE is_active = 1 ORDER BY name COLLATE NOCASE").all(),
    db.prepare("SELECT marketplace, last_sync_at, last_error FROM marketplace_sync_state ORDER BY marketplace").all(),
    db.prepare("SELECT c.*, m.product_id, p.sku AS product_sku, p.name AS product_name, p.image_url AS product_image_url FROM marketplace_catalog_products c LEFT JOIN marketplace_product_mappings m ON m.marketplace = c.marketplace AND m.marketplace_sku = c.marketplace_sku COLLATE NOCASE LEFT JOIN products p ON p.id = m.product_id WHERE c.marketplace = ? ORDER BY c.is_active DESC, c.title COLLATE NOCASE, c.marketplace_sku").bind(marketplace).all(),
    db.prepare("SELECT COUNT(DISTINCT CASE WHEN is_archived = 0 THEN content_id END) AS total, COUNT(DISTINCT CASE WHEN is_active = 1 THEN content_id END) AS active FROM marketplace_catalog_products WHERE marketplace = ?").bind(marketplace).first<{ total: number; active: number }>(),
    db.prepare("SELECT r.*, m.product_id, p.sku AS product_sku, p.name AS erp_product_name, p.image_url AS product_image_url FROM marketplace_returns r LEFT JOIN marketplace_product_mappings m ON m.marketplace = r.marketplace AND m.marketplace_sku = r.marketplace_sku COLLATE NOCASE LEFT JOIN products p ON p.id = m.product_id WHERE r.marketplace = ? ORDER BY COALESCE(r.claim_date, r.order_date) DESC LIMIT 1000").bind(marketplace).all(),
  ]);
  const [unmatched, orders] = await Promise.all([
    db.prepare(`SELECT marketplace, marketplace_sku FROM (
      SELECT s.marketplace, s.marketplace_sku FROM marketplace_shipment_lines s
      LEFT JOIN marketplace_product_mappings m ON m.marketplace = s.marketplace
        AND (m.marketplace_sku = s.marketplace_sku COLLATE NOCASE OR m.marketplace_sku = s.barcode COLLATE NOCASE)
      WHERE m.id IS NULL AND s.marketplace = ?
      UNION
      SELECT c.marketplace, c.marketplace_sku FROM marketplace_catalog_products c
      LEFT JOIN marketplace_product_mappings m ON m.marketplace = c.marketplace
        AND (m.marketplace_sku = c.marketplace_sku COLLATE NOCASE OR
          (m.marketplace_sku = c.seller_stock_code COLLATE NOCASE AND
           (SELECT COUNT(*) FROM marketplace_catalog_products c2 WHERE c2.marketplace = c.marketplace AND c2.seller_stock_code = c.seller_stock_code COLLATE NOCASE) = 1))
      WHERE m.id IS NULL AND c.is_active = 1 AND c.marketplace = ?
    ) ORDER BY marketplace_sku`).bind(marketplace, marketplace).all(),
    db.prepare("SELECT s.id, s.marketplace, s.package_id, s.order_number, s.marketplace_sku, s.quantity, s.status, s.shipped_at, s.cancelled_at, s.stock_deducted, s.updated_at, s.order_date, s.customer_name, s.cargo_company, s.tracking_number, s.tracking_url, s.barcode, s.marketplace_product_name, s.unit_price_cents, s.discount_cents, s.package_total_cents, s.delivery_address, s.shipment_number, s.trendyol_cargo_tracking_number, s.trendyol_cargo_payer, p.sku AS product_sku, p.name AS product_name, p.image_url AS product_image_url FROM marketplace_shipment_lines s LEFT JOIN products p ON p.id = s.product_id WHERE s.marketplace = ? ORDER BY COALESCE(s.shipped_at, s.order_date, s.updated_at) DESC LIMIT 1000").bind(marketplace).all(),
  ]);
  return { marketplace, mappings: mappings.results, products: products.results, unmatched: unmatched.results, orders: orders.results, catalog: catalog.results, catalogSummary: catalogSummary ?? { total: 0, active: 0 }, returns: returns.results, sync: sync.results };
}

export async function saveMarketplaceMapping(db: D1Database, marketplace: string, marketplaceSku: string, productId: string) {
  if (!(marketplace === "trendyol" || marketplace === "hepsiburada") || !marketplaceSku.trim() || marketplaceSku.length > 120 || !productId) return false;
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const result = await db.prepare(`INSERT INTO marketplace_product_mappings (id, marketplace, marketplace_sku, product_id, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(marketplace, marketplace_sku) DO UPDATE SET product_id = excluded.product_id, updated_at = excluded.updated_at`)
    .bind(id, marketplace, marketplaceSku.trim(), productId, now, now).run();
  await db.prepare("UPDATE marketplace_shipment_lines SET product_id = ?, updated_at = ? WHERE marketplace = ? AND (marketplace_sku = ? COLLATE NOCASE OR barcode = ? COLLATE NOCASE)")
    .bind(productId, now, marketplace, marketplaceSku.trim(), marketplaceSku.trim()).run();
  const activation = await db.prepare("SELECT activated_at FROM marketplace_sync_state WHERE marketplace = ?")
    .bind(marketplace).first<{ activated_at: string | null }>();
  if (activation?.activated_at) {
    const shippedLines = await db.prepare(`SELECT id, order_number, quantity, shipped_at FROM marketplace_shipment_lines
      WHERE marketplace = ? AND (marketplace_sku = ? COLLATE NOCASE OR barcode = ? COLLATE NOCASE) AND status IN ('shipped', 'delivered')
        AND shipped_at >= ? AND cancelled_at IS NULL AND stock_deducted = 0`)
      .bind(marketplace, marketplaceSku.trim(), marketplaceSku.trim(), activation.activated_at)
      .all<{ id: string; order_number: string; quantity: number; shipped_at: string }>();
    for (const line of shippedLines.results) {
      await db.batch([
        db.prepare("UPDATE marketplace_shipment_lines SET stock_deducted = 1, updated_at = ? WHERE id = ? AND stock_deducted = 0 AND cancelled_at IS NULL")
          .bind(now, line.id),
        db.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
          SELECT ?, ?, 'out', ?, ?, ?, ?, ? WHERE changes() = 1`)
          .bind(await stableId(`marketplace-shipped:${line.id}`), productId, line.quantity, line.shipped_at, `${marketplace} sipariÅŸi ${line.order_number} kargoya teslim edildi`, now, now),
      ]);
    }
  }
  return result.meta.changes > 0;
}
