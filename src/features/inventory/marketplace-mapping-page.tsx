"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, RefreshCw, Trash2, Unplug } from "lucide-react";
import { Product } from "@/lib/products";

type Mapping = { id: string; marketplace: string; marketplace_sku: string; product_id: string; product_sku: string; product_name: string };
type Shipment = { id: string; marketplace: string; package_id: string; order_number: string; marketplace_sku: string; quantity: number; status: string; product_sku: string | null; product_name: string | null };
type Snapshot = { mappings: Mapping[]; products: Pick<Product, "id" | "sku" | "name">[]; unmatched: { marketplace: string; marketplace_sku: string }[]; recent: Shipment[]; sync: { marketplace: string; last_sync_at: string | null; last_error: string | null }[] };
const empty: Snapshot = { mappings: [], products: [], unmatched: [], recent: [], sync: [] };
const platform = (value: string) => value === "trendyol" ? "Trendyol" : "Hepsiburada";

export function MarketplaceMappingPage() {
  const [data, setData] = useState(empty); const [selected, setSelected] = useState<Record<string, string>>({});
  const [manualMarketplace, setManualMarketplace] = useState("trendyol"); const [manualSku, setManualSku] = useState("");
  const [busy, setBusy] = useState(false); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const load = useCallback(async () => { const r = await fetch("/api/marketplace-mappings", { cache: "no-store" }); const v = await r.json() as Snapshot & { error?: string }; if (!r.ok) throw new Error(v.error || "Pazaryeri bilgileri alınamadı."); setData(v); return v; }, []);
  useEffect(() => { void load().catch((e: unknown) => setError(e instanceof Error ? e.message : "Yükleme başarısız.")).finally(() => setLoading(false)); }, [load]);
  async function post(body?: unknown) { const r = await fetch(body ? "/api/marketplace-mappings" : "/api/marketplaces/sync", { method: "POST", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined }); const v = await r.json() as Snapshot & { error?: string }; if (!r.ok) throw new Error(v.error || "İşlem başarısız."); if (!body) setData(v); }
  async function run(action: () => Promise<void>) { setBusy(true); setError(""); setNotice(""); try { await action(); } catch (e) { setError(e instanceof Error ? e.message : "İşlem başarısız."); } finally { setBusy(false); } }
  const save = (marketplace: string, sku: string) => run(async () => { await post({ marketplace, marketplaceSku: sku, productId: selected[`${marketplace}:${sku}`] }); await load(); setNotice("Ürün eşleştirildi."); });
  const sync = () => run(async () => {
    const before = data.sync.map((item) => `${item.marketplace}:${item.last_sync_at}:${item.last_error}`).join("|");
    const r = await fetch("/api/marketplaces/sync", { method: "POST" });
    const result = await r.json() as { error?: string };
    if (!r.ok) throw new Error(result.error || "Senkronizasyon başlatılamadı.");
    setNotice("Pazaryerleri kontrol ediliyor…");
    for (let attempt = 0; attempt < 10; attempt++) {
      await new Promise((resolve) => window.setTimeout(resolve, 2000));
      const latest = await load();
      const current = latest.sync.map((item) => `${item.marketplace}:${item.last_sync_at}:${item.last_error}`).join("|");
      if (current !== before) break;
    }
    setNotice("Kontrol tamamlandı. Son senkronizasyon durumları yukarıda.");
  });
  const remove = (id: string) => run(async () => { const r = await fetch(`/api/marketplace-mappings/${id}`, { method: "DELETE" }); const v = await r.json() as { error?: string }; if (!r.ok) throw new Error(v.error || "Silinemedi."); await load(); });
  return <div className="marketplace-page">
    <section className="catalog-panel"><div className="catalog-heading"><div><h2><Unplug size={17}/> Pazaryeri bağlantıları</h2><p>Platform SKU’larını ERP ürünlerine eşleştir. Stok kargoya teslim edilince güncellenir.</p></div><button className="secondary-button" disabled={busy} onClick={() => void sync()}><RefreshCw size={15}/> Şimdi eşitle</button></div>
      <div className="marketplace-sync-grid">{["trendyol", "hepsiburada"].map((name) => { const s = data.sync.find((x) => x.marketplace === name); return <article key={name}><strong>{platform(name)}</strong><span>{s?.last_sync_at ? `Son kontrol: ${new Date(s.last_sync_at).toLocaleString("tr-TR")}` : "Henüz kontrol edilmedi"}</span>{s?.last_error && <small role="alert">{s.last_error}</small>}</article>; })}</div>
      <div className="marketplace-help"><strong>Kimlik bilgileri gerekir</strong><p>Mağaza API bilgileri Cloudflare Worker secrets içine eklenmeli. Sayfanın altındaki komutlarda secret adları listeleniyor.</p></div></section>
    <section className="catalog-panel"><div className="catalog-heading"><div><h2>Eşleşmeyen ürün kodları <span className="table-count">{data.unmatched.length}</span></h2><p>Siparişlerde görünen her pazaryeri SKU’sunu ERP ürününe bağla.</p></div></div>
      {error && <div className="marketplace-message error" role="alert">{error}</div>}{notice && <div className="marketplace-message success" role="status"><Check size={15}/>{notice}</div>}
      <form className="marketplace-manual-form" onSubmit={(event) => { event.preventDefault(); if (manualSku.trim()) void run(async () => { await post({ marketplace: manualMarketplace, marketplaceSku: manualSku.trim(), productId: selected[`manual:${manualMarketplace}`] }); await load(); setManualSku(""); setNotice("Ürün eşleştirildi."); }); }}><label><span>Pazaryeri</span><select value={manualMarketplace} onChange={(e) => setManualMarketplace(e.target.value)}><option value="trendyol">Trendyol</option><option value="hepsiburada">Hepsiburada</option></select></label><label><span>Pazaryeri ürün kodu (SKU)</span><input value={manualSku} onChange={(e) => setManualSku(e.target.value)} maxLength={120} placeholder="Örn. platformdaki stok kodu" required /></label><label><span>ERP ürünü</span><select value={selected[`manual:${manualMarketplace}`] || ""} onChange={(e) => setSelected((s) => ({ ...s, [`manual:${manualMarketplace}`]: e.target.value }))}><option value="">Ürün seç</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select></label><button className="primary-button" disabled={busy || !selected[`manual:${manualMarketplace}`]}>Eşleştirme ekle</button></form>
      {loading ? <div className="marketplace-empty">Yükleniyor…</div> : data.unmatched.length ? <div className="marketplace-mapping-list">{data.unmatched.map(({ marketplace, marketplace_sku }) => <div className="marketplace-map-row" key={`${marketplace}:${marketplace_sku}`}><div><span>{platform(marketplace)}</span><strong>{marketplace_sku}</strong></div><select value={selected[`${marketplace}:${marketplace_sku}`] || ""} onChange={(e) => setSelected((s) => ({ ...s, [`${marketplace}:${marketplace_sku}`]: e.target.value }))}><option value="">ERP ürünü seç</option>{data.products.map((p) => <option key={p.id} value={p.id}>{p.name} · {p.sku}</option>)}</select><button className="primary-button" disabled={busy || !selected[`${marketplace}:${marketplace_sku}`]} onClick={() => void save(marketplace, marketplace_sku)}>Eşleştir</button></div>)}</div> : <div className="marketplace-empty">Şu anda eşleşmeyen ürün yok. İlk siparişler geldiğinde burada görünürler.</div>}</section>
    <section className="catalog-panel"><div className="catalog-heading"><div><h2>Aktif eşleştirmeler <span className="table-count">{data.mappings.length}</span></h2></div></div>{data.mappings.length ? <div className="marketplace-table-wrap"><table className="product-table"><thead><tr><th>PLATFORM</th><th>PAZARYERİ SKU</th><th>ERP ÜRÜNÜ</th><th></th></tr></thead><tbody>{data.mappings.map((m) => <tr key={m.id}><td>{platform(m.marketplace)}</td><td>{m.marketplace_sku}</td><td>{m.product_name} · {m.product_sku}</td><td><button className="row-action" disabled={busy} onClick={() => void remove(m.id)} aria-label="Eşleştirmeyi kaldır"><Trash2 size={15}/></button></td></tr>)}</tbody></table></div> : <div className="marketplace-empty">Henüz eşleştirme yok.</div>}</section>
    <section className="catalog-panel"><div className="catalog-heading"><div><h2>Son sipariş kalemleri <span className="table-count">{data.recent.length}</span></h2><p>Kargo teslimi ve iptal durumu</p></div></div>{data.recent.length ? <div className="marketplace-table-wrap"><table className="product-table"><thead><tr><th>PLATFORM</th><th>SİPARİŞ / PAKET</th><th>ÜRÜN KODU</th><th>MİKTAR</th><th>DURUM</th><th>ERP ÜRÜNÜ</th></tr></thead><tbody>{data.recent.map((x) => <tr key={x.id}><td>{platform(x.marketplace)}</td><td>{x.order_number || x.package_id}</td><td>{x.marketplace_sku}</td><td>{x.quantity}</td><td>{x.status === "shipped" ? "Stok düşüldü · kargoda" : x.status === "cancelled" ? "İptal edildi" : "Bekliyor"}</td><td>{x.product_name ? `${x.product_name} · ${x.product_sku}` : "Eşleştirme gerekli"}</td></tr>)}</tbody></table></div> : <div className="marketplace-empty">Henüz sipariş yok.</div>}</section>
    <section className="catalog-panel marketplace-setup"><div className="catalog-heading"><div><h2>Cloudflare secret isimleri</h2><p>Gerçek değerleri sohbete veya kaynak koda yazmadan terminalde gir.</p></div></div><pre>{"wrangler secret put TRENDYOL_SELLER_ID\nwrangler secret put TRENDYOL_API_KEY\nwrangler secret put TRENDYOL_API_SECRET\nwrangler secret put HEPSIBURADA_MERCHANT_ID\nwrangler secret put HEPSIBURADA_USERNAME\nwrangler secret put HEPSIBURADA_PASSWORD\nwrangler deploy"}</pre><p>Yerel kullanım için Worker secret’larını yerel Wrangler ortamına da ekle.</p></section>
  </div>;
}
