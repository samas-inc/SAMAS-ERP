import { useMemo, useSyncExternalStore } from "react";
import {
  getCategoriesSnapshot,
  getEmptySnapshot,
  getMovementsSnapshot,
  parseCategories,
  parseStockMovements,
  subscribeToCategories,
  subscribeToMovements,
} from "./browser-storage";

export function useStockMovements() {
  const raw = useSyncExternalStore(subscribeToMovements, getMovementsSnapshot, getEmptySnapshot);
  return useMemo(() => parseStockMovements(raw), [raw]);
}

export function useCategories() {
  const raw = useSyncExternalStore(subscribeToCategories, getCategoriesSnapshot, getEmptySnapshot);
  return useMemo(() => parseCategories(raw), [raw]);
}
