import { useMemo, useState } from "react";
import { Boxes, Search, Warehouse } from "lucide-react";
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
  const stockLevels = useMemo(() => getStockLevels(products, movements), [products, movements]);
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
      <div className="table-scroll"><table className="product-table stock-status-table"><thead><tr><th>ÜRÜN</th><th>STOK KODU</th><th>KATEGORİ</th><th>MEVCUT STOK</th><th>MİN. STOK</th><th>DURUM</th><th><span className="sr-only">İşlemler</span></th></tr></thead><tbody>
        {isLoading ? <tr><td className="table-state" colSpan={7}>Ürünler yükleniyor...</td></tr> : filteredLevels.length === 0 ? <tr><td className="table-state" colSpan={7}>{products.length ? "Eşleşen ürün bulunamadı." : "Henüz ürün kartı yok."}</td></tr> : filteredLevels.map((level) => <StockRow key={level.product.id} level={level} onAdjust={onAdjust} />)}
      </tbody></table></div>
    </section>
  </>;
}

function StockRow({ level, onAdjust }: { level: StockLevel; onAdjust: (level: StockLevel) => void }) {
  const statusText = getStockStatusLabel(level.status);
  return <tr><td><div className="movement-product-cell"><strong>{level.product.name}</strong></div></td><td><span className="sku-code">{level.product.sku}</span></td><td>{level.product.category || <span className="muted-cell">—</span>}</td><td><strong className="stock-quantity">{level.quantity}</strong> <span className="muted-cell">{level.product.unit}</span></td><td>{level.product.minimumStock} <span className="muted-cell">{level.product.unit}</span></td><td><span className={`stock-status-badge ${level.status}`}>{statusText}</span></td><td><button className="row-action" onClick={() => onAdjust(level)}>Düzenle</button></td></tr>;
}
