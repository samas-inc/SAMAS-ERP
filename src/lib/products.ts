export type Product = {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  costPriceCents: number | null;
  salePriceCents: number | null;
  minimumStock: number;
  notes: string;
  imageUrl: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProductInput = Omit<Product, "id" | "createdAt" | "updatedAt" | "imageUrl"> & {
  imageUrl: string | null;
};

export const API_URL = "";

export function formatCurrency(cents: number | null) {
  if (cents === null) return "Belirtilmedi";

  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
