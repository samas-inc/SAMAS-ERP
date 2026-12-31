import { buildSync } from "esbuild";
import assert from "node:assert/strict";
const bundle = buildSync({
  entryPoints: ["worker/listings.ts"],
  bundle: true,
  format: "cjs",
  write: false,
});
const mod = { exports: {} };
Function("module", bundle.outputFiles[0].text)(mod);
const env = {
  SHOPIFY_SHOP: "test.myshopify.com",
  SHOPIFY_CLIENT_ID: "test",
  SHOPIFY_CLIENT_SECRET: "test",
  IKAS_STORE: "test",
  IKAS_CLIENT_ID: "test",
  IKAS_CLIENT_SECRET: "test",
  TRENDYOL_SELLER_ID: "test",
  HEPSIBURADA_MERCHANT_ID: "test",
};
const writes = [];
let enabled = true;
globalThis.fetch = async (url, init) => {
  if (url.includes("token"))
    return Response.json({ access_token: "test", expires_in: 3600 });
  const body = init.body ? JSON.parse(init.body) : {};
  if (url.includes("/approved?"))
    return Response.json({
      content: [
        {
          contentId: 1,
          title: "Sample",
          variants: [
            {
              barcode: "sku",
              price: { salePrice: 20, listPrice: 30 },
              stock: { quantity: 5 },
              archived: !enabled,
              onSale: enabled,
            },
          ],
        },
      ],
    });
  if (url.includes("/listings/") && init.method === "GET")
    return Response.json({
      listings: [
        {
          hepsiburadaSku: "sku",
          merchantSku: "code",
          price: 20,
          isSalable: enabled,
          deactivationReasons: enabled ? [] : ["ByMerchant"],
          availableStock: 5,
        },
      ],
    });
  if (body.query?.includes("productVariants(first"))
    return Response.json({
      data: {
        shop: { currencyCode: "TRY" },
        productVariants: {
          nodes: [
            {
              id: "sku",
              product: {
                id: "product",
                status: enabled ? "ACTIVE" : "DRAFT",
                onlineStoreUrl: "url",
              },
              price: "20",
              availableForSale: true,
            },
          ],
          pageInfo: { hasNextPage: false },
        },
      },
    });
  if (body.query?.includes("listProduct("))
    return Response.json({
      data: {
        listProduct: {
          count: 1,
          data: [
            {
              id: "product",
              salesChannels: [
                { id: "channel", status: enabled ? "VISIBLE" : "PASSIVE" },
              ],
              variants: [
                {
                  id: "sku",
                  isActive: true,
                  prices: [{ sellPrice: 20 }],
                  stocks: [{ stockCount: 5 }],
                },
              ],
            },
          ],
        },
      },
    });
  writes.push({ url, body, method: init.method });
  return Response.json({
    id: "test",
    batchRequestId: "batch",
    data: {
      productUpdate: { userErrors: [] },
      productVariantsBulkUpdate: { userErrors: [] },
      saveVariantPrices: true,
      updateProductSalesChannelStatus: true,
    },
  });
};
for (const market of ["trendyol", "hepsiburada", "shopify", "ikas"]) {
  enabled = true;
  const run = async (input) =>
    mod.exports.manageListings(
      env,
      market,
      new Request(
        "https://example.org",
        input ? { method: "POST", body: JSON.stringify(input) } : {},
      ),
    );
  const { items } = await run();
  assert.equal(items[0].price, 2000);
  const edit = {
    id: "sku",
    revision: items[0].revision,
    confirm: true,
    action: "price",
    price: 1575,
    list: null,
  };
  writes.length = 0;
  for (const patch of [
    { confirm: false },
    { price: 0 },
    { price: 0.5 },
    { list: 100 },
    { revision: "old" },
    { id: "other" },
    { action: "open" },
  ])
    assert.ok((await run({ ...edit, ...patch })).error);
  assert.equal(writes.length, 0);
  assert.equal((await run(edit)).error, undefined);
  assert.match(JSON.stringify(writes[0]), /15\.75/);
  assert.doesNotMatch(JSON.stringify(writes[0]), /quantity|availableStock/i);
  assert.equal((await run({ ...edit, action: "close" })).error, undefined);
  enabled = false;
  assert.equal(
    (
      await run({
        ...edit,
        revision: (await run()).items[0].revision,
        action: "open",
      })
    ).error,
    undefined,
  );
  assert.equal(writes.length, 3);
  console.log(market, "OK");
}
