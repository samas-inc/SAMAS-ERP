import { useSyncExternalStore } from "react";
import { InventoryPage } from "./types";

const CHANGE_EVENT = "samas-erp-page-change";
const PAGES: InventoryPage[] = ["overview", "products", "stock", "categories", "movements", "reports", "marketplaces", "loona"];
function readPage(): InventoryPage {
  const hash = window.location.hash.slice(1);
  return PAGES.includes(hash as InventoryPage) ? hash as InventoryPage : "products";
}
function subscribe(listener: () => void) {
  window.addEventListener("hashchange", listener);
  window.addEventListener(CHANGE_EVENT, listener);
  return () => { window.removeEventListener("hashchange", listener); window.removeEventListener(CHANGE_EVENT, listener); };
}
export function useCurrentPage() {
  const page = useSyncExternalStore<InventoryPage>(subscribe, readPage, () => "products");
  function setCurrentPage(nextPage: InventoryPage) {
    if (!PAGES.includes(nextPage)) return;
    if (window.location.hash !== `#${nextPage}`) window.history.replaceState(null, "", `#${nextPage}`);
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return [page, setCurrentPage] as const;
}
