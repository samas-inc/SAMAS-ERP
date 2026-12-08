import { useCallback, useEffect, useState } from "react";
import { getInventory, ensureLegacyInventoryImported, subscribeInventory } from "./inventory-service";
import { StockMovement } from "./types";

export function useInventory() {
  const [categories, setCategories] = useState<string[]>([]);
  const [movements, setMovements] = useState<StockMovement[]>([]);
  const refresh = useCallback(async () => {
    await ensureLegacyInventoryImported();
    const data = await getInventory();
    setCategories(data.categories);
    setMovements(data.movements);
  }, []);
  useEffect(() => {
    let active = true;
    const load = () => { void refresh().catch((error: unknown) => { if (active) console.error("Inventory sync failed", error); }); };
    load();
    const timer = window.setInterval(load, 10_000);
    window.addEventListener("focus", load);
    const unsubscribe = subscribeInventory(load);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("focus", load); unsubscribe(); };
  }, [refresh]);
  return { categories, movements, refresh };
}

export function useStockMovements() { return useInventory().movements; }
export function useCategories() { return useInventory().categories; }
