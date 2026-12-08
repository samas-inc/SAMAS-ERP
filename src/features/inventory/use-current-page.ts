import { useSyncExternalStore } from "react";
import { InventoryPage } from "./types";

const STORAGE_KEY = "samas-erp-current-page";
const CHANGE_EVENT = "samas-erp-page-change";
const PAGES: InventoryPage[] = ["overview", "products", "stock", "movements", "categories", "reports"];

function subscribe(onChange: () => void) {
  const onStorage = (event: StorageEvent) => { if (event.key === STORAGE_KEY || event.key === null) onChange(); };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function getSnapshot(): InventoryPage {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return PAGES.includes(saved as InventoryPage) ? saved as InventoryPage : "products";
  } catch { return "products"; }
}

function getServerSnapshot(): InventoryPage { return "products"; }

export function useCurrentPage() {
  const currentPage = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  function setCurrentPage(page: InventoryPage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, page);
      window.dispatchEvent(new Event(CHANGE_EVENT));
    } catch { /* The current page remains usable for this render. */ }
  }
  return [currentPage, setCurrentPage] as const;
}
