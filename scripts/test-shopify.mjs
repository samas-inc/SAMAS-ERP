import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { buildSync } from "esbuild";

const bundle = buildSync({entryPoints:["worker/shopify.ts"], bundle:true,write:false,format:"esm"});
const api = await import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
const sql=new DatabaseSync(":memory:");
sql.exec("CREATE TABLE products(id TEXT PRIMARY KEY,is_active INTEGER); INSERT INTO products VALUES ('p',1); CREATE TABLE stock_movements(id TEXT PRIMARY KEY,product_id TEXT,type TEXT,quantity INT,occurred_at TEXT,note TEXT,created_at TEXT,updated_at TEXT)");
sql.exec(readFileSync("db/migrations/0017_shopify.sql","utf8"));
const db={
  prepare(s){
    const stmt=sql.prepare(s);
    return {bind(...args){return {run(){const {changes}=stmt.run(...args); return {meta:{changes}}}}}};
  },
  batch(items){return items.map(i=>i.run())}
};
const price={shopMoney:{amount:"100",currencyCode:"TRY"}};
const page=nodes=>({nodes,pageInfo:{hasNextPage:false}});
const date="2030-01-02T12:00:00Z";
const order={id:"1",name:"#TEST",updatedAt:date,createdAt:date,cancelledAt:null,totalPriceSet:price,totalDiscountsSet:price,
  lineItems:page([{id:"7",variant:{id:"9"},name:"test",quantity:3,originalUnitPriceSet:price}]),fulfillments:[]};
const movements=()=>sql.prepare("SELECT type,quantity FROM stock_movements ORDER BY rowid").all().map(r=>[r.type,r.quantity]);
const save=()=>api.storeOrders(db,[order]);
await api.mapShopify(db,"9","p");
sql.exec("UPDATE shopify_mappings SET since='2030-01-01T00:00:00Z'");
await save();
const f={status:"SUCCESS",id:"2",createdAt:"2029-12-01T00:00:00Z",updatedAt:date,trackingInfo:[],inTransitAt:date,fulfillmentLineItems:page([{quantity:2,lineItem:{id:"7"}}])};
order.fulfillments=[f];
await save();
assert.deepEqual(movements(),[]);
f.createdAt=date;
f.inTransitAt=null;
await save();
assert.deepEqual(movements(),[["out",2]]);
f.inTransitAt=date;
await save();
await save();
assert.deepEqual(movements(),[["out",2]]);
order.fulfillments.push({...f,id:"3",inTransitAt:null,fulfillmentLineItems:page([{quantity:1,lineItem:{id:"7"}}])});
const env={DB:db,SHOPIFY_SHOP:"example.myshopify.com",SHOPIFY_CLIENT_ID:"test",SHOPIFY_CLIENT_SECRET:"test"};
globalThis.fetch=async url=>Response.json(url.endsWith("access_token")?{access_token:"mock",expires_in:3600}:{data:{order}});
await save();
assert.deepEqual(movements(),[["out",2],["out",1]]);
assert.equal(await api.confirmDispatch(env,"1","3"),false);
order.fulfillments[1].inTransitAt=date;
await save();
assert.deepEqual(movements(),[["out",2],["out",1]]);
order.cancelledAt=date;
await save();
await save();
order.cancelledAt=null;
await save();
assert.deepEqual(movements(),[["out",2],["out",1],["in",2],["in",1]]);
assert.equal((await api.shopifyHook(env,new Request("https://example.com",{headers:{"X-Shopify-Shop-Domain":env.SHOPIFY_SHOP}}))).status,401);
console.log("Shopify stock tests passed");
