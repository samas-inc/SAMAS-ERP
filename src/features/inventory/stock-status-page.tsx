import { useMemo, useState } from "react";
import { Boxes, Package, Search, Warehouse } from "lucide-react";
import { Product } from "@/lib/products";
import { StockLevel, formatStockTotals, getStockLevels, getStockStatusLabel } from "./stock-levels";
import { StockMovement } from "./types";

type StockStatusPageProps = {
  products: Product[];
  movements: StockMovement[];
  isLoading: boolean;
  onAdjust: (level: StockLevel) => void;
};

export function StockStatusPage({ products, movements, isLoading, onAdjust }: StockStatusPageProps) {
  const [search, setSearch] = useState("");
  const stockLevels = useMemo(
    () => getStockLevels(products, movements).sort(
      (a, b) => b.quantity - a.quantity || a.product.name.localeCompare(b.product.name, "tr"),
    ),
    [products, movements],
  );
  const totalStock = formatStockTotals(stockLevels);
  const query = search.trim().toLocaleLowerCase("tr-TR");
  const filteredLevels = stockLevels.filter(({ product }) => !query || `${product.name} ${product.sku} ${product.category}`.toLocaleLowerCase("tr-TR").includes(query));
  const lowCount = stockLevels.filter((level) => level.status === "low").length;
  const outCount = stockLevels.filter((level) => level.status === "out").length;

  return <>
    <section className="stock-summary-grid" aria-label="Stok özeti">
      <article className="movement-stat-card stock-total-stat"><span className="movement-stat-icon green"><Warehouse size={15} /></span><span className="stock-total-copy"><span>Toplam stok</span><strong>{isLoading ? "—" : totalStock}</strong></span></article>
      <article className="movement-stat-card"><span className="movement-stat-icon violet"><Boxes size={15} /></span><span>Ürün çeşidi</span><strong>{isLoading ? "—" : products.length}</strong></article>
      <article className="movement-stat-card"><span className="movement-stat-icon coral"><Boxes size={15} /></span><span>Stokta yok</span><strong>{isLoading ? "—" : outCount}</strong></article>
      <article className="movement-stat-card"><span className="movement-stat-icon green"><Boxes size={15} /></span><span>Kritik stok</span><strong>{isLoading ? "—" : lowCount}</strong></article>
    </section>
    <section className="catalog-panel stock-status-panel">
      <div className="catalog-heading"><h2>Ürün stokları <span className="table-count">{filteredLevels.length}</span></h2></div>
      <div className="table-toolbar"><label className="search-field"><Search size={17} /><input type="search" placeholder="Ürün adı veya stok kodu ara..." value={search} onChange={(event) => setSearch(event.target.value)} aria-label="Stoklarda ara" /></label></div>
      <div className="stock-product-cards">
        {isLoading ? <div className="stock-product-cards-state">Ürünler yükleniyor...</div> : filteredLevels.length === 0 ? <div className="stock-product-cards-state">{products.length ? "Eşleşen ürün bulunamadı." : "Henüz ürün kartı yok."}</div> : filteredLevels.map((level) => <StockProductCard key={level.product.id} level={level} onAdjust={onAdjust} />)}
      </div>
      <div className="table-scroll"><table className="product-table stock-status-table"><thead><tr><th>ÜRÜN</th><th>STOK KODU</th><th>KATEGORİ</th><th>MEVCUT STOK</th><th>MİN. STOK</th><th>DURUM</th><th><span className="sr-only">İşlemler</span></th></tr></thead><tbody>
        {isLoading ? <tr><td className="table-state" colSpan={7}>Ürünler yükleniyor...</td></tr> : filteredLevels.length === 0 ? <tr><td className="table-state" colSpan={7}>{products.length ? "Eşleşen ürün bulunamadı." : "Henüz ürün kartı yok."}</td></tr> : filteredLevels.map((level) => <StockRow key={level.product.id} level={level} onAdjust={onAdjust} />)}
      </tbody></table></div>
    </section>
  </>;
}

function StockRow({ level, onAdjust }: { level: StockLevel; onAdjust: (level: StockLevel) => void }) {
  const statusText = getStockStatusLabel(level.status);
  return <tr><td data-label="Ürün"><div className="movement-product-cell">
    <span className="product-thumbnail stock-status-thumbnail" aria-hidden="true">
      <span className="product-thumbnail-fallback"><Package size={15} /></span>
      {level.product.imageUrl && <img src={level.product.imageUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
    </span>
    <strong>{level.product.name}</strong>
  </div></td><td data-label="Stok kodu"><span className="sku-code">{level.product.sku}</span></td><td data-label="Kategori">{level.product.category || <span className="muted-cell">—</span>}</td><td data-label="Mevcut stok"><span><strong className="stock-quantity">{level.quantity}</strong> <span className="muted-cell">{level.product.unit}</span></span></td><td data-label="Min. stok"><span>{level.product.minimumStock} <span className="muted-cell">{level.product.unit}</span></span></td><td data-label="Durum"><span className={`stock-status-badge ${level.status}`}>{statusText}</span></td><td data-label="İşlemler"><button className="row-action" onClick={() => onAdjust(level)}>Düzenle</button></td></tr>;
}

function StockProductCard({ level, onAdjust }: { level: StockLevel; onAdjust: (level: StockLevel) => void }) {
  const { product } = level;

  return <article className="stock-product-card">
    <div className="stock-product-card-header">
      <div className="stock-product-card-image">
        <span className="stock-product-card-image-fallback" aria-hidden="true"><Package size={23} /></span>
        {product.imageUrl && <img src={product.imageUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
      </div>
      <div className="stock-product-card-details">
        <div className="stock-product-card-labels">
          <span className="stock-product-card-category">{product.category || "Kategorisiz"}</span>
          <span className={`stock-status-badge ${level.status}`}>{getStockStatusLabel(level.status)}</span>
        </div>
        <h3>{product.name}</h3>
        <span className="stock-product-card-sku">{product.sku}</span>
      </div>
    </div>
    <div className="stock-product-card-metrics">
      <div className="stock-product-card-metric current"><span>Mevcut stok</span><strong>{level.quantity}<small>{product.unit}</small></strong></div>
      <div className="stock-product-card-metric"><span>Minimum stok</span><strong>{product.minimumStock}<small>{product.unit}</small></strong></div>
    </div>
    <button className="stock-product-card-adjust" onClick={() => onAdjust(level)}>Stok düzelt</button>
  </article>;
}
