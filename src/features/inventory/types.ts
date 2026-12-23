export type ProductDraft = {
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPrice: string;
  salePrice: string;
  minimumStock: string;
  notes: string;
};

export type StockMovement = {
  id: string;
  productId: string;
  type: "in" | "out";
  quantity: number;
  occurredAt: string;
  note: string;
};

export type BulkMovementLine = {
  productId: string;
  type: "in" | "out";
  quantity: string;
};

export type InventoryPage = "overview" | "products" | "stock" | "categories" | "movements" | "reports" | "marketplaces" | "loona";
