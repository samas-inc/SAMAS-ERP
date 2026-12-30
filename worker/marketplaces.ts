import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";

import { announce, type StreamEnv } from "./order-room";

export interface MarketplaceEnv extends StreamEnv {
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
  status: "awaiting" | "new" | "processing" | "shipped" | "delivered" | "cancelled";
  occurredAt: string;
  orderDate: string | null;
  customerName: string | null;
  cargoCompany: string | null;
  trackingNumber: string | null;
  trackingUrl: string | null;
  barcode: string | null;
  productName: string | null;
  imageUrl: string | null;
  hbSku?: string | null;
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
const pick = (object: Record<string, unknown>, ...keys: string[]) => {
  for (const key of keys) if (object[key] != null && object[key] !== "") return object[key];
  return undefined;
};
function addressText(value: unknown): string | null {
  if (typeof value === "string") return nonEmpty(value);
  const address = asObject(value);
  const parts = [
    pick(address, "AddressDetail", "addressDetail", "Address", "address"),
    pick(address, "District", "district"),
    pick(address, "Town", "town"),
    pick(address, "City", "city"),
    pick(address, "Country", "country", "CountryCode", "countryCode"),
  ].map(nonEmpty).filter((part): part is string => Boolean(part));
  return parts.length ? [...new Set(parts)].join(", ") : null;
}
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

async function marketplaceFetchPage(url: string, authorization: string, userAgent: string) {
  const response = await fetch(url, { headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json" } });
  if (!response.ok) throw new Error(`Pazaryeri API ${response.status}: ${response.statusText}`);
  return { data: await response.json() as unknown, headers: response.headers };
}

function trendyolLines(data: unknown, status: ShipmentLine["status"]): ShipmentLine[] {
  const root = asObject(data);
  const packages = Array.isArray(root.content) ? root.content : Array.isArray(root) ? root : [];
  const result: ShipmentLine[] = [];
  for (const item of packages) {
    const pack = asObject(item);
    const packageId = str(pack.shipmentPackageId ?? pack.id ?? pack.packageId);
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
      imageUrl: nonEmpty(pick(line, "imageUrl", "ImageUrl", "image", "Image")),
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

async function fetchTrendyol(env: MarketplaceEnv, previousSync: string | null, newestOnly = false): Promise<ShipmentLine[]> {
  if (!env.TRENDYOL_SELLER_ID || (!env.TRENDYOL_TOKEN && (!env.TRENDYOL_API_KEY || !env.TRENDYOL_API_SECRET))) throw new Error("Trendyol API bilgileri yapılandırılmamış.");
  // Trendyol token is already the Base64 Basic Auth credential. Prefer it when
  // configured; otherwise build the credential from the API key/secret pair.
  const credentials = env.TRENDYOL_TOKEN || btoa(`${env.TRENDYOL_API_KEY}:${env.TRENDYOL_API_SECRET}`);
  const authorization = `Basic ${credentials}`;
  const output: ShipmentLine[] = [];
  const statuses = [
    { api: "Awaiting", local: "awaiting" },
    { api: "Verified", local: "awaiting" },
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
    if (newestOnly && api !== "Created") continue;
    for (const range of ranges) {
      for (let page = 0; page < 50; page++) {
        const url = new URL(`https://apigw.trendyol.com/integration/order/sellers/${encodeURIComponent(env.TRENDYOL_SELLER_ID)}/v2/orders`);
        url.searchParams.set("status", api);
        url.searchParams.set("startDate", String(range.start)); url.searchParams.set("endDate", String(range.end));
        url.searchParams.set("page", String(page)); url.searchParams.set("size", "200");
        url.searchParams.set("orderByField", "PackageLastModifiedDate"); url.searchParams.set("orderByDirection", "DESC");
        const pageData = asObject(await marketplaceFetch(url.toString(), authorization, `${env.TRENDYOL_SELLER_ID} - SelfIntegration`));
        output.push(...trendyolLines(pageData, local));
        if (newestOnly) return output;
        const totalPages = Number(pageData.totalPages ?? 1);
        if (page + 1 >= totalPages || !Array.isArray(pageData.content) || pageData.content.length === 0) break;
      }
    }
  }
  return output;
}

export async function getHepsiburadaLabel(env: MarketplaceEnv, packageId: string) {
  const { HEPSIBURADA_MERCHANT_ID: merchant, HEPSIBURADA_USERNAME: agent, HEPSIBURADA_PASSWORD: password } = env;
  if (!merchant || !agent || !password) throw new Error("Hepsiburada API bilgileri yapılandırılmamış.");
  const lines = await env.DB.prepare("SELECT status FROM marketplace_shipment_lines WHERE marketplace = 'hepsiburada' AND package_id = ?")
    .bind(packageId).all<{ status: string }>();
  if (!lines.results.length || lines.results.some(line => line.status !== "processing")) {
    throw new Error("Hepsiburada etiketi için paket gönderime hazır olmalı.");
  }
  const url = `https://oms-external.hepsiburada.com/packages/merchantid/${encodeURIComponent(merchant)}/packagenumber/${encodeURIComponent(packageId)}/labels?format=png`;
  const response = await fetch(url, {
    headers: { Authorization: `Basic ${btoa(`${merchant}:${password}`)}`, "User-Agent": agent, Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`Hepsiburada etiketi alınamadı (${response.status}). Paket durumunu kontrol edin.`);
  const result = await response.json() as { format?: string; data?: unknown[] };
  const labels = result.data;
  if (result.format?.toLowerCase() !== "png" || !Array.isArray(labels) || !labels.length ||
      !labels.every((label): label is string => typeof label === "string" && label.startsWith("iVBORw0KGgo"))) {
    throw new Error("Hepsiburada geçerli bir PNG etiketi döndürmedi.");
  }
  return { labels, format: "PNG" as const };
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
  if (orderLines.results.some(line => !["new", "open", "processing"].includes(line.status))) {
    throw new Error("Trendyol etiketi yalnızca yeni veya işleme alınmış paketler için alınabilir.");
  }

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
  const readLabel = async () => {
    const response = await fetch(url, { headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json" } });
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 500);
      if (response.status === 404 || (response.status === 400 && detail.includes("BARCODE_NOT_FOUND_PACKAGE_CREATED"))) return null;
      throw new Error(`Trendyol etiketi alınamadı (${response.status}): ${detail || response.statusText}`);
    }
    if (response.status === 204) return null;
    const result = await response.json() as { data?: Array<{ label?: unknown }> };
    if (!Array.isArray(result.data) || !result.data.length) return null;
    const labels = result.data.map(item => item?.label);
    if (!labels.every((value): value is string => typeof value === "string" && value.includes("^XA") && value.includes("^XZ"))) {
      throw new Error("Trendyol eksik veya geçersiz ZPL etiketi döndürdü.");
    }
    return { labels, format: "ZPL" as const };
  };
  if (orderLines.results.every(line => line.status === "processing")) {
    const existing = await readLabel();
    if (existing) return existing;
  }
  const created = await fetch(url, {
    method: "POST",
    headers: { Authorization: authorization, "User-Agent": userAgent, Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ format: "ZPL", boxQuantity: 1 }),
  });
  if (!created.ok) {
    const detail = (await created.text()).slice(0, 500);
    throw new Error(`Trendyol etiket isteği ${created.status}: ${detail || created.statusText}`);
  }
  for (const delay of [0, 1_000, 2_000, 3_000, 5_000, 8_000]) {
    if (delay) await new Promise(resolve => setTimeout(resolve, delay));
    const label = await readLabel();
    if (label) return label;
  }
  throw new Error("Trendyol barkodu henüz kaydetmedi. Paket işleme alındı. Kısa süre sonra yeniden deneyin.");
}

function hepsiLines(data: unknown, status: ShipmentLine["status"]): ShipmentLine[] {
  const root = asObject(data);
  const packages = Array.isArray(root.items) ? root.items : Array.isArray(data) ? data : Array.isArray(root.data) ? root.data : Array.isArray(root.Items) ? root.Items : [];
  const result: ShipmentLine[] = [];
  for (const rawPackage of packages) {
    const pack = asObject(rawPackage);
    const customer = asObject(pick(pack, "customer", "Customer"));
    const packageId = str(pick(pack, "packageNumber", "PackageNumber", "id", "Id", "orderId", "OrderId"));
    const packageOrderNumber = str(pick(pack, "orderNumber", "OrderNumber"));
    const lineItems = pick(pack, "items", "Items", "lineItems", "LineItems");
    const lines = Array.isArray(lineItems) ? lineItems : [rawPackage];
    for (const rawLine of lines) {
      const line = asObject(rawLine);
      const lineCustomer = asObject(pick(line, "customer", "Customer"));
      const orderNumber = nonEmpty(pick(line, "orderNumber", "OrderNumber")) ?? packageOrderNumber;
      const quantity = Number(pick(line, "quantity", "Quantity"));
      const sku = str(pick(line, "merchantSku", "MerchantSku", "merchantSKU", "sku", "Sku"));
      const lineId = str(pick(line, "id", "Id", "lineItemId", "LineItemId", "orderLineId", "OrderLineId"));
      const resolvedPackageId = packageId || str(pick(line, "packageNumber", "PackageNumber", "orderId", "OrderId")) || orderNumber;
      const rawDate = status === "cancelled"
        ? pick(line, "cancelDate", "CancelDate") ?? pick(pack, "cancelDate", "CancelDate")
        : status === "delivered"
          ? pick(pack, "deliveredDate", "DeliveredDate", "deliveryDate", "DeliveryDate")
          : status === "shipped"
            ? pick(pack, "shippedDate", "ShippedDate")
            : pick(line, "orderDate", "OrderDate") ?? pick(pack, "orderDate", "OrderDate");
      // OMS returns Turkish wall time without an offset for shipment dates.
      const timestamp = str(rawDate);
      if (status === "shipped" && !timestamp) continue;
      const occurredAt = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?$/.test(timestamp)
        ? timestamp + "+03:00" : timestamp || new Date().toISOString();
      const linePrice = asObject(pick(line, "unitPrice", "UnitPrice", "price", "Price"));
      const totalPrice = asObject(pick(line, "totalPrice", "TotalPrice"));
      const address = pick(pack, "shippingAddress", "ShippingAddress", "shippingAddressDetail", "ShippingAddressDetail", "deliveryAddress", "DeliveryAddress", "address", "Address")
        ?? pick(line, "shippingAddress", "ShippingAddress", "deliveryAddress", "DeliveryAddress");
      const imageFormat = nonEmpty(pick(line, "productImageUrlFormat", "ProductImageUrlFormat", "productImageUrl", "ProductImageUrl"));
      const packageTotal = pick(pack, "totalPrice", "TotalPrice");
      const packageTotalObject = asObject(packageTotal);
      const customerAddress = asObject(pick(line, "customerDelivery", "CustomerDelivery"));
      if (resolvedPackageId && lineId && sku && quantity > 0) result.push({
        packageId: resolvedPackageId, lineId, orderNumber, sku, quantity, status, occurredAt,
        orderDate: isoDate(pick(line, "orderDate", "OrderDate") ?? pick(pack, "orderDate", "OrderDate")),
        customerName: nonEmpty(pick(line, "customerName", "CustomerName", "recipientName", "RecipientName") ?? pick(lineCustomer, "name", "Name") ?? pick(customerAddress, "recipientName", "RecipientName", "name", "Name") ?? pick(pack, "customerName", "CustomerName", "recipientName", "RecipientName") ?? pick(customer, "name", "Name")),
        cargoCompany: nonEmpty(pick(pack, "cargoCompany", "CargoCompany", "cargoProviderName", "CargoProviderName")),
        trackingNumber: nonEmpty(pick(pack, "trackingInfoCode", "TrackingInfoCode", "trackingNumber", "TrackingNumber", "trackingCode", "TrackingCode", "barcode", "Barcode")),
        trackingUrl: nonEmpty(pick(pack, "trackingInfoUrl", "TrackingInfoUrl", "trackingUrl", "TrackingUrl")),
        barcode: nonEmpty(pick(line, "barcode", "Barcode")),
        productName: nonEmpty(pick(line, "name", "Name", "productName", "ProductName")),
        hbSku: nonEmpty(pick(line, "hbSku", "HbSku", "sku", "Sku")),
        imageUrl: imageFormat?.replaceAll("{size}", "222-222") ?? null,
        unitPriceCents: cents(pick(linePrice, "amount", "Amount") ?? pick(line, "priceAmount", "PriceAmount") ?? Number(pick(totalPrice, "amount", "Amount")) / Math.max(1, quantity)),
        discountCents: cents(pick(line, "discountAmount", "DiscountAmount", "discount", "Discount")
          ?? Number(pick(line, "totalHBDiscount", "TotalHBDiscount") ?? 0) + Number(pick(line, "totalMerchantDiscount", "TotalMerchantDiscount") ?? 0)),
        packageTotalCents: cents(pick(packageTotalObject, "amount", "Amount") ?? (typeof packageTotal === "number" ? packageTotal : undefined) ?? pick(totalPrice, "amount", "Amount")),
        deliveryAddress: addressText(address),
        shipmentNumber: nonEmpty(pick(pack, "shipmentNumber", "ShipmentNumber")),
        trendyolCargoTrackingNumber: null,
        trendyolCargoPayer: null,
      });
    }
  }
  return result;
}

async function hepsiPackageLines(env: MarketplaceEnv, authorization: string, merchantId: string, data: unknown, status: ShipmentLine["status"]): Promise<ShipmentLine[]> {
  const root = asObject(data);
  const packages = Array.isArray(root.items) ? root.items : Array.isArray(data) ? data : Array.isArray(root.data) ? root.data : [];
  const result: ShipmentLine[] = [];
  for (const rawPackage of packages) {
    const pack = asObject(rawPackage);
    const packageNumber = str(pick(pack, "packageNumber", "PackageNumber"));
    const rawOrderNumbers = pick(pack, "orderNumbers", "OrderNumbers");
    const orderNumbers = Array.isArray(rawOrderNumbers)
      ? rawOrderNumbers.map(str).filter(Boolean)
      : [str(pick(pack, "orderNumber", "OrderNumber") ?? rawOrderNumbers)].filter(Boolean);
    for (const orderNumber of orderNumbers) {
      const detailUrl = `https://oms-external.hepsiburada.com/orders/merchantid/${merchantId}/ordernumber/${encodeURIComponent(orderNumber)}`;
      const detail = asObject(await marketplaceFetch(detailUrl, authorization, env.HEPSIBURADA_USERNAME || "SAMAS-ERP"));
      const orderItems = Array.isArray(detail.items) ? detail.items.map(asObject) : [];
      const hasItemPackageNumbers = orderItems.some((item) => pick(item, "packageNumber", "PackageNumber") != null);
      const matchingItems = packageNumber && hasItemPackageNumbers
        ? orderItems.filter((item) => str(pick(item, "packageNumber", "PackageNumber")) === packageNumber)
        : orderItems;
      if (matchingItems.length === 0) continue;
      result.push(...hepsiLines({ items: [{
        ...pack,
        orderNumber,
        orderDate: pick(pack, "orderDate", "OrderDate") ?? detail.orderDate ?? detail.createdDate,
        customer: detail.customer,
        deliveryAddress: detail.deliveryAddress,
        items: matchingItems,
      }] }, status));
    }
  }
  return result;
}

async function fetchHepsiburada(env: MarketplaceEnv, openOnly = false) {
  if (!env.HEPSIBURADA_MERCHANT_ID || !env.HEPSIBURADA_USERNAME || !env.HEPSIBURADA_PASSWORD) throw new Error("Hepsiburada API bilgileri yapılandırılmamış.");
  const merchantId = encodeURIComponent(env.HEPSIBURADA_MERCHANT_ID);
  // Hepsiburada authenticates OMS requests with Merchant ID + service key;
  // the integrator username is sent in User-Agent.
  const authorization = `Basic ${btoa(`${env.HEPSIBURADA_MERCHANT_ID}:${env.HEPSIBURADA_PASSWORD}`)}`;
  const output: ShipmentLine[] = [];
  const delivered = new Set<string>();
  const undelivered = new Set<string>();
  const known = openOnly ? { results: [] } : await env.DB.prepare(`SELECT package_id FROM marketplace_shipment_lines
    WHERE marketplace = 'hepsiburada' GROUP BY package_id
    HAVING MIN(status IN ('shipped', 'delivered') AND shipped_at IS NOT NULL AND order_date IS NOT NULL) = 1`)
    .all<{ package_id: string }>();
  const shippedPackages = new Set(known.results.map(row => row.package_id));
  const feeds = [
    { path: "orders/merchantid", suffix: "", status: "new" },
    { path: "packages/merchantid", suffix: "", status: "processing" },
    { path: "packages/merchantid", suffix: "/shipped", status: "shipped" },
    { path: "packages/merchantid", suffix: "/delivered", status: "delivered" },
    { path: "packages/merchantid", suffix: "/undelivered", status: "shipped" },
    { path: "orders/merchantid", suffix: "/cancelled", status: "cancelled" },
  ] as const;
  for (const { path, suffix, status } of feeds) {
    if (openOnly && suffix) continue;
    const limit = path === "packages/merchantid" && suffix === "" ? 10 : 50;
    for (let offset = 0; offset < 2500; offset += limit) {
      // The open-package feed defaults to the last 24 hours. Keep a rolling
      // 30-day window so older packages still awaiting shipment are included.
      const timespan = path === "packages/merchantid" && suffix === "" ? "&timespan=720" : "";
      const url = `https://oms-external.hepsiburada.com/${path}/${merchantId}${suffix}?limit=${limit}&offset=${offset}${timespan}`;
      const page = await marketplaceFetchPage(url, authorization, env.HEPSIBURADA_USERNAME);
      const data = page.data;
      const root = asObject(data);
      const items = Array.isArray(data) ? data : [root.items, root.Items, root.data].find(Array.isArray) ?? [];
      // Terminal feeds contain package headers only. Pagination follows headers, not parsed lines.
      if (suffix === "/delivered" || suffix === "/undelivered") {
        const packages = suffix === "/delivered" ? delivered : undelivered;
        for (const item of items) {
          const number = nonEmpty(pick(asObject(item), "PackageNumber", "packageNumber"));
          if (number) packages.add(number);
        }
      }
      const lines = suffix === "/shipped"
        ? await hepsiPackageLines(env, authorization, merchantId, items.filter(item =>
            !shippedPackages.has(str(pick(asObject(item), "PackageNumber", "packageNumber")))), status)
        : hepsiLines(data, status);
      output.push(...lines);
      const total = Number(root.totalCount ?? root.totalcount ?? root.total
        ?? page.headers.get("totalcount") ?? page.headers.get("total-count") ?? 0);
      if (!items.length || (total > 0 && offset + items.length >= total)) break;
    }
  }
  return { lines: output, delivered, undelivered };
}

async function updateHepsiPackageStatuses(db: D1Database, packages: Awaited<ReturnType<typeof fetchHepsiburada>>) {
  const updates: D1PreparedStatement[] = [];
  for (const status of ["undelivered", "delivered"] as const) {
    const ids = [...packages[status]];
    if (!ids.length) continue;
    updates.push(db.prepare(`UPDATE marketplace_shipment_lines SET status = ?, updated_at = ?
      WHERE marketplace = 'hepsiburada' AND package_id IN (SELECT value FROM json_each(?))
        AND cancelled_at IS NULL AND status IN ('shipped', 'undelivered') AND status != ?`)
      .bind(status, new Date().toISOString(), JSON.stringify(ids), status));
  }
  return updates.length > 0 && (await db.batch(updates)).some(result => result.meta.changes > 0);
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

async function syncHepsiburadaCatalog(env: MarketplaceEnv, lines: ShipmentLine[]) {
  const orderImages = new Map<string, string>();
  for (const line of lines) {
    if (line.hbSku && line.imageUrl?.startsWith("https://productimages.hepsiburada.net/")) {
      orderImages.set(line.hbSku.toUpperCase(), line.imageUrl);
    }
  }
  if (!env.HEPSIBURADA_MERCHANT_ID || !env.HEPSIBURADA_USERNAME || !env.HEPSIBURADA_PASSWORD) {
    throw new Error("Hepsiburada API bilgileri yapÄ±landÄ±rÄ±lmamÄ±ÅŸ.");
  }
  const merchantId = encodeURIComponent(env.HEPSIBURADA_MERCHANT_ID);
  const authorization = `Basic ${btoa(`${env.HEPSIBURADA_MERCHANT_ID}:${env.HEPSIBURADA_PASSWORD}`)}`;
  const userAgent = env.HEPSIBURADA_USERNAME;
  const products: Record<string, unknown>[] = [];
  for (let page = 0; page < 100; page++) {
    const data = asObject(await marketplaceFetch(
      `https://mpop.hepsiburada.com/product/api/products/all-products-of-merchant/${merchantId}?page=${page}&size=100`,
      authorization,
      userAgent,
    ));
    const items = Array.isArray(data.data) ? data.data.map(asObject) : [];
    products.push(...items);
    const totalPages = Number(data.totalPages ?? page + (items.length ? 2 : 1));
    if (items.length === 0 || page + 1 >= totalPages) break;
  }
  if (products.length === 0) throw new Error("Hepsiburada ürün kataloğu boş geldi; mevcut katalog korundu.");
  const productByHbSku = new Map<string, Record<string, unknown>>();
  for (const product of products) {
    const hbSku = nonEmpty(pick(product, "hbSku", "HbSku"));
    if (hbSku && !productByHbSku.has(hbSku.toLowerCase())) productByHbSku.set(hbSku.toLowerCase(), product);
  }

  const listings: Record<string, unknown>[] = [];
  for (let offset = 0; offset < 10000; offset += 100) {
    const result = asObject(await marketplaceFetch(
      `https://listing-external.hepsiburada.com/listings/merchantid/${merchantId}?offset=${offset}&limit=100`,
      authorization,
      userAgent,
    ));
    const pageListings = Array.isArray(result.listings) ? result.listings.map(asObject) : [];
    listings.push(...pageListings);
    const total = Number(result.totalCount ?? 0);
    if (pageListings.length === 0 || (total > 0 && offset + pageListings.length >= total) || pageListings.length < 100) break;
  }
  if (listings.length === 0) throw new Error("Hepsiburada listelemeleri boş geldi; mevcut katalog korundu.");

  const missingBarcodes = products.filter(product => !orderImages.has(str(product.hbSku).toUpperCase()))
    .map(product => nonEmpty(product.barcode)).filter(Boolean);
  const byBarcode = await env.DB.prepare(`SELECT barcode, MIN(image_url) AS image FROM marketplace_catalog_products
    WHERE marketplace = 'trendyol' AND barcode IN (SELECT value FROM json_each(?))
    GROUP BY barcode HAVING COUNT(*) = 1`).bind(JSON.stringify(missingBarcodes)).all<{ barcode: string; image: string | null }>();
  const alternateImages = new Map(byBarcode.results.map(row => [row.barcode, row.image]));
  const now = new Date().toISOString();
  const resolvedImage = `CASE WHEN marketplace_catalog_products.content_id = excluded.content_id
          AND marketplace_catalog_products.product_main_id IS excluded.product_main_id
          AND marketplace_catalog_products.image_url LIKE 'https://productimages.hepsiburada.net/%'
          AND COALESCE(excluded.image_url, '') NOT LIKE 'https://productimages.hepsiburada.net/%'
          THEN marketplace_catalog_products.image_url ELSE excluded.image_url END`;
  const rows = listings.flatMap((listing) => {
    const merchantSku = nonEmpty(pick(listing, "merchantSku", "MerchantSku"));
    const hbSku = nonEmpty(pick(listing, "hepsiburadaSku", "HepsiburadaSku"));
    const sku = merchantSku || hbSku;
    if (!sku) return [];
    const product = hbSku ? productByHbSku.get(hbSku.toLowerCase()) : undefined;
    const images = pick(product ?? {}, "images", "Images");
    // Uploaded filenames and shared storage paths can be reused by unrelated variants.
    const catalogImages = (Array.isArray(images) ? images : [images]).map((entry) =>
      typeof entry === "string" ? entry : nonEmpty(pick(asObject(entry), "url", "Url", "imageUrl", "ImageUrl")));
    // Some original upload links now serve unrelated files, or expired galleries.
    const cover = catalogImages[0];
    const usableCover = cover && /^https:\/\//i.test(cover)
      && !cover.startsWith("https://storage.googleapis.com/infoowl-")
      && cover !== "https://adornist.sentos.com.tr/urunres/11-jpeg.jpeg"
      && cover !== "https://adornist.sentos.com.tr/urunres/chatgpt-image-aug-20-2026-02-25-37-pm-png.png";
    const image = orderImages.get(hbSku?.toUpperCase() ?? "")
      ?? catalogImages.find(url => url?.startsWith("https://productimages.hepsiburada.net/"))
      ?? (usableCover ? cover : null)
      ?? alternateImages.get(str(product?.barcode))
      ?? null;
    const title = nonEmpty(pick(product ?? {}, "productName", "ProductName"))
      || nonEmpty(pick(listing, "productName", "ProductName"))
      || merchantSku
      || hbSku
      || "Hepsiburada ürünü";
    const rawPrice = pick(listing, "price", "Price");
    const price = typeof rawPrice === "object" ? pick(asObject(rawPrice), "amount", "Amount", "value", "Value") : rawPrice;
    const stock = Number(pick(listing, "availableStock", "AvailableStock"));
    const isSalable = pick(listing, "isSalable", "IsSalable") === true;
    const contentId = str(pick(listing, "listingId", "ListingId")) || sku;
    return [env.DB.prepare(`INSERT INTO marketplace_catalog_products
      (id, marketplace, content_id, product_main_id, marketplace_sku, barcode, title, image_url, is_active, is_archived, quantity, sale_price_cents, updated_at, seller_stock_code)
      VALUES (?, 'hepsiburada', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      ON CONFLICT(marketplace, marketplace_sku) DO UPDATE SET content_id = excluded.content_id,
        product_main_id = excluded.product_main_id, barcode = excluded.barcode, title = excluded.title,
        image_url = ${resolvedImage},
        is_active = excluded.is_active, is_archived = 0,
        quantity = excluded.quantity, sale_price_cents = excluded.sale_price_cents, updated_at = excluded.updated_at,
        seller_stock_code = excluded.seller_stock_code
      WHERE marketplace_catalog_products.content_id IS NOT excluded.content_id
        OR marketplace_catalog_products.product_main_id IS NOT excluded.product_main_id
        OR marketplace_catalog_products.barcode IS NOT excluded.barcode
        OR marketplace_catalog_products.title IS NOT excluded.title
        OR marketplace_catalog_products.image_url IS NOT (${resolvedImage})
        OR marketplace_catalog_products.is_active IS NOT excluded.is_active
        OR marketplace_catalog_products.is_archived != 0
        OR marketplace_catalog_products.quantity IS NOT excluded.quantity
        OR marketplace_catalog_products.sale_price_cents IS NOT excluded.sale_price_cents
        OR marketplace_catalog_products.seller_stock_code IS NOT excluded.seller_stock_code`)
      .bind(contentId, contentId,
        nonEmpty(pick(listing, "productId", "ProductId")), sku,
        nonEmpty(pick(product ?? {}, "barcode", "Barcode")), title, image, isSalable ? 1 : 0,
        Number.isFinite(stock) ? stock : null, cents(price), now, merchantSku)];
  });
  if (rows.length === 0) throw new Error("Hepsiburada listelerinde ürün kodu bulunamadı; mevcut katalog korundu.");
  for (let offset = 0; offset < rows.length; offset += 50) await env.DB.batch(rows.slice(offset, offset + 50));

  const presentSkus = new Set(rows.length ? listings.map((listing) => nonEmpty(pick(listing, "merchantSku", "MerchantSku", "hepsiburadaSku", "HepsiburadaSku"))?.toLowerCase()).filter((sku): sku is string => Boolean(sku)) : []);
  const oldRows = await env.DB.prepare("SELECT marketplace_sku FROM marketplace_catalog_products WHERE marketplace = 'hepsiburada'").all<{ marketplace_sku: string }>();
  const removed = oldRows.results.filter((row) => !presentSkus.has(row.marketplace_sku.toLowerCase()));
  for (let offset = 0; offset < removed.length; offset += 50) {
    await env.DB.batch(removed.slice(offset, offset + 50).map((row) => env.DB.prepare("DELETE FROM marketplace_catalog_products WHERE marketplace = 'hepsiburada' AND marketplace_sku = ?").bind(row.marketplace_sku)));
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

async function lineStatements(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada", line: ShipmentLine, activatedAt: string, productId: string | null, id: string, now: string) {
  const statements = [
    env.DB.prepare(`INSERT OR IGNORE INTO marketplace_shipment_lines
      (id, marketplace, package_id, line_id, order_number, marketplace_sku, quantity, product_id, status, updated_at,
       order_date, customer_name, cargo_company, tracking_number, tracking_url, barcode, marketplace_product_name, unit_price_cents,
       discount_cents, package_total_cents, delivery_address, shipment_number, trendyol_cargo_tracking_number, trendyol_cargo_payer)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(id, marketplace, line.packageId, line.lineId, line.orderNumber, line.sku, line.quantity, productId, now,
        line.orderDate, line.customerName, line.cargoCompany, line.trackingNumber, line.trackingUrl, line.barcode, line.productName, line.unitPriceCents,
        line.discountCents, line.packageTotalCents, line.deliveryAddress, line.shipmentNumber, line.trendyolCargoTrackingNumber, line.trendyolCargoPayer),
    env.DB.prepare(`UPDATE marketplace_shipment_lines SET package_id = ?, product_id = COALESCE(product_id, ?), marketplace_sku = ?, updated_at = ?,
      order_number = COALESCE(NULLIF(order_number, ''), ?),
      order_date = COALESCE(?, order_date), customer_name = COALESCE(?, customer_name), cargo_company = COALESCE(?, cargo_company),
      tracking_number = COALESCE(?, tracking_number), tracking_url = COALESCE(?, tracking_url), barcode = COALESCE(?, barcode),
      marketplace_product_name = COALESCE(?, marketplace_product_name), unit_price_cents = COALESCE(?, unit_price_cents),
      discount_cents = COALESCE(?, discount_cents), package_total_cents = COALESCE(?, package_total_cents),
      delivery_address = COALESCE(?, delivery_address), shipment_number = COALESCE(?, shipment_number),
      trendyol_cargo_tracking_number = COALESCE(?, trendyol_cargo_tracking_number), trendyol_cargo_payer = COALESCE(?, trendyol_cargo_payer)
      WHERE id = ? AND (package_id IS NOT ? OR marketplace_sku != ? COLLATE NOCASE
        OR (order_number = '' AND ? != '')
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
      .bind(line.packageId, productId, line.sku, now, line.orderNumber, line.orderDate, line.customerName, line.cargoCompany, line.trackingNumber, line.trackingUrl,
        line.barcode, line.productName, line.unitPriceCents, line.discountCents, line.packageTotalCents, line.deliveryAddress, line.shipmentNumber,
        line.trendyolCargoTrackingNumber, line.trendyolCargoPayer,
        id, line.packageId, line.sku, line.orderNumber, productId, line.orderDate, line.customerName, line.cargoCompany, line.trackingNumber, line.trackingUrl, line.barcode,
        line.productName, line.unitPriceCents, line.discountCents, line.packageTotalCents, line.deliveryAddress, line.shipmentNumber,
        line.trendyolCargoTrackingNumber, line.trendyolCargoPayer),
  ];
  if (line.status === "new" || line.status === "processing" || line.status === "awaiting") {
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
  return statements;
}

async function applyLines(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada", lines: ShipmentLine[], activatedAt: string, productBySku: Map<string, string>) {
  if (lines.length === 0) return false;
  const now = new Date().toISOString();
  const existing = await env.DB.prepare(`SELECT id, line_id, order_number, shipped_at, cancelled_at
    FROM marketplace_shipment_lines WHERE marketplace = ?
    ORDER BY CASE WHEN shipped_at IS NULL AND cancelled_at IS NULL THEN 0 ELSE 1 END, updated_at DESC`)
    .bind(marketplace).all<{ id: string; line_id: string; order_number: string; shipped_at: string | null; cancelled_at: string | null }>();
  const ids = new Map<string, string>();
  const lineKey = (line: Pick<ShipmentLine, "orderNumber" | "lineId">) => `${line.orderNumber}\u0000${line.lineId}`;
  for (const row of existing.results) {
    const key = lineKey({ orderNumber: row.order_number, lineId: row.line_id });
    if (!ids.has(key)) ids.set(key, row.id);
  }

  const allStatements: D1PreparedStatement[] = [];
  const cancellationKeys = new Set<string>();
  for (const line of lines) {
    const key = lineKey(line);
    let id = ids.get(key);
    if (!id && marketplace === "hepsiburada" && line.orderNumber) {
      id = ids.get(lineKey({ orderNumber: "", lineId: line.lineId }));
      if (id) ids.set(key, id);
    }
    if (!id) {
      id = await stableId(`${marketplace}:${line.packageId}:${line.lineId}`);
      ids.set(key, id);
    }
    allStatements.push(...await lineStatements(env, marketplace, line, activatedAt, productBySku.get(line.sku.toLowerCase()) ?? null, id, now));
    if (line.status === "cancelled") cancellationKeys.add(key);
  }
  // Chunk the D1 batches to keep each invocation below Cloudflare's subrequest ceiling.
  let changed = false;
  for (let offset = 0; offset < allStatements.length; offset += 100) {
    const batch = await env.DB.batch(allStatements.slice(offset, offset + 100));
    if (batch.some(result => result.meta.changes > 0)) changed = true;
  }

  if (cancellationKeys.size === 0) return changed;
  const restore: D1PreparedStatement[] = [];
  for (const key of cancellationKeys) {
    const [orderNumber, lineId] = key.split("\u0000");
    const shipped = await env.DB.prepare(`SELECT id, product_id, quantity FROM marketplace_shipment_lines
      WHERE marketplace = ? AND line_id = ? AND order_number = ? AND shipped_at IS NOT NULL AND cancelled_at IS NULL AND stock_deducted = 1`)
      .bind(marketplace, lineId, orderNumber).all<{ id: string; product_id: string | null; quantity: number }>();
    for (const item of shipped.results) {
      if (!item.product_id) continue;
      restore.push(
        env.DB.prepare("UPDATE marketplace_shipment_lines SET status = 'cancelled', cancelled_at = ?, updated_at = ? WHERE id = ? AND cancelled_at IS NULL")
          .bind(lines.find((line) => line.status === "cancelled" && line.lineId === lineId && line.orderNumber === orderNumber)?.occurredAt ?? now, now, item.id),
        env.DB.prepare(`INSERT OR IGNORE INTO stock_movements (id, product_id, type, quantity, occurred_at, note, created_at, updated_at)
          SELECT ?, ?, 'in', ?, ?, ?, ?, ? WHERE changes() = 1`)
          .bind(await stableId(`marketplace-cancelled:${item.id}`), item.product_id, item.quantity, now, `${marketplace} cancellation ${orderNumber}`, now, now),
      );
    }
  }
  for (let offset = 0; offset < restore.length; offset += 100) {
    const batch = await env.DB.batch(restore.slice(offset, offset + 100));
    if (batch.some(result => result.meta.changes > 0)) changed = true;
  }
  return changed;
}

function trendyolWebhookStatus(value: unknown): ShipmentLine["status"] | null {
  const status = str(value).replace(/[_\s-]/g, "").toLowerCase();
  if (["verified", "awaiting"].includes(status)) return "awaiting";
  if (status === "created") return "new";
  if (["picking", "invoiced", "unpacked"].includes(status)) return "processing";
  if (["shipped", "atcollectionpoint", "undelivered"].includes(status)) return "shipped";
  if (status === "delivered") return "delivered";
  if (["cancelled", "unsupplied"].includes(status)) return "cancelled";
  return null;
}

async function trendyolMappings(env: MarketplaceEnv) {
  const mappingRows = await env.DB.prepare(`SELECT marketplace_sku, product_id FROM marketplace_product_mappings WHERE marketplace = 'trendyol'
    UNION ALL
    SELECT c.marketplace_sku, m.product_id FROM marketplace_catalog_products c JOIN marketplace_product_mappings m
      ON m.marketplace = c.marketplace AND m.marketplace_sku = c.seller_stock_code COLLATE NOCASE
    WHERE c.marketplace = 'trendyol' AND c.seller_stock_code IS NOT NULL
      AND (SELECT COUNT(*) FROM marketplace_catalog_products c2 WHERE c2.marketplace = c.marketplace AND c2.seller_stock_code = c.seller_stock_code COLLATE NOCASE) = 1`)
    .all<{ marketplace_sku: string; product_id: string }>();
  return new Map(mappingRows.results.map((row) => [row.marketplace_sku.toLowerCase(), row.product_id]));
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
  const productBySku = await trendyolMappings(env);
  const state = await env.DB.prepare("SELECT activated_at FROM marketplace_sync_state WHERE marketplace = 'trendyol'")
    .first<{ activated_at: string | null }>();
  const activatedAt = state?.activated_at || new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const lines = packages.flatMap(item => {
    const pack = asObject(item);
    const status = trendyolWebhookStatus(pack.shipmentPackageStatus)
      ?? trendyolWebhookStatus(pack.status)
      ?? (str(pack.shipmentPackageStatus).toLowerCase() === "readytoship" ? "new" : null);
    return status ? trendyolLines({ content: [pack] }, status) : [];
  });
  const changed = await applyLines(env, "trendyol", lines, activatedAt, productBySku);
  return { received: packages.length, processed: lines.length, changed };
}

export async function syncMarketplaceOrders(env: MarketplaceEnv, marketplace: "trendyol" | "hepsiburada", force = false, ordersOnly = false) {
  try {
    const now = Date.now();
    const poll = marketplace === "hepsiburada" ? await env.DB.prepare(
      "SELECT fingerprint, checked_full_at, catalog_at FROM marketplace_poll WHERE marketplace = 'hepsiburada'"
    ).first<{ fingerprint: string; checked_full_at: number; catalog_at: number }>() : null;
    const catalogDue = !ordersOnly && (force || !poll || now - poll.catalog_at >= 12 * 3600000);
    const fingerprintOf = (lines: ShipmentLine[]) => stableId(JSON.stringify(lines
      .filter(line => line.status === "new" || line.status === "processing")
      .map(line => [line.lineId, line.orderNumber, line.packageId, line.sku, line.quantity, line.status, line.trackingNumber])
      .sort()));
    if (poll && !catalogDue && now - poll.checked_full_at < 30 * 60000) {
      const open = await fetchHepsiburada(env, true);
      if (await fingerprintOf(open.lines) === poll.fingerprint) return { changed: false };
    }
    await env.DB.prepare("INSERT OR IGNORE INTO marketplace_sync_state (marketplace, activated_at) VALUES (?, ?)")
      .bind(marketplace, new Date().toISOString()).run();
    const state = await env.DB.prepare("SELECT activated_at, last_sync_at FROM marketplace_sync_state WHERE marketplace = ?")
      .bind(marketplace).first<{ activated_at: string | null; last_sync_at: string | null }>();
    const activatedAt = state?.activated_at || new Date().toISOString();
    const hepsi = marketplace === "hepsiburada" ? await fetchHepsiburada(env) : null;
    const lines = hepsi?.lines ?? await fetchTrendyol(env, state?.last_sync_at ?? null);
    const mappingRows = await env.DB.prepare(`SELECT marketplace_sku, product_id FROM marketplace_product_mappings WHERE marketplace = ?
      UNION ALL
      SELECT c.marketplace_sku, m.product_id FROM marketplace_catalog_products c JOIN marketplace_product_mappings m
        ON m.marketplace = c.marketplace AND m.marketplace_sku = c.seller_stock_code COLLATE NOCASE
      WHERE c.marketplace = ? AND c.seller_stock_code IS NOT NULL
        AND (SELECT COUNT(*) FROM marketplace_catalog_products c2 WHERE c2.marketplace = c.marketplace AND c2.seller_stock_code = c.seller_stock_code COLLATE NOCASE) = 1`)
      .bind(marketplace, marketplace).all<{ marketplace_sku: string; product_id: string }>();
    const productBySku = new Map(mappingRows.results.map((row) => [row.marketplace_sku.toLowerCase(), row.product_id]));
    const changed = await applyLines(env, marketplace, lines, activatedAt, productBySku);
    const terminalChanged = hepsi && await updateHepsiPackageStatuses(env.DB, hepsi);
    if (changed || terminalChanged) await announce(env, marketplace);
    if (hepsi) {
      if (catalogDue) await syncHepsiburadaCatalog(env, lines);
      await env.DB.prepare("INSERT OR REPLACE INTO marketplace_poll (marketplace, fingerprint, checked_full_at, catalog_at) VALUES ('hepsiburada', ?, ?, ?)")
        .bind(await fingerprintOf(lines), now, catalogDue ? now : poll?.catalog_at ?? 0).run();
    }
    // Keep the scheduled Trendyol catalogue and returns run on its own clock.
    if (ordersOnly && marketplace === "trendyol") return { changed: !!changed };
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_sync_at, last_error) VALUES (?, ?, NULL) ON CONFLICT(marketplace) DO UPDATE SET last_sync_at = excluded.last_sync_at, last_error = NULL")
      .bind(marketplace, new Date().toISOString()).run();
    return { changed: !!(changed || terminalChanged) };
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 500) : "Bilinmeyen senkronizasyon hatası";
    await env.DB.prepare("INSERT INTO marketplace_sync_state (marketplace, last_error) VALUES (?, ?) ON CONFLICT(marketplace) DO UPDATE SET last_error = excluded.last_error WHERE marketplace_sync_state.last_error IS NOT excluded.last_error")
      .bind(marketplace, message).run();
    console.error(`${marketplace} inventory sync failed`, message);
  }
}

// One page of recent Created packages. Look up only their indexed keys before loading mappings.
export async function recoverTrendyolOrders(env: MarketplaceEnv) {
  if (!env.TRENDYOL_SELLER_ID) return;
  const lines = await fetchTrendyol(env, new Date().toISOString(), true);
  if (!lines.length) return;
  const keys = JSON.stringify(lines.map(l => [l.packageId, l.lineId]));
  const missing = await env.DB.prepare(`SELECT k.key AS idx FROM json_each(?) k
    LEFT JOIN marketplace_shipment_lines s ON s.marketplace='trendyol'
      AND s.package_id=k.value->>0 AND s.line_id=k.value->>1
    WHERE s.id IS NULL OR s.status IN ('awaiting','open')`).bind(keys).all<{idx:number}>();
  if (!missing.results.length) return;
  const products = await trendyolMappings(env);
  if (await applyLines(env, "trendyol", missing.results.map(row => lines[row.idx]), new Date().toISOString(), products))
    await announce(env, "trendyol");
}

export async function syncMarketplaces(env: MarketplaceEnv, forceTrendyol = false, only?: "trendyol" | "hepsiburada") {
  if (only !== "trendyol") await syncMarketplaceOrders(env, "hepsiburada", forceTrendyol);
  if (only === "hepsiburada") return;
  const lastTrendyolSync = await env.DB.prepare("SELECT last_sync_at FROM marketplace_sync_state WHERE marketplace = 'trendyol'")
    .first<{ last_sync_at: string | null }>();
  const elapsed = lastTrendyolSync?.last_sync_at ? Date.now() - Date.parse(lastTrendyolSync.last_sync_at) : Number.POSITIVE_INFINITY;
  if (!forceTrendyol && elapsed < 6 * 60 * 60 * 1000) return recoverTrendyolOrders(env);
  await syncMarketplaceOrders(env, "trendyol");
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
    if (forceTrendyol || new Date().getUTCHours() % 12 < 6) await syncTrendyolCatalog(env);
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
    db.prepare(`SELECT COUNT(DISTINCT CASE WHEN is_archived = 0 THEN content_id END) AS total,
      COUNT(DISTINCT CASE WHEN is_active = 1 THEN content_id END) AS active,
      (SELECT COUNT(DISTINCT package_id) FROM marketplace_shipment_lines
       WHERE marketplace = ?1 AND status IN ('open', 'new', 'processing')
         AND shipped_at IS NULL AND cancelled_at IS NULL) AS activePackages
      FROM marketplace_catalog_products WHERE marketplace = ?1`)
      .bind(marketplace).first<{ total: number; active: number; activePackages: number }>(),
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
        AND julianday(CASE WHEN marketplace = 'hepsiburada' AND length(shipped_at) = 19
          THEN shipped_at || '+03:00' ELSE shipped_at END) >= julianday(?)
        AND cancelled_at IS NULL AND stock_deducted = 0`)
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
