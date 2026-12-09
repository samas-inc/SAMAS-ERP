import { Product } from "@/lib/products";
import { StockMovement } from "./types";

export type StockLevel = {
  product: Product;
  quantity: number;
  status: "out" | "low" | "normal";
};

export function getStockStatusLabel(status: StockLevel["status"]) {
  if (status === "out") return "Stokta yok";
  if (status === "low") return "Kritik";
  return "Normal";
}

export function getStockLevels(products: Product[], movements: StockMovement[]): StockLevel[] {
  const quantities = new Map(products.map((product) => [product.id, 0]));
  for (const movement of movements) {
    const current = quantities.get(movement.productId);
    if (current === undefined) continue;
    quantities.set(movement.productId, current + (movement.type === "in" ? movement.quantity : -movement.quantity));
  }

  return products.map((product) => {
    const quantity = quantities.get(product.id) ?? 0;
    const status = quantity <= 0 ? "out" : product.minimumStock > 0 && quantity <= product.minimumStock ? "low" : "normal";
    return { product, quantity, status };
  });
}

export function formatStockTotals(levels: StockLevel[]) {
  const totalsByUnit = new Map<string, number>();
  for (const { product, quantity } of levels) {
    totalsByUnit.set(product.unit, (totalsByUnit.get(product.unit) ?? 0) + quantity);
  }
  const formatQuantity = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
  return [...totalsByUnit].map(([unit, quantity]) => `${formatQuantity.format(quantity)} ${unit}`).join(" · ") || "0";
}
