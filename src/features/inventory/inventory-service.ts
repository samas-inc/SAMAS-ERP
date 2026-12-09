import { StockMovement } from "./types";

type InventoryData = { categories: string[]; movements: StockMovement[] };
export type ScannerPairing = { code: string; apiUrl: string; expiresAt: string };
export type ScannerDevice = { id: string; name: string; createdAt: string; lastUsedAt: string | null };
const CHANGE_EVENT = "samas-erp-inventory-change";
let isRedirectingToLogin = false;

export class InventoryAuthenticationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InventoryAuthenticationError";
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/${path}`, { ...init, cache: "no-store", headers: { "Content-Type": "application/json", ...init?.headers } });
  const data = await response.json().catch(() => ({})) as { error?: string } & T;
  if (response.status === 401) {
    if (typeof window !== "undefined" && !isRedirectingToLogin) {
      isRedirectingToLogin = true;
      window.location.replace("/login");
    }
    throw new InventoryAuthenticationError(data.error || "Oturum açmanız gerekiyor.");
  }
  if (!response.ok) throw new Error(data.error || "Envanter verisi kaydedilemedi.");
  return data;
}
export async function getInventory(): Promise<InventoryData> { return request("inventory"); }
export async function addCategory(name: string): Promise<void> { await request("categories", { method: "POST", body: JSON.stringify({ name }) }); window.dispatchEvent(new Event(CHANGE_EVENT)); }
export async function addMovements(movements: StockMovement[]): Promise<void> { await request("stock-movements", { method: "POST", body: JSON.stringify({ movements }) }); window.dispatchEvent(new Event(CHANGE_EVENT)); }
export async function updateMovement(movement: StockMovement): Promise<void> { await request(`stock-movements/${encodeURIComponent(movement.id)}`, { method: "PUT", body: JSON.stringify(movement) }); window.dispatchEvent(new Event(CHANGE_EVENT)); }
export async function deleteMovement(id: string): Promise<void> { await request(`stock-movements/${encodeURIComponent(id)}`, { method: "DELETE" }); window.dispatchEvent(new Event(CHANGE_EVENT)); }
export async function createScannerPairing(): Promise<ScannerPairing> { return request("scanner-pairings", { method: "POST", body: "{}" }); }
export async function getScannerDevices(): Promise<ScannerDevice[]> { const result = await request<{ devices: ScannerDevice[] }>("scanner-devices"); return result.devices; }
export async function revokeScannerDevice(id: string): Promise<void> { await request(`scanner-devices/${encodeURIComponent(id)}`, { method: "DELETE" }); }
export function subscribeInventory(listener: () => void) { window.addEventListener(CHANGE_EVENT, listener); return () => window.removeEventListener(CHANGE_EVENT, listener); }

const legacyKeys = ["samas-erp-categories", "samas-erp-stock-movements"];
function validMovement(value: unknown): value is StockMovement {
  if (!value || typeof value !== "object") return false;
  const m = value as Record<string, unknown>;
  return typeof m.id === "string" && typeof m.productId === "string" && (m.type === "in" || m.type === "out") && typeof m.quantity === "number" && Number.isFinite(m.quantity) && m.quantity > 0 && typeof m.occurredAt === "string" && typeof m.note === "string";
}
async function importLegacyInventory(): Promise<boolean> {
  try {
    const categories = JSON.parse(localStorage.getItem(legacyKeys[0]) || "[]");
    const movements = JSON.parse(localStorage.getItem(legacyKeys[1]) || "[]");
    const cleanCategories = Array.isArray(categories) ? categories.filter((v): v is string => typeof v === "string") : [];
    const cleanMovements = Array.isArray(movements) ? movements.filter(validMovement) : [];
    if (cleanCategories.length || cleanMovements.length) await request("inventory/import-local", { method: "POST", body: JSON.stringify({ categories: cleanCategories, movements: cleanMovements }) });
    legacyKeys.forEach((key) => localStorage.removeItem(key));
    return true;
  } catch { return false; /* Keep legacy records until Cloudflare confirms the import. */ }
}
let importPromise: Promise<void> | null = null;
export async function ensureLegacyInventoryImported() {
  if (!importPromise) importPromise = importLegacyInventory().then((success) => { if (!success) importPromise = null; });
  return importPromise;
}
