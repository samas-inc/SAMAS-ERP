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
  createdAt: string;
  updatedAt: string;
};

export type ProductInput = Omit<
  Product,
  "id" | "createdAt" | "updatedAt"
>;

export const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? "http://127.0.0.1:8787";

export function formatCurrency(cents: number | null) {
  if (cents === null) return "Belirtilmedi";

  return new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: "TRY",
    maximumFractionDigits: 2,
  }).format(cents / 100);
}
