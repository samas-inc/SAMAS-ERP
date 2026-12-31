import type { Env } from "./index";
import { query } from "./shopify";
import { ikasToken } from "./ikas";
import type { channels } from "./stock-export";
type Market = (typeof channels)[number];
type Listing = {
  id: string;
  key: string;
  title: string;
  sku: string;
  barcode: string;
  price: number | null;
  list: number | null;
  stock: number | null;
  state: string;
  enabled: boolean;
  locked: boolean;
  group: string;
  channel?: string;
  currency?: string;
  cost?: number | null;
};
const money = (n: unknown) =>
  n != null && Number.isFinite(Number(n)) ? Math.round(Number(n) * 100) : null;
function config(env: Env, m: Market) {
  const ty = m === "trendyol";
  const seller = env.TRENDYOL_SELLER_ID;
  const merchant = env.HEPSIBURADA_MERCHANT_ID;
  return {
    url: ty
      ? "https://apigw.trendyol.com/integration/product/sellers/" +
        seller +
        "/products"
      : "https://listing-external.hepsiburada.com/listings/merchantid/" +
        merchant,
    headers: {
      Authorization:
        "Basic " +
        (ty
          ? env.TRENDYOL_TOKEN ||
            btoa(env.TRENDYOL_API_KEY + ":" + env.TRENDYOL_API_SECRET)
          : btoa(merchant + ":" + env.HEPSIBURADA_PASSWORD)),
      "User-Agent": ty
        ? seller + " - SelfIntegration"
        : env.HEPSIBURADA_USERNAME!,
      "Content-Type": "application/json",
    },
  };
}
class Issue extends Error {}
async function call(
  url: string,
  headers: Record<string, string>,
  method = "GET",
  body?: unknown,
) {
  const r = await fetch(url, {
    headers,
    method,
    redirect: "manual",
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok)
    throw new Issue(
      "Mağaza isteği reddetti (HTTP " +
        r.status +
        "). Yetki ve ürün durumunu kontrol edin.",
    );
  const raw = await r.text();
  const result = raw ? JSON.parse(raw) : {};
  if (result?.errors?.length || result?.success === false)
    throw new Issue("Mağaza işlemi reddetti. Ürün izinlerini kontrol edin.");
  return result;
}
async function ik(env: Env, q: string, variables = {}) {
  return (
    await call(
      "https://api.myikas.com/api/v1/admin/graphql",
      {
        Authorization: "Bearer " + (await ikasToken(env)),
        "Content-Type": "application/json",
      },
      "POST",
      { query: q, variables },
    )
  ).data;
}
async function read(env: Env, m: Market) {
  const rows: Listing[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 15; page++) {
    if (m === "shopify") {
      type Variant = {
        id: string;
        displayName: string;
        sku: string;
        barcode: string;
        price: string;
        compareAtPrice: string | null;
        sellableOnlineQuantity: number;
        availableForSale: boolean;
        product: { id: string; status: string; onlineStoreUrl: string | null };
      };
      const result: {
        shop: { currencyCode: string };
        productVariants: {
          nodes: Variant[];
          pageInfo: { hasNextPage: boolean; endCursor: string };
        };
      } = await query(
        env,
        "query($cursor:String){shop{currencyCode} productVariants(first:100,after:$cursor){pageInfo{endCursor hasNextPage} nodes{id displayName sku barcode price compareAtPrice sellableOnlineQuantity availableForSale product{id status onlineStoreUrl}}}}",
        { cursor },
      );
      if (result.shop.currencyCode !== "TRY")
        throw new Issue("Mağaza para birimi TL değil.");
      for (const v of result.productVariants.nodes) {
        const active = v.product.status === "ACTIVE";
        rows.push({
          id: v.id,
          key: v.id.split("/").pop()!,
          sku: v.sku,
          barcode: v.barcode,
          title: v.displayName,
          group: v.product.id,
          price: money(v.price),
          list: money(v.compareAtPrice),
          stock: v.sellableOnlineQuantity,
          enabled: active,
          locked: !["ACTIVE", "DRAFT"].includes(v.product.status),
          state: !active
            ? v.product.status === "DRAFT"
              ? "Taslak"
              : v.product.status === "UNLISTED"
                ? "Liste dışı"
                : "Arşivde"
            : !v.product.onlineStoreUrl
              ? "Yayında değil"
              : v.availableForSale
                ? "Satışta"
                : "Tükendi",
        });
      }
      if (!result.productVariants.pageInfo.hasNextPage) return rows;
      cursor = result.productVariants.pageInfo.endCursor;
    } else if (m === "ikas") {
      const result = await ik(
        env,
        "{listProduct(pagination:{page:" +
          (page + 1) +
          ",limit:100}){count data{id name deleted salesChannels{id status} variants{id sku barcodeList isActive prices{sellPrice buyPrice discountPrice currency priceListId} stocks{stockCount}}}}}",
      );
      for (const p of result.listProduct.data) {
        if (p.deleted) continue;
        const channel =
          p.salesChannels?.length === 1 ? p.salesChannels[0] : null;
        for (const v of p.variants) {
          const price = v.prices?.find(
            (x: { priceListId: string | null }) => !x.priceListId,
          );
          const stock = v.stocks?.length === 1 ? v.stocks[0].stockCount : null;
          const enabled = channel?.status === "VISIBLE";
          rows.push({
            id: v.id,
            key: v.id,
            title: p.name,
            sku: v.sku,
            barcode: v.barcodeList?.[0],
            group: p.id,
            channel: channel?.id,
            cost: price?.buyPrice,
            currency: price?.currency,
            price: money(
              price?.discountPrice > 0 ? price.discountPrice : price?.sellPrice,
            ),
            list: money(price?.sellPrice),
            stock,
            enabled,
            locked:
              !channel ||
              !["VISIBLE", "PASSIVE"].includes(channel.status) ||
              !v.isActive ||
              !!(price?.currency && price.currency !== "TRY"),
            state: !channel
              ? "Kanal belirsiz"
              : !v.isActive
                ? "Pasif"
                : !enabled
                  ? "Kapalı"
                  : stock === 0
                    ? "Tükendi"
                    : stock == null
                      ? "Yayında"
                      : "Satışta",
          });
        }
      }
      if ((page + 1) * 100 >= result.listProduct.count) return rows;
    } else {
      const { url, headers } = config(env, m);
      if (m === "trendyol") {
        const b = await call(url + "/approved?size=100&page=" + page, headers);
        for (const p of b.content)
          for (const v of p.variants) {
            if (!v.barcode) continue;
            const locked = !!(v.locked || v.blacklisted || v.hasViolation);
            rows.push({
              id: v.barcode,
              key: v.barcode,
              sku: v.stockCode,
              barcode: v.barcode,
              title: p.title,
              group: String(p.contentId),
              price: money(v.price?.salePrice),
              list: money(v.price?.listPrice),
              stock: v.stock?.quantity ?? null,
              enabled: !v.archived,
              locked,
              state: locked
                ? "Kısıtlı"
                : v.archived
                  ? "Arşivde"
                  : v.onSale
                    ? "Satışta"
                    : v.stock?.quantity === 0
                      ? "Tükendi"
                      : "Kapalı",
            });
          }
        if (page + 1 >= b.totalPages || b.content.length < 100) return rows;
      } else {
        const b = await call(url + "?limit=100&offset=" + page * 100, headers);
        for (const v of b.listings) {
          const locked = !!(v.isLocked || v.isFrozen || v.isSuspended);
          const enabled = !v.deactivationReasons?.includes("ByMerchant");
          rows.push({
            id: v.hepsiburadaSku,
            key: v.merchantSku || v.hepsiburadaSku,
            sku: v.merchantSku,
            barcode: "",
            title: v.productName || "",
            group: v.hepsiburadaSku,
            price: money(v.price?.amount ?? v.price),
            list: null,
            stock: v.availableStock ?? null,
            enabled,
            locked,
            state: locked
              ? "Kısıtlı"
              : !enabled
                ? "Kapalı"
                : v.isSalable
                  ? "Satışta"
                  : v.availableStock === 0
                    ? "Tükendi"
                    : "Pasif",
          });
        }
        if (b.listings.length < 100 || (page + 1) * 100 >= b.totalCount)
          return rows;
      }
    }
  }
  throw new Issue("Katalog sınırı aşıldı. Eksik liste gösterilmedi.");
}
type Edit = {
  id: string;
  revision: string;
  action: "price" | "open" | "close";
  price?: number;
  list?: number | null;
  confirm: boolean;
};
async function write(env: Env, m: Market, v: Listing, e: Edit) {
  const price = e.action === "price",
    active = e.action === "open";
  const sale = Number(e.price) / 100,
    list = Number(e.list) / 100;
  if (v.locked) throw new Issue("Bu ürün mağazada kısıtlı.");
  if (price) {
    if (e.price === v.price && (e.list || e.price) === (v.list || v.price))
      throw new Issue("Fiyat değişmedi.");
    if (
      !Number.isSafeInteger(e.price) ||
      sale <= 0 ||
      sale > 99999999 ||
      (e.list != null &&
        (!Number.isSafeInteger(e.list) || list < sale || list > 99999999)) ||
      (m === "hepsiburada" && e.list != null)
    )
      throw new Issue("Satış ve liste fiyatını kontrol edin.");
  } else if (!["open", "close"].includes(e.action) || active === v.enabled)
    throw new Issue("Durum değişikliği geçersiz.");
  if (m === "shopify") {
    const data = price
      ? await query<{ productVariantsBulkUpdate: { userErrors: unknown[] } }>(
          env,
          "mutation($pid:ID!,$input:[ProductVariantsBulkInput!]!){productVariantsBulkUpdate(productId:$pid,variants:$input){userErrors{message}}}",
          {
            pid: v.group,
            input: [
              {
                id: v.id,
                price: sale.toFixed(2),
                compareAtPrice: list > sale ? list.toFixed(2) : null,
              },
            ],
          },
        ).then((r) => r.productVariantsBulkUpdate)
      : await query<{ productUpdate: { userErrors: unknown[] } }>(
          env,
          "mutation($product:ProductUpdateInput!){productUpdate(product:$product){userErrors{message}}}",
          { product: { id: v.group, status: active ? "ACTIVE" : "DRAFT" } },
        ).then((r) => r.productUpdate);
    if (data.userErrors.length)
      throw new Issue("Shopify değişikliği reddetti.");
  } else if (m === "ikas") {
    const result = price
      ? await ik(
          env,
          "mutation($input:SaveVariantPricesInput!){saveVariantPrices(input:$input)}",
          {
            input: {
              variantPriceInputs: [
                {
                  productId: v.group,
                  variantId: v.id,
                  price: {
                    sellPrice: list || sale,
                    discountPrice: list > sale ? sale : null,
                    buyPrice: v.cost,
                    currency: v.currency,
                  },
                },
              ],
            },
          },
        )
      : await ik(
          env,
          "mutation($input:[UpdateProductSalesChannelStatusInput!]!,$channel:String){updateProductSalesChannelStatus(input:$input,salesChannelId:$channel)}",
          { input: [{ productId: v.group, active }], channel: v.channel },
        );
    if (
      !(price
        ? result.saveVariantPrices
        : result.updateProductSalesChannelStatus)
    )
      throw new Issue("ikas işlemi doğrulamadı.");
  } else {
    const { url, headers } = config(env, m);
    if (m === "trendyol") {
      const r = price
        ? await call(
            url.replace("/product/", "/inventory/") + "/price-and-inventory",
            headers,
            "POST",
            {
              items: [
                { barcode: v.id, listPrice: list || sale, salePrice: sale },
              ],
            },
          )
        : await call(url + "/archive-state", headers, "PUT", {
            items: [{ barcode: v.id, archived: !active }],
          });
      if (!r.batchRequestId)
        throw new Issue("Trendyol işlem numarası alınamadı.");
      return String(r.batchRequestId);
    }
    if (price) {
      const r = await call(url + "/price-uploads", headers, "POST", [
        { HepsiburadaSku: v.id, Price: sale },
      ]);
      const ticket = r?.id || r?.priceUploadId || r?.Id;
      if (!ticket) throw new Issue("İşlem sonucu belirsiz. Listeyi yenileyin.");
      return String(ticket);
    }
    await call(
      url +
        "/sku/" +
        encodeURIComponent(v.id) +
        (active ? "/activate" : "/deactivate"),
      headers,
      "POST",
    );
  }
  return null;
}
export async function manageListings(env: Env, m: Market, request: Request) {
  try {
    const items = await read(env, m);
    const visible = items.map(({ cost, ...v }) => {
      void cost;
      return {
        ...v,
        revision: JSON.stringify([
          v.id,
          v.group,
          v.channel,
          v.enabled,
          v.price,
          v.list,
          v.state,
          v.title,
        ]),
      };
    });
    if (request.method === "GET") return { items: visible };
    const edit = (await request.json()) as Edit;
    const i = items.findIndex((v) => v.id === edit.id);
    if (
      !edit.id ||
      i < 0 ||
      edit.confirm !== true ||
      visible[i].revision !== edit.revision ||
      items.filter((x) => x.id === edit.id).length !== 1
    )
      throw new Issue(
        "Ürün bilgisi değişti. Listeyi yenileyip tekrar deneyin.",
      );
    return { ticket: await write(env, m, items[i], edit) };
  } catch (e) {
    return {
      error:
        e instanceof Issue
          ? e.message
          : "Mağazadan doğrulama alınamadı. İzinleri kontrol edin ve tekrar göndermeden önce listeyi yenileyin.",
    };
  }
}
