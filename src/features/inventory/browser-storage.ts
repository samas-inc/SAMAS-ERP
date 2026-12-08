import { StockMovement } from "./types";

const MOVEMENTS_KEY = "samas-erp-stock-movements";
const CATEGORIES_KEY = "samas-erp-categories";

function isStockMovement(value: unknown): value is StockMovement {
  if (!value || typeof value !== "object") return false;
  const movement = value as Record<string, unknown>;
  return typeof movement.id === "string" && typeof movement.productId === "string" &&
    (movement.type === "in" || movement.type === "out") && typeof movement.quantity === "number" &&
    Number.isFinite(movement.quantity) && typeof movement.occurredAt === "string" && typeof movement.note === "string";
}

function parseArray<T>(raw: string | null, validate: (value: unknown) => value is T): T[] {
  try {
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(validate) : [];
  } catch { return []; }
}

export const parseStockMovements = (raw: string | null) => parseArray(raw, isStockMovement);
export const parseCategories = (raw: string | null) => parseArray(raw, (value): value is string => typeof value === "string");
export const readStockMovements = () => { try { return parseStockMovements(window.localStorage.getItem(MOVEMENTS_KEY)); } catch { return []; } };
export const readCategories = () => { try { return parseCategories(window.localStorage.getItem(CATEGORIES_KEY)); } catch { return []; } };

const CHANGE_EVENT = "samas-erp-storage-change";

function subscribe(key: string, onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === key || event.key === null) onChange(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function snapshot(key: string) {
  try { return window.localStorage.getItem(key) ?? "[]"; }
  catch { return "[]"; }
}

function emitChange() { window.dispatchEvent(new Event(CHANGE_EVENT)); }

export const subscribeToMovements = (onChange: () => void) => subscribe(MOVEMENTS_KEY, onChange);
export const subscribeToCategories = (onChange: () => void) => subscribe(CATEGORIES_KEY, onChange);
export const getMovementsSnapshot = () => snapshot(MOVEMENTS_KEY);
export const getCategoriesSnapshot = () => snapshot(CATEGORIES_KEY);
export const getEmptySnapshot = () => "[]";
export function writeStockMovements(movements: StockMovement[]) {
  window.localStorage.setItem(MOVEMENTS_KEY, JSON.stringify(movements));
  emitChange();
}
export function writeCategories(categories: string[]) {
  window.localStorage.setItem(CATEGORIES_KEY, JSON.stringify(categories));
  emitChange();
}
