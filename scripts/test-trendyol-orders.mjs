import {DatabaseSync} from "node:sqlite";
import {readFileSync,readdirSync} from "node:fs";
import {buildSync} from "esbuild";
import assert from "node:assert/strict";
const code=buildSync({entryPoints:["worker/marketplaces.ts"],bundle:true,write:false,format:"esm"});
const api=await import("data:text/javascript;base64,"+Buffer.from(code.outputFiles[0].contents).toString("base64"));
const db=new DatabaseSync(":memory:");
db.exec("CREATE TABLE products(id TEXT PRIMARY KEY)");
for(const f of readdirSync("db/migrations").filter(n=>/^001[0-5]/.test(n)).sort()) db.exec(readFileSync("db/migrations/"+f,"utf8"));
let alerts=0;
const env={TRENDYOL_SELLER_ID:"test",TRENDYOL_TOKEN:"test",
  ORDER_ROOM:{idFromName(){},get:()=>({fetch:()=>alerts++})},
  DB:{prepare(sql){
    const stmt=db.prepare(sql);
    let params=[];
    return {bind(...args){params=args;return this},first:()=>stmt.get(...params),all:()=>({results:stmt.all(...params)}),run:()=>({meta:stmt.run(...params)})};
  },batch:items=>items.map(i=>i.run())}};
const pack={status:"Created",shipmentPackageStatus:"ReadyToShip",orderNumber:"1",id:2,lines:[{id:3,quantity:1,barcode:"test"}]};
assert.equal((await api.ingestTrendyolWebhook(env,pack)).processed,1);
assert.equal(db.prepare("SELECT status FROM marketplace_shipment_lines").get().status,"new");
globalThis.fetch=async()=>Response.json({content:[pack,{...pack,id:4,orderNumber:"2",lines:[{...pack.lines[0],id:5}]}]});
await api.recoverTrendyolOrders(env);
assert.equal(alerts,1);
const changes=()=>db.prepare("SELECT total_changes() AS n").get().n;
const before=changes();
await api.recoverTrendyolOrders(env);
assert.equal(changes(),before);
assert.equal(alerts,1);
console.log("Trendyol webhook and recovery passed");