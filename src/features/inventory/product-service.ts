import { API_URL, Product, ProductInput } from "@/lib/products";
import { ProductDraft } from "./types";

export function priceToInput(cents: number | null) {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

export function toProductInput(draft: ProductDraft): ProductInput {
  const cents = (value: string) => value.trim() === "" ? null : Math.round(Number(value) * 100);
  return {
    sku: draft.sku.trim(), name: draft.name.trim(), category: draft.category.trim(), unit: draft.unit.trim(),
    costPriceCents: cents(draft.costPrice), salePriceCents: cents(draft.salePrice),
    minimumStock: Number(draft.minimumStock), notes: draft.notes.trim(),
    imageUrl: null,
  };
}

export function getErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Beklenmeyen bir hata oluştu.";
}

async function readJson<T>(response: Response): Promise<T> {
  try { return await response.json() as T; }
  catch { throw new Error("Sunucudan geçerli bir yanıt alınamadı."); }
}

export async function requestProducts(): Promise<Product[]> {
  const response = await fetch(`${API_URL}/api/products`);
  const result = await readJson<{ products: Product[] } | { error: string }>(response);
  if (!response.ok || !("products" in result)) throw new Error("error" in result ? result.error : "Ürünler alınamadı.");
  return result.products;
}

export async function saveProductRequest(productId: string | null, input: ProductInput): Promise<Product> {
  const editing = productId !== null;
  const response = await fetch(editing ? `${API_URL}/api/products/${productId}` : `${API_URL}/api/products`, {
    method: editing ? "PUT" : "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input),
  });
  const result = await readJson<{ product: Product } | { error: string }>(response);
  if (!response.ok || !("product" in result)) throw new Error("error" in result ? result.error : "Ürün kaydedilemedi.");
  return result.product;
}

export async function archiveProductRequest(productId: string): Promise<void> {
  const response = await fetch(`${API_URL}/api/products/${productId}`, { method: "DELETE" });
  const result = await readJson<{ error?: string }>(response);
  if (!response.ok) throw new Error(result.error ?? "Ürün arşivlenemedi.");
}
