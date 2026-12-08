import { FormEvent } from "react";
import { Boxes, X } from "lucide-react";
import { Product } from "@/lib/products";

type StockAdjustmentModalProps = {
  product: Product;
  currentQuantity: number;
  targetQuantity: string;
  error: string;
  onTargetQuantityChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClose: () => void;
};

export function StockAdjustmentModal({
  product, currentQuantity, targetQuantity, error, onTargetQuantityChange, onSubmit, onClose,
}: StockAdjustmentModalProps) {
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="product-modal stock-adjustment-modal" role="dialog" aria-modal="true" aria-labelledby="stock-adjustment-title">
      <div className="modal-header">
        <div><span className="modal-icon"><Boxes size={19} /></span><div><h2 id="stock-adjustment-title">Stok düzenle</h2><p>{product.name} · {product.sku}</p></div></div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Pencereyi kapat"><X size={19} /></button>
      </div>
      <form className="product-form stock-adjustment-form" onSubmit={onSubmit}>
        <div className="stock-adjustment-current"><span>Mevcut stok</span><strong>{currentQuantity} {product.unit}</strong></div>
        <label className="form-field"><span>Yeni stok miktarı <i>*</i></span><input required autoFocus type="number" min="0" step="0.001" value={targetQuantity} onChange={(event) => onTargetQuantityChange(event.target.value)} /></label>
        {error && <div className="modal-error" role="alert">{error}</div>}
        <div className="form-footer"><div><button type="button" className="secondary-button" onClick={onClose}>Vazgeç</button><button type="submit" className="primary-button">Stoku kaydet</button></div></div>
      </form>
    </section>
  </div>;
}
