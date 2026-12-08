import { FormEvent } from "react";
import { ClipboardList, Plus, X } from "lucide-react";
import { Product } from "@/lib/products";
import { BulkMovementLine } from "./types";

type MovementMode = "in" | "out" | "bulk" | "edit" | null;

type StockMovementModalProps = {
  mode: Exclude<MovementMode, null>;
  products: Product[];
  productId: string;
  type: "in" | "out";
  quantity: string;
  date: string;
  note: string;
  error: string;
  bulkLines: BulkMovementLine[];
  onProductChange: (value: string) => void;
  onTypeChange: (value: "in" | "out") => void;
  onQuantityChange: (value: string) => void;
  onDateChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onBulkLinesChange: (update: (current: BulkMovementLine[]) => BulkMovementLine[]) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
};

export function StockMovementModal({
  mode, products, productId, type, quantity, date, note, error, bulkLines,
  onProductChange, onTypeChange, onQuantityChange, onDateChange, onNoteChange,
  onBulkLinesChange, onSubmit, onClose,
}: StockMovementModalProps) {
  const title = mode === "bulk" ? "Toplu hareket" : mode === "edit" ? "Hareketi düzenle" : mode === "in" ? "Giriş" : "Çıkış";

  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="product-modal movement-modal" role="dialog" aria-modal="true" aria-labelledby="movement-modal-title">
      <div className="modal-header"><div><span className="modal-icon"><ClipboardList size={19} /></span><div><h2 id="movement-modal-title">{title}</h2></div></div><button type="button" className="icon-button" onClick={onClose} aria-label="Pencereyi kapat"><X size={19} /></button></div>
      <form className="product-form movement-form" onSubmit={onSubmit}>
        {mode === "bulk" ? <>
          <div className="bulk-movement-list">{bulkLines.map((line, index) => <div className="bulk-movement-row" key={index}>
            <label className="form-field"><span>Ürün</span><select value={line.productId} onChange={(event) => onBulkLinesChange((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, productId: event.target.value } : item))}><option value="">Ürün seçin</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select></label>
            <label className="form-field"><span>Hareket</span><select value={line.type} onChange={(event) => onBulkLinesChange((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, type: event.target.value as "in" | "out" } : item))}><option value="in">Giriş</option><option value="out">Çıkış</option></select></label>
            <label className="form-field"><span>Miktar</span><input type="number" min="0.001" step="0.001" value={line.quantity} onChange={(event) => onBulkLinesChange((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, quantity: event.target.value } : item))} /></label>
            <button type="button" className="archive-action bulk-remove-button" disabled={bulkLines.length === 1} onClick={() => onBulkLinesChange((current) => current.filter((_, itemIndex) => itemIndex !== index))} aria-label="Satırı kaldır"><X size={15} /></button>
          </div>)}</div>
          <button type="button" className="text-button" onClick={() => onBulkLinesChange((current) => [...current, { productId: products[0]?.id ?? "", type: "in", quantity: "1" }])}><Plus size={14} /> Satır ekle</button>
        </> : <div className="form-grid">
          <label className="form-field full-width"><span>Ürün <i>*</i></span><select required value={productId} onChange={(event) => onProductChange(event.target.value)}><option value="">Ürün seçin</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}</select></label>
          {mode === "edit" && <label className="form-field"><span>Hareket türü</span><select value={type} onChange={(event) => onTypeChange(event.target.value as "in" | "out")}><option value="in">Giriş</option><option value="out">Çıkış</option></select></label>}
          <label className="form-field"><span>Miktar <i>*</i></span><input required type="number" min="0.001" step="0.001" value={quantity} onChange={(event) => onQuantityChange(event.target.value)} /></label>
        </div>}
        <div className="form-grid movement-common-fields">
          <label className="form-field"><span>Tarih ve saat</span><input type="datetime-local" value={date} onChange={(event) => onDateChange(event.target.value)} /></label>
          <label className="form-field"><span>Açıklama</span><input maxLength={240} value={note} onChange={(event) => onNoteChange(event.target.value)} placeholder="İsteğe bağlı" /></label>
        </div>
        {error && <div className="modal-error" role="alert">{error}</div>}
        <div className="form-footer"><div><button type="button" className="secondary-button" onClick={onClose}>Vazgeç</button><button type="submit" className="primary-button">Kaydet</button></div></div>
      </form>
    </section>
  </div>;
}

