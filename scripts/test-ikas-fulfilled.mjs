import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
const db = new DatabaseSync(':memory:');
db.exec("CREATE TABLE products(id TEXT PRIMARY KEY,is_active INTEGER); INSERT INTO products VALUES ('p',1); CREATE TABLE stock_movements(id TEXT PRIMARY KEY,product_id TEXT,type TEXT,quantity INT,occurred_at TEXT,note TEXT,created_at TEXT,updated_at TEXT)");
for(const file of ['0018_ikas','0019_ikas_fulfilled']) db.exec(fs.readFileSync('db/migrations/'+file+'.sql','utf8'));
db.exec("INSERT INTO ikas_mappings VALUES('m','v','p','2026-12-30T06:00:00Z')");
const now='2030-01-01T00:00:00Z';
function save(id,status,prepared_at=now){
  const line={id,status,prepared_at,marketplace_sku:'v',quantity:1,package_status:'FULFILLED',delivered_at:now};
  db.prepare('INSERT INTO ikas_orders VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET snapshot=excluded.snapshot').run(id,now,JSON.stringify({number:id,lines:[line]}));
}
const moves=()=>db.prepare("SELECT type FROM stock_movements ORDER BY rowid").all().map(m=>m.type);
save('old','processing','2026-12-30T11:00:00Z');
save('old','processing','2026-12-30T11:00:00Z');
save('a','new');
assert.deepEqual(moves(),[]);
save('a','processing');
assert.deepEqual(moves(),['out']);
for(const status of ['processing','delivered','cancelled','cancelled'])save('a',status);
save('b','processing');
save('b','refund');
assert.deepEqual(moves(),['out','in','out']);
console.log('ikas dispatch tests passed');
