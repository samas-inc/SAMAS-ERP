import { DatabaseSync } from 'node:sqlite';
import { buildSync } from 'esbuild';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const source = readFileSync('worker/index.ts', 'utf8') + '\nexport {handleRequest};';
const bundle = buildSync({ stdin: { contents: source, resolveDir: process.cwd() + '/worker', loader: 'ts' },
  bundle: true, write: false, format: 'esm', external: ['cloudflare:*'] });
const { handleRequest } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
const db = new DatabaseSync(':memory:');
db.exec(readFileSync('db/migrations/0016_marketplace_poll.sql', 'utf8'));
db.exec('CREATE TABLE marketplace_sync_state(marketplace TEXT PRIMARY KEY, last_sync_at TEXT,last_error TEXT,activated_at TEXT);');
const names = ['trendyol','hepsiburada','ikas','shopify'];
for (const name of names) db.prepare('INSERT INTO marketplace_sync_state VALUES(?,?,NULL,?)').run(name,new Date().toISOString(),new Date().toISOString());
db.prepare('INSERT INTO marketplace_poll VALUES(?,?,?,?)').run('hepsiburada','',Date.now(),Date.now());
const env = {
  DB: { prepare(query) {
    if (query.includes('FROM marketplace_product_mappings') || query.includes('FROM marketplace_shipment_lines')) return {bind(){return this},all:()=>({results:[]})};
    const stmt = db.prepare(query);
    let params = [];
    return { bind(...args) {
      params = query.includes('?1') ? [Object.fromEntries(args.map((v,i)=>[i+1,v]))] : args;
      return this;
    }, first(k){const row=stmt.get(...params);return k ? row?.[k] : row},run:()=>({meta:stmt.run(...params)}) };
  }, batch:items=>items.map(i=>i.run()) },
  IKAS_CLIENT_ID:'test',IKAS_CLIENT_SECRET:'test',IKAS_STORE:'test',
  SHOPIFY_SHOP:'test.myshopify.com',SHOPIFY_CLIENT_ID:'test',SHOPIFY_CLIENT_SECRET:'test',
  HEPSIBURADA_USERNAME:'test',HEPSIBURADA_PASSWORD:'test',HEPSIBURADA_MERCHANT_ID:'test',
  TRENDYOL_TOKEN:'test',TRENDYOL_SELLER_ID:'test',
};
let calls = 0;
globalThis.fetch = async (url,opts) => {
  calls++;
  if (url.includes('oauth')) return Response.json({access_token:'test',expires_in:3600});
  if (url.includes('graphql')) {
    const {query,variables}=JSON.parse(opts.body);
    assert.doesNotMatch(query,/listProduct|productVariants/);
    if (url.includes('myikas')) {
      assert.match(query,/updatedAt:\{gte:/);
      return Response.json({data:{listOrder:{count:0,data:[]}}});
    }
    assert.doesNotMatch(variables.filter,/created_at/);
    return Response.json({data:{orders:{nodes:[],pageInfo:{hasNextPage:false}}}});
  }
  assert.match(url,/\/v2\/orders\?|\/(orders|packages)\/merchantid\//);
  return Response.json({items:[],content:[]});
};
const sync = name=>handleRequest(new Request('https://example.org/api/marketplaces/sync?mode=orders&marketplace='+name,{method:'POST'}),env).then(r=>r.json());
for(const name of names) {
  const [first,second] = await Promise.all([sync(name),sync(name)]);
  assert.deepEqual(first,{changed:false},name);
  assert.deepEqual(second,{skipped:true},name);
}
const before=calls;
const writes=db.prepare('SELECT total_changes() AS n').get().n;
for(const name of names) assert.deepEqual(await sync(name),{skipped:true});
assert.equal(db.prepare('SELECT total_changes() AS n').get().n,writes);
assert.equal(before,calls);
db.prepare("UPDATE marketplace_poll SET checked_full_at=0 WHERE marketplace='manual:ikas'").run();
assert.deepEqual(await sync('ikas'),{changed:false});
console.log('Bulk sync tests passed. Repeat calls made no external requests or DB changes.');
