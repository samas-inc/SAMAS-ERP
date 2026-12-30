"use client";

import {
  Archive,
  ArrowDownToLine,
  ArrowUpRight,
  Boxes,
  ChartNoAxesCombined,
  ChevronDown,
  ClipboardList,
  Download,
  ImagePlus,
  LayoutGrid,
  LayoutDashboard,
  List,
  Package,
  Plus,
  Printer,
  Search,
  ShoppingBag,
  Tags,
  X,
} from "lucide-react";
import Link from "next/link";
import Image from "next/image";
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatCurrency, Product } from "@/lib/products";
import { BarcodeLabel, barcodeValue } from "@/features/inventory/barcode";
import { buildLoonaWorkbook } from "@/features/loona/xlsx";
import { addCategory as addCategoryRequest, addMovements, deleteMovement as deleteMovementRequest, updateMovement } from "@/features/inventory/inventory-service";
import { archiveProductRequest, getErrorMessage, priceToInput, requestProducts, saveProductRequest, toProductInput } from "@/features/inventory/product-service";
import { prepareProductImage, uploadProductImage } from "@/features/inventory/product-images";
import { StockMovementModal } from "@/features/inventory/stock-movement-modal";
import { StockAdjustmentModal } from "@/features/inventory/stock-adjustment-modal";
import { ModalBackdrop } from "@/features/inventory/modal-backdrop";
import { StockStatusPage } from "@/features/inventory/stock-status-page";
import { formatStockTotals, getStockLevels, getStockStatusLabel, StockLevel } from "@/features/inventory/stock-levels";
import { InstallAppButton } from "@/features/pwa/install-app-button";
import { useInventory } from "@/features/inventory/use-inventory-storage";
import { useCurrentPage } from "@/features/inventory/use-current-page";
import { BulkMovementLine, ProductDraft, StockMovement } from "@/features/inventory/types";
import { LoonaApp } from "@/features/loona/loona-app";
import { MarketplaceMappingPage, MarketplaceOverview, type Marketplace } from "@/features/inventory/marketplace-mapping-page";

function normalizeBarcodeScan(value: string) {
  return value.trim().replace(/^\*|\*$/g, "").toUpperCase().replace(/^(IN|OUT)\*/, "$1-");
}

const movementQuantityFormatter = new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 3 });
type MovementPeriod = "all" | "day" | "week" | "month" | "year";

const movementPeriodOptions: { value: MovementPeriod; label: string }[] = [
  { value: "all", label: "Tümü" },
  { value: "day", label: "Günlük" },
  { value: "week", label: "Haftalık" },
  { value: "month", label: "Aylık" },
  { value: "year", label: "Yıllık" },
];

function getMovementPeriodRange(period: MovementPeriod, currentDate: Date) {
  if (period === "all") return null;

  const start = new Date(currentDate.getFullYear(), currentDate.getMonth(), currentDate.getDate());
  if (period === "week") start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
  else if (period === "month") start.setDate(1);
  else if (period === "year") start.setMonth(0, 1);

  const end = new Date(start);
  if (period === "day") end.setDate(end.getDate() + 1);
  else if (period === "week") end.setDate(end.getDate() + 7);
  else if (period === "month") end.setMonth(end.getMonth() + 1, 1);
  else end.setFullYear(end.getFullYear() + 1, 0, 1);

  return { start, end };
}

function ProductThumbnail({ imageUrl, className }: { imageUrl: string | null; className: string }) {
  return <span className={`product-thumbnail ${className}`} aria-hidden="true">
    <span className="product-thumbnail-fallback"><Package size={15} /></span>
    {imageUrl && <img src={imageUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
  </span>;
}

export default function ProductCatalog() {
  const [selectedStore, setSelectedStore] = useState<Marketplace>("trendyol");
  const [currentPage, setCurrentPage] = useCurrentPage();
  const [isSidebarExpanded, setIsSidebarExpanded] = useState(false);
  const [products, setProducts] = useState<Product[]>([]);
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("Tüm kategoriler");
  const [categorySearch, setCategorySearch] = useState("");
  const [productView, setProductView] = useState<"table" | "cards">("table");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");
  const [mailNotice, setMailNotice] = useState<{ subject: string; from: string } | null>(null);
  const mailNoticeTimer = useRef<number | null>(null);
  const [scanFeedback, setScanFeedback] = useState<{ message: string; kind: "success" | "error" } | null>(null);
  const scanFeedbackTimer = useRef<number | null>(null);
  const scanQueue = useRef<Promise<void>>(Promise.resolve());
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [viewingProduct, setViewingProduct] = useState<Product | null>(null);
  const [skuPreview, setSkuPreview] = useState("");
  const [namePreview, setNamePreview] = useState("");
  const [imagePreview, setImagePreview] = useState("");
  const [imageError, setImageError] = useState("");
  const { categories: customCategories, movements: stockMovements } = useInventory();
  const [categoryPreview, setCategoryPreview] = useState("");
  const [isAddingCategory, setIsAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");
  const [movementMode, setMovementMode] = useState<"in" | "out" | "bulk" | "edit" | null>(null);
  const [movementPeriod, setMovementPeriod] = useState<MovementPeriod>("day");
  const [movementPeriodRange, setMovementPeriodRange] = useState<{ start: Date; end: Date } | null>(null);
  const [reportPeriod, setReportPeriod] = useState<MovementPeriod>("month");
  const [reportPeriodRange, setReportPeriodRange] = useState<{ start: Date; end: Date } | null>(null);
  const [editingMovementId, setEditingMovementId] = useState("");
  const [movementProductId, setMovementProductId] = useState("");
  const [movementType, setMovementType] = useState<"in" | "out">("in");
  const [movementQuantity, setMovementQuantity] = useState("1");
  const [movementDate, setMovementDate] = useState("");
  const [movementNote, setMovementNote] = useState("");
  const [bulkLines, setBulkLines] = useState<BulkMovementLine[]>([]);
  const [movementError, setMovementError] = useState("");
  const [isSavingMovement, setIsSavingMovement] = useState(false);
  const movementSaveInFlight = useRef(false);
  const [isDeletingMovement, setIsDeletingMovement] = useState(false);
  const [adjustingStock, setAdjustingStock] = useState<StockLevel | null>(null);
  const [stockTargetQuantity, setStockTargetQuantity] = useState("");
  const [productStockQuantity, setProductStockQuantity] = useState("0");
  const [stockAdjustmentError, setStockAdjustmentError] = useState("");
  const [isCreating, setIsCreating] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPreparingImage, setIsPreparingImage] = useState(false);
  const [productToArchive, setProductToArchive] = useState<Product | null>(null);
  const [isArchivingProduct, setIsArchivingProduct] = useState(false);
  const hasOpenModalRef = useRef(false);
  hasOpenModalRef.current = Boolean(isCreating || editingProduct || viewingProduct || movementMode || adjustingStock || productToArchive);

  useEffect(() => {
    setMovementPeriodRange(getMovementPeriodRange("day", new Date()));
    setReportPeriodRange(getMovementPeriodRange("month", new Date()));
  }, []);

  const showScanFeedback = useCallback((message: string, kind: "success" | "error") => {
    setScanFeedback({ message, kind });
    if (scanFeedbackTimer.current !== null) window.clearTimeout(scanFeedbackTimer.current);
    scanFeedbackTimer.current = window.setTimeout(() => setScanFeedback(null), 5000);
  }, []);

  const recordBarcodeScan = useCallback((rawCode: string) => {
    const code = normalizeBarcodeScan(rawCode);
    const type = code.startsWith("IN-") ? "in" : code.startsWith("OUT-") ? "out" : null;
    if (!type) return;

    if (isLoading) {
      showScanFeedback("Ürünler yükleniyor. Barkodu tekrar okutun.", "error");
      return;
    }

    const prefix = type === "in" ? "IN" : "OUT";
    const product = products.find((candidate) => barcodeValue(prefix, candidate.sku) === code);
    if (!product) {
      showScanFeedback(`Barkodla eşleşen ürün bulunamadı: ${code}`, "error");
      return;
    }

    scanQueue.current = scanQueue.current.then(async () => {
      try {
        await addMovements([{
          id: crypto.randomUUID(),
          productId: product.id,
          type,
          quantity: 1,
          occurredAt: new Date().toISOString(),
          note: "Barkod okutma",
        }]);
        showScanFeedback(`${product.name}: 1 birim stok ${type === "in" ? "girişi" : "çıkışı"} kaydedildi.`, "success");
      } catch (scanError) {
        showScanFeedback(getErrorMessage(scanError), "error");
      }
    });
  }, [isLoading, products, showScanFeedback]);

  useEffect(() => {
    try { ["samas-erp-current-page", "samas-erp-product-view", "samas-erp-product-view-desktop", "samas-erp-product-view-mobile"].forEach((key) => window.localStorage.removeItem(key)); } catch { /* Local storage is optional. */ }
    const mobileQuery = window.matchMedia("(max-width: 680px)");
    const syncProductView = () => setProductView(mobileQuery.matches ? "cards" : "table");
    syncProductView();
    mobileQuery.addEventListener("change", syncProductView);

    requestProducts()
      .then((loadedProducts) => {
        setProducts(loadedProducts);
      })
      .catch((requestError: unknown) => {
        setError(getErrorMessage(requestError));
      })
      .finally(() => setIsLoading(false));
    return () => mobileQuery.removeEventListener("change", syncProductView);
  }, []);

  useEffect(() => {
    if (isCreating || editingProduct || viewingProduct || movementMode || adjustingStock || productToArchive) return;

    let code = "";
    let lastCharacterAt = 0;
    let scanTimeout: number | null = null;
    function clearScan() {
      code = "";
      lastCharacterAt = 0;
      if (scanTimeout !== null) window.clearTimeout(scanTimeout);
      scanTimeout = null;
    }
    function finishScan() {
      const scannedCode = normalizeBarcodeScan(code);
      clearScan();
      if (scannedCode.startsWith("IN-") || scannedCode.startsWith("OUT-")) recordBarcodeScan(scannedCode);
    }
    function handleScannerKey(event: KeyboardEvent) {
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable || target.closest("input, textarea, select, [contenteditable='true']"))) {
        clearScan();
        return;
      }
      if (event.ctrlKey || event.altKey || event.metaKey) {
        clearScan();
        return;
      }

      const now = Date.now();
      if (lastCharacterAt !== 0 && now - lastCharacterAt > 1000) clearScan();
      lastCharacterAt = now;

      if (event.key === "Enter" || event.key === "Tab") {
        const normalizedCode = normalizeBarcodeScan(code);
        if (normalizedCode.startsWith("IN-") || normalizedCode.startsWith("OUT-")) {
          event.preventDefault();
        }
        finishScan();
        return;
      }
      if (event.key.length === 1 && /^[\x20-\x7E]$/.test(event.key) && code.length < 128) {
        code += event.key;
        const normalizedCode = normalizeBarcodeScan(code);
        if (normalizedCode.startsWith("IN-") || normalizedCode.startsWith("OUT-")) {
          if (scanTimeout !== null) window.clearTimeout(scanTimeout);
          scanTimeout = window.setTimeout(finishScan, 500);
        }
      }
    }

    window.addEventListener("keydown", handleScannerKey);
    return () => {
      window.removeEventListener("keydown", handleScannerKey);
      clearScan();
    };
  }, [adjustingStock, editingProduct, isCreating, movementMode, productToArchive, recordBarcodeScan, viewingProduct]);

  useEffect(() => () => {
    if (scanFeedbackTimer.current !== null) window.clearTimeout(scanFeedbackTimer.current);
  }, []);

  useEffect(() => {
    let active = true;
    let initialized = false;
    let lastUid = 0;
    try { lastUid = Number(window.localStorage.getItem("samas-mail-last-uid") || 0); } catch { /* Storage may be disabled. */ }
    const checkMailbox = async () => {
      try {
        const response = await fetch("/api/email/notifications", { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json() as { messages?: { uid: number; subject: string; from: string }[] };
        if (!active) return;
        if (!data.messages?.length) { initialized = true; return; }
        const newestUid = Math.max(...data.messages.map((message) => message.uid));
        if (initialized && newestUid > lastUid) {
          const incoming = data.messages.filter((message) => message.uid > lastUid).sort((a, b) => a.uid - b.uid);
          const latest = incoming.at(-1);
          if (latest) {
            setMailNotice({ subject: latest.subject, from: latest.from });
            if (mailNoticeTimer.current !== null) window.clearTimeout(mailNoticeTimer.current);
            mailNoticeTimer.current = window.setTimeout(() => setMailNotice(null), 10_000);
          }
        }
        lastUid = Math.max(lastUid, newestUid);
        initialized = true;
        try { window.localStorage.setItem("samas-mail-last-uid", String(lastUid)); } catch { /* The in-memory cursor still works. */ }
      } catch { /* A temporary mailbox or network issue is retried on the next poll. */ }
    };
    void checkMailbox();
    const timer = window.setInterval(checkMailbox, 30_000);
    return () => { active = false; window.clearInterval(timer); if (mailNoticeTimer.current !== null) window.clearTimeout(mailNoticeTimer.current); };
  }, []);

  useEffect(() => {
    if (process.env.NODE_ENV === "development") return;
    const checkVersion = async () => {
      if (document.visibilityState !== "visible" || hasOpenModalRef.current) return;
      try {
        const response = await fetch(`/api/version?t=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) return;
        const data = await response.json() as { version?: string };
        const current = process.env.NEXT_PUBLIC_APP_VERSION;
        if (current && current !== "development" && data.version && data.version !== current) window.location.reload();
      } catch { /* The current screen stays available while offline. */ }
    };
    const timer = window.setInterval(checkVersion, 30_000);
    window.addEventListener("focus", checkVersion);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", checkVersion); };
  }, []);

  function changeProductView(view: "table" | "cards") {
    const mobile = window.matchMedia("(max-width: 680px)").matches;
    if (mobile) {
      setProductView("cards");
      return;
    }
    setProductView(view);
  }

  const categories = useMemo(
    () => [...new Set([...products.map((product) => product.category).filter(Boolean), ...customCategories])],
    [customCategories, products],
  );
  const filteredCategories = useMemo(() => {
    const query = categorySearch.trim().toLocaleLowerCase("tr-TR");
    return categories.filter((category) => category.toLocaleLowerCase("tr-TR").includes(query));
  }, [categories, categorySearch]);
  const filteredProducts = useMemo(() => {
    const query = search.trim().toLocaleLowerCase("tr-TR");

    return products.filter((product) => {
      const matchesCategory =
        categoryFilter === "Tüm kategoriler" ||
        product.category === categoryFilter;
      const matchesQuery =
        !query ||
        [product.name, product.sku, product.category]
          .join(" ")
          .toLocaleLowerCase("tr-TR")
          .includes(query);

      return matchesCategory && matchesQuery;
    });
  }, [categoryFilter, products, search]);
  const filteredStockLevels = useMemo(
    () => getStockLevels(filteredProducts, stockMovements).sort(
      (a, b) => b.quantity - a.quantity || a.product.name.localeCompare(b.product.name, "tr"),
    ),
    [filteredProducts, stockMovements],
  );
  const totalStock = useMemo(
    () => formatStockTotals(getStockLevels(products, stockMovements)),
    [products, stockMovements],
  );
  const viewingProductStock = viewingProduct
    ? getStockLevels([viewingProduct], stockMovements)[0]
    : null;
  const categoryCount = categories.length;
  const categorizedProductCount = products.filter((product) => product.category.trim()).length;
  const uncategorizedProductCount = products.length - categorizedProductCount;
  const configuredPrices = products.filter((product) => product.salePriceCents !== null);
  const reportMovements = useMemo(() => {
    if (!reportPeriodRange) return stockMovements;
    return stockMovements.filter((movement) => {
      const occurredAt = new Date(movement.occurredAt);
      return !Number.isNaN(occurredAt.getTime()) && occurredAt >= reportPeriodRange.start && occurredAt < reportPeriodRange.end;
    });
  }, [reportPeriodRange, stockMovements]);
  const reportStockLevels = useMemo(() => getStockLevels(products, stockMovements), [products, stockMovements]);
  const reportStockQuantity = reportStockLevels.reduce((sum, level) => sum + Math.max(0, level.quantity), 0);
  const reportCriticalCount = reportStockLevels.filter((level) => level.status !== "normal").length;
  const reportStockValue = reportStockLevels.reduce((sum, level) => sum + Math.max(0, level.quantity) * (level.product.salePriceCents ?? 0), 0);
  const reportFlow = reportMovements.reduce((totals, movement) => {
    if (movement.type === "in") totals.inbound += movement.quantity;
    else totals.outbound += movement.quantity;
    return totals;
  }, { inbound: 0, outbound: 0 });
  const reportTopProducts = useMemo(() => {
    const totals = new Map<string, { product: Product; inbound: number; outbound: number }>();
    for (const movement of reportMovements) {
      const product = products.find((item) => item.id === movement.productId);
      if (!product) continue;
      const total = totals.get(product.id) ?? { product, inbound: 0, outbound: 0 };
      if (movement.type === "in") total.inbound += movement.quantity;
      else total.outbound += movement.quantity;
      totals.set(product.id, total);
    }
    return [...totals.values()];
  }, [products, reportMovements]);
  const reportCategoryLevels = categories.map((category) => {
    const levels = reportStockLevels.filter((level) => level.product.category === category);
    const quantity = levels.reduce((sum, level) => sum + Math.max(0, level.quantity), 0);
    return { category, products: levels.length, quantity, share: reportStockQuantity ? quantity / reportStockQuantity * 100 : 0 };
  }).sort((a, b) => b.quantity - a.quantity || a.category.localeCompare(b.category, "tr"));
  const reportPeriodLabel = { all: "T\u00fcm zamanlar", day: "Bug\u00fcn", week: "Bu hafta", month: "Bu ay", year: "Bu y\u0131l" }[reportPeriod];
  const periodMovements = useMemo(() => {
    const range = movementPeriodRange;
    if (!range) return stockMovements;
    return stockMovements.filter((movement) => {
      const occurredAt = new Date(movement.occurredAt);
      return !Number.isNaN(occurredAt.getTime()) && occurredAt >= range.start && occurredAt < range.end;
    });
  }, [movementPeriodRange, stockMovements]);
  const inboundMovementCount = periodMovements.filter((movement) => movement.type === "in").length;
  const outboundMovementCount = periodMovements.filter((movement) => movement.type === "out").length;
  const movementBalancesAfter = useMemo(() => {
    const balances = new Map<string, number>();
    const balancesAfter = new Map<string, number>();
    const chronologicalMovements = [...stockMovements].sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));
    for (const movement of chronologicalMovements) {
      const currentBalance = balances.get(movement.productId) ?? 0;
      const updatedBalance = currentBalance + (movement.type === "in" ? movement.quantity : -movement.quantity);
      balances.set(movement.productId, updatedBalance);
      balancesAfter.set(movement.id, updatedBalance);
    }
    return balancesAfter;
  }, [stockMovements]);
  const productMovementTotals = useMemo(() => {
    const productsById = new Map(products.map((product) => [product.id, product]));
    const totalsByProduct = new Map<string, { productId: string; name: string; imageUrl: string | null; unit: string; inbound: number; outbound: number }>();
    for (const movement of periodMovements) {
      const product = productsById.get(movement.productId);
      const total = totalsByProduct.get(movement.productId) ?? {
        productId: movement.productId,
        name: product?.name ?? "Arşivlenmiş ürün",
        imageUrl: product?.imageUrl ?? null,
        unit: product?.unit ?? "",
        inbound: 0,
        outbound: 0,
      };
      if (movement.type === "in") total.inbound += movement.quantity;
      else total.outbound += movement.quantity;
      totalsByProduct.set(movement.productId, total);
    }
    return [...totalsByProduct.values()];
  }, [periodMovements, products]);
  const inboundProductTotals = productMovementTotals
    .filter((total) => total.inbound > 0)
    .sort((a, b) => b.inbound - a.inbound || a.name.localeCompare(b.name, "tr"));
  const outboundProductTotals = productMovementTotals
    .filter((total) => total.outbound > 0)
    .sort((a, b) => b.outbound - a.outbound || a.name.localeCompare(b.name, "tr"));
  const totalMovementQuantity = productMovementTotals.reduce((sum, total) => sum + total.inbound + total.outbound, 0);
  const inboundQuantityTotal = inboundProductTotals.reduce((sum, total) => sum + total.inbound, 0);
  const outboundQuantityTotal = outboundProductTotals.reduce((sum, total) => sum + total.outbound, 0);
  const catalogValue = products.reduce((total, product) => total + (product.salePriceCents ?? 0), 0);
  const pageTitles = {
    overview: ["GENEL BAKIŞ", "Genel bakış", "Envanterinin güncel görünümü."],
    products: ["ENVANTER", "Ürün kartları", "Envanterindeki ürünleri oluştur ve yönet."],
    categories: ["ENVANTER", "Kategoriler", "Ürün kategorilerini oluştur ve düzenle."],
    movements: ["ENVANTER", "Stok hareketleri", ""],
    stock: ["ENVANTER", "Stok durumu", ""],
    reports: ["ANALİZ", "Raporlar", "Ürün kataloğundaki mevcut verilerin özeti."],
    marketplaces: ["PAZARYERLERİ", "Sipariş eşleştirme", "Trendyol, Hepsiburada, Shopify ve ikas siparişlerini stok hareketlerine bağla."],
    loona: ["LOONA", "Loona", ""],
  } as const;

  async function addCategory() {
    const name = newCategoryName.trim();
    if (!name) {
      setCategoryError("Kategori adı boş olamaz.");
      return;
    }
    if (categories.some((category) => category.toLocaleLowerCase("tr-TR") === name.toLocaleLowerCase("tr-TR"))) {
      setCategoryError("Bu kategori zaten mevcut.");
      return;
    }
    try {
      await addCategoryRequest(name);
      setCategoryPreview(name);
      setNewCategoryName("");
      setCategoryError("");
      setIsAddingCategory(false);
    } catch (error) { setCategoryError(getErrorMessage(error)); }
  }

  function localDateTimeValue(date = new Date()) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
  }

  function downloadMovementSummary(period: "all" | "week" | "month" | "year") {
    const range = period === "all" ? null : getMovementPeriodRange(period, new Date());
    const totals = new Map<string, { inbound: number; outbound: number }>();
    for (const movement of stockMovements) {
      const occurredAt = new Date(movement.occurredAt);
      if (Number.isNaN(occurredAt.getTime()) || (range && (occurredAt < range.start || occurredAt >= range.end))) continue;
      const current = totals.get(movement.productId) ?? { inbound: 0, outbound: 0 };
      if (movement.type === "in") current.inbound += movement.quantity;
      else current.outbound += movement.quantity;
      totals.set(movement.productId, current);
    }
    const rows: (string | number)[][] = [["\u00dcr\u00fcn ad\u0131", "Giri\u015f miktar\u0131", "\u00c7\u0131k\u0131\u015f miktar\u0131"]];
    for (const product of [...products].sort((a, b) => a.name.localeCompare(b.name, "tr"))) {
      const total = totals.get(product.id);
      if (total) rows.push([product.name, total.inbound, total.outbound]);
    }
    const workbook = buildLoonaWorkbook([{ name: "Hareket \u00d6zeti", rows }]);
    const url = URL.createObjectURL(workbook);
    const anchor = document.createElement("a");
    const suffix = { all: "Tum-Zamanlar", week: "Haftalik", month: "Aylik", year: "Yillik" }[period];
    anchor.href = url;
    anchor.download = `stok-hareketleri-${suffix}-${localDateTimeValue().slice(0, 10)}.xlsx`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  function openMovementForm(mode: "in" | "out" | "bulk") {
    setMovementError("");
    setEditingMovementId("");
    setMovementProductId(products[0]?.id ?? "");
    setMovementType(mode === "out" ? "out" : "in");
    setMovementQuantity("1");
    setMovementDate(localDateTimeValue());
    setMovementNote("");
    setBulkLines([{ productId: products[0]?.id ?? "", type: mode === "out" ? "out" : "in", quantity: "1" }]);
    setMovementMode(mode);
  }

  function editMovement(movement: StockMovement) {
    setMovementError("");
    setEditingMovementId(movement.id);
    setMovementProductId(movement.productId);
    setMovementType(movement.type);
    setMovementQuantity(String(movement.quantity));
    setMovementDate(localDateTimeValue(new Date(movement.occurredAt)));
    setMovementNote(movement.note);
    setMovementMode("edit");
  }

  async function saveMovements(next: StockMovement[], edit = false) {
    if (movementSaveInFlight.current) return;
    movementSaveInFlight.current = true;
    setIsSavingMovement(true);
    try {
      if (edit) await updateMovement(next[0]);
      else await addMovements(next);
      setMovementMode(null);
      setEditingMovementId("");
      setMovementError("");
    } catch (error) { setMovementError(getErrorMessage(error)); }
    finally { movementSaveInFlight.current = false; setIsSavingMovement(false); }
  }

  async function deleteEditingMovement() {
    if (!editingMovementId || isDeletingMovement) return;
    setIsDeletingMovement(true);
    setMovementError("");
    try {
      await deleteMovementRequest(editingMovementId);
      setMovementMode(null);
      setEditingMovementId("");
      setMovementError("");
    } catch (error) {
      setMovementError(getErrorMessage(error));
    } finally {
      setIsDeletingMovement(false);
    }
  }

  function openStockAdjustment(level: StockLevel) {
    setAdjustingStock(level);
    setStockTargetQuantity(String(level.quantity));
    setStockAdjustmentError("");
  }

  async function submitStockAdjustment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = Number(stockTargetQuantity);
    if (!Number.isFinite(target) || target < 0) {
      setStockAdjustmentError("Sıfır veya daha büyük geçerli bir miktar girin.");
      return;
    }
    if (!adjustingStock) return;

    const difference = target - adjustingStock.quantity;
    if (difference !== 0) {
      const movement: StockMovement = {
        id: crypto.randomUUID(),
        productId: adjustingStock.product.id,
        type: difference > 0 ? "in" : "out",
        quantity: Math.abs(difference),
        occurredAt: new Date().toISOString(),
        note: `Stok düzeltme · ${adjustingStock.quantity} → ${target}`,
      };
      try { await addMovements([movement]); } catch (error) { setStockAdjustmentError(getErrorMessage(error)); return; }
    }
    setAdjustingStock(null);
  }

  function openProductEditor(product: Product) {
    setError("");
    setNotice("");
    setEditingProduct(product);
    setSkuPreview(product.sku);
    setNamePreview(product.name);
    setImagePreview(product.imageUrl ?? "");
    setImageError("");
    setCategoryPreview(product.category);
    const quantity = getStockLevels(products, stockMovements).find((level) => level.product.id === product.id)?.quantity ?? 0;
    setProductStockQuantity(String(quantity));
  }

  async function submitMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!movementDate || !Number.isFinite(new Date(movementDate).getTime())) {
      setMovementError("Geçerli bir tarih ve saat seçin.");
      return;
    }
    const occurredAt = new Date(movementDate).toISOString();
    if (movementMode === "bulk") {
      const invalidLine = bulkLines.find((line) => !line.productId || !Number.isFinite(Number(line.quantity)) || Number(line.quantity) <= 0);
      if (invalidLine || bulkLines.length === 0) {
        setMovementError("Her satır için ürün ve sıfırdan büyük miktar girin.");
        return;
      }
      const created = bulkLines.map((line) => ({ id: crypto.randomUUID(), productId: line.productId, type: line.type, quantity: Number(line.quantity), occurredAt, note: movementNote.trim() }));
      await saveMovements(created);
      return;
    }
    const quantity = Number(movementQuantity);
    if (!movementProductId || !Number.isFinite(quantity) || quantity <= 0) {
      setMovementError("Ürün seçin ve sıfırdan büyük bir miktar girin.");
      return;
    }
    const movement: StockMovement = { id: editingMovementId || crypto.randomUUID(), productId: movementProductId, type: movementType, quantity, occurredAt, note: movementNote.trim() };
    await saveMovements([movement], movementMode === "edit");
  }

  async function saveProduct(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    const draft: ProductDraft = {
      sku: String(formData.get("sku") ?? ""),
      name: String(formData.get("name") ?? ""),
      category: String(formData.get("category") ?? ""),
      unit: String(formData.get("unit") ?? ""),
      costPrice: String(formData.get("costPrice") ?? ""),
      salePrice: String(formData.get("salePrice") ?? ""),
      minimumStock: String(formData.get("minimumStock") ?? "0"),
      notes: editingProduct?.notes ?? "",
    };
    const input = { ...toProductInput(draft), imageUrl: editingProduct?.imageUrl ?? null };
    const targetStock = editingProduct ? Number(formData.get("productStockQuantity")) : null;

    if (!input.sku || !input.name || !input.unit) {
      setFormError("Stok kodu, ürün adı ve birim zorunludur.");
      return;
    }

    if (
      [input.costPriceCents, input.salePriceCents, input.minimumStock].some(
        (value) => value !== null && (!Number.isFinite(value) || value < 0),
      )
    ) {
      setFormError("Fiyat ve minimum stok değerleri sıfır veya daha büyük olmalıdır.");
      return;
    }
    if (targetStock !== null && (!Number.isFinite(targetStock) || targetStock < 0)) {
      setFormError("Stok miktarı sıfır veya daha büyük geçerli bir sayı olmalıdır.");
      return;
    }

    setIsSaving(true);
    setFormError("");
    setNotice("");

    try {
      const isEditing = editingProduct !== null;
      let savedProduct = await saveProductRequest(editingProduct?.id ?? null, input);
      if (imagePreview.startsWith("data:image/webp;base64,")) {
        try {
          const imageUrl = await uploadProductImage(savedProduct.id, imagePreview);
          savedProduct = await saveProductRequest(savedProduct.id, { ...input, imageUrl });
        } catch (imageUploadError) {
          setProducts((current) => editingProduct
            ? current.map((product) => product.id === savedProduct.id ? savedProduct : product)
            : [savedProduct, ...current]);
          setEditingProduct(savedProduct);
          setIsCreating(false);
          throw imageUploadError;
        }
      }

      if (editingProduct && targetStock !== null) {
        const currentStock = getStockLevels(products, stockMovements).find((level) => level.product.id === editingProduct.id)?.quantity ?? 0;
        const difference = targetStock - currentStock;
        if (difference !== 0) {
          const movement: StockMovement = {
            id: crypto.randomUUID(),
            productId: savedProduct.id,
            type: difference > 0 ? "in" : "out",
            quantity: Math.abs(difference),
            occurredAt: new Date().toISOString(),
            note: "Ürün kartından stok düzeltme",
          };
          await addMovements([movement]);
        }
      }

      setProducts((current) =>
        isEditing
          ? current.map((product) =>
              product.id === savedProduct.id ? savedProduct : product,
            )
          : [savedProduct, ...current],
      );
      setIsCreating(false);
      setEditingProduct(null);
      setNotice(isEditing ? "Ürün kartı güncellendi." : "Ürün kartı oluşturuldu.");
    } catch (requestError) {
      setFormError(getErrorMessage(requestError));
    } finally {
      setIsSaving(false);
    }
  }

  async function archiveProduct() {
    if (!productToArchive || isArchivingProduct) return;
    const product = productToArchive;
    setIsArchivingProduct(true);
    setError("");
    setNotice("");

    try {
      await archiveProductRequest(product.id);

      setProducts((current) =>
        current.filter((currentProduct) => currentProduct.id !== product.id),
      );
      setProductToArchive(null);
      setNotice("Ürün kartı arşivlendi.");
    } catch (requestError) {
      setError(getErrorMessage(requestError));
      setProductToArchive(null);
    } finally {
      setIsArchivingProduct(false);
    }
  }

  const closeForm = () => {
    setIsCreating(false);
    setEditingProduct(null);
    setSkuPreview("");
    setNamePreview("");
    setCategoryPreview("");
    setImagePreview("");
    setImageError("");
    setFormError("");
  };

  return (
    <main className={`app-shell ${isCreating || editingProduct || viewingProduct || movementMode || adjustingStock || productToArchive ? "modal-open" : ""}`}>
      <aside
        className={`sidebar ${isSidebarExpanded ? "is-expanded" : ""}`}
        onMouseEnter={() => setIsSidebarExpanded(true)}
        onMouseLeave={() => setIsSidebarExpanded(false)}
        onFocusCapture={() => setIsSidebarExpanded(true)}
      >
        <Link className="brand" href="/" aria-label="Samas ERP ana sayfa">
          <Image className="brand-logo" src="/yildizsamas.png" alt="Samas" width={3670} height={1239} priority />
        </Link>

        <nav className="side-nav" aria-label="Ana menü">
          <a className={`nav-link ${currentPage === "overview" ? "active" : ""}`} href="#overview" title="Genel bakış" onClick={() => { setCurrentPage("overview"); setIsSidebarExpanded(false); }} aria-current={currentPage === "overview" ? "page" : undefined}>
            <LayoutDashboard size={18} /> <span>Genel</span>
          </a>
          <a className={`nav-link ${currentPage === "products" ? "active" : ""}`} href="#products" title="Ürün kartları" onClick={() => { setCurrentPage("products"); setIsSidebarExpanded(false); }} aria-current={currentPage === "products" ? "page" : undefined}>
            <Package size={18} /> <span>Ürün</span>
          </a>
          <a className={`nav-link ${currentPage === "stock" ? "active" : ""}`} href="#stock" title="Stok durumu" onClick={() => { setCurrentPage("stock"); setIsSidebarExpanded(false); }} aria-current={currentPage === "stock" ? "page" : undefined}>
            <Boxes size={18} /> <span>Stok</span>
          </a>
          <a className={`nav-link ${currentPage === "movements" ? "active" : ""}`} href="#movements" title="Stok hareketleri" onClick={() => { setCurrentPage("movements"); setIsSidebarExpanded(false); }} aria-current={currentPage === "movements" ? "page" : undefined}>
            <ArrowDownToLine size={18} /> <span>Hareket</span>
          </a>
          <a className={`nav-link ${currentPage === "categories" ? "active" : ""}`} href="#categories" title="Kategoriler" onClick={() => { setCurrentPage("categories"); setIsSidebarExpanded(false); }} aria-current={currentPage === "categories" ? "page" : undefined}>
            <Tags size={18} /> <span>Kategori</span>
          </a>
          <a className={`nav-link ${currentPage === "reports" ? "active" : ""}`} href="#reports" title="Raporlar" onClick={() => { setCurrentPage("reports"); setIsSidebarExpanded(false); }} aria-current={currentPage === "reports" ? "page" : undefined}>
            <ChartNoAxesCombined size={18} /> <span>Rapor</span>
          </a>
          <a className={`nav-link ${currentPage === "marketplaces" ? "active" : ""}`} href="#marketplaces" title="Pazaryeri siparişleri" onClick={() => { setCurrentPage("marketplaces"); setIsSidebarExpanded(false); }} aria-current={currentPage === "marketplaces" ? "page" : undefined}>
            <ShoppingBag size={18} /> <span>Pazaryeri</span>
          </a>
          <a className={`nav-link loona-nav-link ${currentPage === "loona" ? "active" : ""}`} href="#loona" title="Loona" onClick={() => { setCurrentPage("loona"); setIsSidebarExpanded(false); }} aria-current={currentPage === "loona" ? "page" : undefined}>
            <img className="loona-nav-logo" src="/loona-logo.png" alt="" width={1160} height={403} /> <span>Loona</span>
          </a>
        </nav>
        <InstallAppButton />
      </aside>

      <section className="main-panel">
        {mailNotice && <div className="scanner-feedback success" role="status" aria-live="polite"><strong>Yeni e-posta</strong>: {mailNotice.from} — {mailNotice.subject}<button type="button" aria-label="Bildirimi kapat" onClick={() => setMailNotice(null)}>×</button></div>}
        {scanFeedback && <div className={`scanner-feedback ${scanFeedback.kind}`} role={scanFeedback.kind === "error" ? "alert" : "status"}>{scanFeedback.message}</div>}
        <div className="page-content" id={currentPage}>
          <div className={`page-heading ${currentPage === "loona" ? "loona-page-heading" : ""}`}>
            <div>
              <div className="eyebrow">{pageTitles[currentPage][0]}</div>
              <h1>{pageTitles[currentPage][1]}</h1>
              {pageTitles[currentPage][2] && <p>{pageTitles[currentPage][2]}</p>}
            </div>
            {currentPage === "movements" && <details className="movement-export-menu">
              <summary><Download size={15} /><span>Excel indir</span><ChevronDown size={14} /></summary>
              <div className="movement-export-menu-options">
                {([ ["week", "Haftal\u0131k"], ["month", "Ayl\u0131k"], ["year", "Y\u0131ll\u0131k"], ["all", "T\u00fcm zamanlar"] ] as const).map(([period, label]) => <button key={period} type="button" onClick={(event) => { downloadMovementSummary(period); event.currentTarget.closest("details")?.removeAttribute("open"); }}><span>{label} hareketler</span><Download size={13} /></button>)}
              </div>
            </details>}
            {(currentPage === "products" || currentPage === "categories") && <button
              className="primary-button"
              onClick={() => {
                if (currentPage === "categories") {
                  setIsAddingCategory(true);
                  setCategoryError("");
                  return;
                }
                setError("");
                setNotice("");
                setFormError("");
                setEditingProduct(null);
                setSkuPreview("");
                setNamePreview("");
                setImagePreview("");
                setImageError("");
                setCategoryPreview("");
                setIsCreating(true);
              }}
            >
              <Plus size={17} strokeWidth={2.4} /> {currentPage === "categories" ? "Yeni kategori" : "Ürün ekle"}
            </button>}
          </div>

          {currentPage === "loona" && <LoonaApp />}
          {currentPage === "marketplaces" && <MarketplaceMappingPage initial={selectedStore} />}

          {currentPage === "overview" && <>
            <section className="summary-grid overview-summary-grid" aria-label="Envanter özeti">
              <article className="summary-card"><span className="summary-icon"><Package size={18} /></span><span>Aktif ürün</span><strong>{isLoading ? "—" : products.length}</strong><small>Katalogdaki ürün kartları</small></article>
              <article className="summary-card"><span className="summary-icon blue"><Boxes size={18} /></span><span>Toplam stok</span><strong className="summary-stock-total">{isLoading ? "—" : totalStock}</strong><small>Birim bazında mevcut miktar</small></article>
              <article className="summary-card"><span className="summary-icon blue"><Boxes size={18} /></span><span>Kategori</span><strong>{isLoading ? "—" : categoryCount}</strong><small>Tanımlı ürün grubu</small></article>
              <article className="summary-card"><span className="summary-icon green"><ArrowUpRight size={18} /></span><span>Satış fiyatı tanımlı</span><strong>{isLoading ? "—" : configuredPrices.length}</strong><small>Fiyatı girilmiş ürün</small></article>
              <article className="summary-card"><span className="summary-icon amber"><ChartNoAxesCombined size={18} /></span><span>Birim fiyat toplamı</span><strong>{isLoading ? "—" : formatCurrency(catalogValue)}</strong><small>Adetlerle çarpılmamış katalog tutarı</small></article>
            </section>
            <MarketplaceOverview onSelect={name => { setSelectedStore(name); setCurrentPage("marketplaces"); }} />
          </>}

          {currentPage === "categories" && <>
            <section className="summary-grid category-summary-grid" aria-label="Kategori özeti">
              <article className="summary-card"><span className="summary-icon"><Tags size={17} /></span><span>Toplam kategori</span><strong>{isLoading ? "—" : categoryCount}</strong><small>Tanımlı ürün grupları</small></article>
              <article className="summary-card"><span className="summary-icon blue"><Package size={17} /></span><span>Kategorili ürün</span><strong>{isLoading ? "—" : categorizedProductCount}</strong><small>Bir kategoriye atanmış ürünler</small></article>
              <article className="summary-card"><span className="summary-icon amber"><Boxes size={17} /></span><span>Kategorisiz ürün</span><strong>{isLoading ? "—" : uncategorizedProductCount}</strong><small>Kategori ataması bekleyenler</small></article>
            </section>
            <section className="catalog-panel category-page-panel">
              <div className="catalog-heading category-page-heading">
                <div><h2>Kategori listesi <span className="table-count">{categories.length}</span></h2><p>Kategori kartını seçerek o gruptaki ürünleri görüntüleyin.</p></div>
                <label className="search-field category-search-field"><Search size={15} /><input aria-label="Kategorilerde ara" value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} placeholder="Kategori ara..." /></label>
              </div>
              {isAddingCategory && <div className="category-create-row"><label className="form-field"><span>Yeni kategori adı</span><input autoFocus maxLength={80} value={newCategoryName} onChange={(event) => { setNewCategoryName(event.target.value); setCategoryError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCategory(); } }} placeholder="Örn. Elektronik" /></label><button type="button" className="primary-button" onClick={addCategory}><Plus size={15} /> Ekle</button><button type="button" className="secondary-button" onClick={() => { setIsAddingCategory(false); setCategoryError(""); }}>Vazgeç</button>{categoryError && <span className="category-form-error" role="alert">{categoryError}</span>}</div>}
              {categories.length ? filteredCategories.length ? <div className="category-card-grid">{filteredCategories.map((category) => {
                const categoryProducts = products.filter((product) => product.category === category);
                const productCount = categoryProducts.length;
                const categoryStock = formatStockTotals(getStockLevels(categoryProducts, stockMovements));
                const productShare = products.length ? Math.round((productCount / products.length) * 100) : 0;
                return <a className="category-card" key={category} href="#products" onClick={() => setCategoryFilter(category)} aria-label={`${category} kategorisindeki ${productCount} ürünü görüntüle. Toplam stok: ${categoryStock}`}>
                  <div className="category-card-top">
                    <div className="category-card-identity"><span className="category-card-icon"><Tags size={16} /></span><div className="category-card-heading"><strong>{category}</strong><span className="category-product-count">{productCount} ürün</span></div></div>
                    <span className="category-stock-total" title={categoryStock}>Stok: {categoryStock}</span>
                  </div>
                  <div className="category-card-preview" aria-hidden="true">
                    {categoryProducts.slice(0, 3).map((product) => <ProductThumbnail key={product.id} imageUrl={product.imageUrl} className="category-product-preview" />)}
                    {productCount > 3 && <span className="category-card-preview-more">+{productCount - 3}</span>}
                  </div>
                  <span className="category-card-progress" aria-hidden="true"><span style={{ width: `${productShare}%` }} /></span>
                  <span className="category-card-action">Ürünleri görüntüle <ArrowUpRight size={14} /></span>
                </a>;
              })}</div> : <div className="overview-empty">“{categorySearch}” ile eşleşen kategori bulunamadı.<button type="button" className="text-button" onClick={() => setCategorySearch("")}>Aramayı temizle</button></div> : <div className="overview-empty">Henüz kategori yok. İlk kategorinizi oluşturarak başlayın.</div>}
            </section>
          </>}

          {currentPage === "movements" && <>
            <section className="movement-overview-panel" aria-label="Stok hareketi özeti">
              <div className="movement-overview-heading">
                <div><h2>Hareket özeti</h2><p>Seçilen döneme göre hareketler</p></div>
                <div className="movement-period-filter" role="group" aria-label="Hareket dönemi">
                  {movementPeriodOptions.map((option) => <button
                    key={option.value}
                    type="button"
                    className={`movement-period-option${movementPeriod === option.value ? " active" : ""}`}
                    aria-pressed={movementPeriod === option.value}
                    onClick={() => {
                      setMovementPeriod(option.value);
                      setMovementPeriodRange(getMovementPeriodRange(option.value, new Date()));
                    }}
                  >{option.label}</button>)}
                </div>
              </div>
              <div className="movement-summary-grid" role="group" aria-label="Hareket, ürün ve adet toplamları">
                <article className="movement-stat-card"><span className="movement-stat-icon violet"><ClipboardList size={15} /></span><div className="movement-stat-copy"><span>Toplam hareket</span><strong>{productMovementTotals.length} ürün · {movementQuantityFormatter.format(totalMovementQuantity)} adet</strong><small>{periodMovements.length} hareket kaydı</small></div></article>
                <article className="movement-stat-card"><span className="movement-stat-icon green"><ArrowDownToLine size={15} /></span><div className="movement-stat-copy"><span>Giriş</span><strong>{inboundProductTotals.length} ürün · {movementQuantityFormatter.format(inboundQuantityTotal)} adet</strong><small>{inboundMovementCount} hareket kaydı</small></div></article>
                <article className="movement-stat-card"><span className="movement-stat-icon coral"><ArrowUpRight size={15} /></span><div className="movement-stat-copy"><span>Çıkış</span><strong>{outboundProductTotals.length} ürün · {movementQuantityFormatter.format(outboundQuantityTotal)} adet</strong><small>{outboundMovementCount} hareket kaydı</small></div></article>
              </div>
              <div className="movement-product-summary-grid" role="group" aria-label="Ürün bazlı giriş ve çıkış miktarları">
                <article className="movement-product-summary-card inbound">
                  <div className="movement-product-summary-heading"><span className="movement-stat-icon green"><ArrowDownToLine size={15} /></span><h3>Giriş yapılan ürünler</h3></div>
                  {inboundProductTotals.length ? <ul className="movement-product-summary-list">{inboundProductTotals.map((total) => <li key={total.productId}><ProductThumbnail imageUrl={total.imageUrl} className="movement-product-summary-thumbnail" /><span className="movement-product-summary-name" title={total.name}>{total.name}</span><strong>{movementQuantityFormatter.format(total.inbound)}{total.unit ? ` ${total.unit}` : ""}</strong></li>)}</ul> : <p className="movement-product-summary-empty">{movementPeriod === "all" ? "Henüz giriş hareketi yok." : "Bu dönemde giriş hareketi yok."}</p>}
                </article>
                <article className="movement-product-summary-card outbound">
                  <div className="movement-product-summary-heading"><span className="movement-stat-icon coral"><ArrowUpRight size={15} /></span><h3>Çıkış yapılan ürünler</h3></div>
                  {outboundProductTotals.length ? <ul className="movement-product-summary-list">{outboundProductTotals.map((total) => <li key={total.productId}><ProductThumbnail imageUrl={total.imageUrl} className="movement-product-summary-thumbnail" /><span className="movement-product-summary-name" title={total.name}>{total.name}</span><strong>{movementQuantityFormatter.format(total.outbound)}{total.unit ? ` ${total.unit}` : ""}</strong></li>)}</ul> : <p className="movement-product-summary-empty">{movementPeriod === "all" ? "Henüz çıkış hareketi yok." : "Bu dönemde çıkış hareketi yok."}</p>}
                </article>
              </div>
            </section>
            <section className="movement-action-grid" aria-label="Yeni stok hareketi">
              <button className="movement-action-card inbound" onClick={() => openMovementForm("in")} disabled={!products.length}><span className="movement-action-icon"><ArrowDownToLine size={19} /></span><strong>Giriş</strong></button>
              <button className="movement-action-card outbound" onClick={() => openMovementForm("out")} disabled={!products.length}><span className="movement-action-icon"><ArrowUpRight size={19} /></span><strong>Çıkış</strong></button>
              <button className="movement-action-card bulk" onClick={() => openMovementForm("bulk")} disabled={!products.length}><span className="movement-action-icon"><Boxes size={19} /></span><strong>Toplu hareket</strong></button>
            </section>
            <section className="catalog-panel movement-page-panel">
            <div className="catalog-heading"><div><h2>Hareket geçmişi <span className="table-count">{periodMovements.length}</span></h2></div></div>
            {periodMovements.length ? <div className="table-scroll"><table className="product-table movement-table"><thead><tr><th>TARİH</th><th>ÜRÜN</th><th>İŞLEM</th><th>MİKTAR</th><th>AÇIKLAMA</th><th><span className="sr-only">İşlemler</span></th></tr></thead><tbody>{[...periodMovements].sort((a, b) => b.occurredAt.localeCompare(a.occurredAt)).map((movement) => {
              const product = products.find((item) => item.id === movement.productId);
              const unitLabel = product?.unit ? ` ${product.unit}` : "";
              const balanceAfter = movementBalancesAfter.get(movement.id) ?? 0;
              return <tr key={movement.id} className={`movement-history-row ${movement.type}`}>
                <td data-label="Tarih">{new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date(movement.occurredAt))}</td>
                <td data-label="Ürün"><div className="movement-product-cell"><ProductThumbnail imageUrl={product?.imageUrl ?? null} className="movement-history-thumbnail" /><strong>{product?.name ?? "Arşivlenmiş ürün"}</strong></div></td>
                <td data-label="İşlem"><span className={`movement-badge ${movement.type}`}>{movement.type === "in" ? "Giriş" : "Çıkış"}</span></td>
                <td data-label="Miktar"><div className="movement-quantity-cell"><strong>{movementQuantityFormatter.format(movement.quantity)}{unitLabel}</strong><span>Kalan stok: {movementQuantityFormatter.format(balanceAfter)}{unitLabel}</span></div></td>
                <td className="movement-note-cell" data-label="Açıklama">{movement.note || <span className="muted-cell">—</span>}</td>
                <td data-label="İşlemler"><button className="row-action" onClick={() => editMovement(movement)}>Düzenle</button></td>
              </tr>;
            })}</tbody></table></div> : stockMovements.length ? <div className="overview-empty"><strong>Bu dönemde stok hareketi yok.</strong></div> : <div className="overview-empty"><strong>Henüz stok hareketi yok</strong><button className="text-button" onClick={() => openMovementForm("in")} disabled={!products.length}><Plus size={14} /> İlk hareketi ekle</button></div>}
            </section>
          </>}

          {currentPage === "stock" && <StockStatusPage
            products={products}
            movements={stockMovements}
            isLoading={isLoading}
            onAdjust={openStockAdjustment}
          />}

          {currentPage === "reports" && <>
            <section className="report-toolbar">
              <div><span>Rapor dönemi</span><strong>{reportPeriodLabel}</strong></div>
              <label><span className="sr-only">Rapor dönemi seç</span><select value={reportPeriod} onChange={(event) => { const value = event.target.value as MovementPeriod; setReportPeriod(value); setReportPeriodRange(getMovementPeriodRange(value, new Date())); }}>
                {[{ value: "all", label: "Tümü" }, { value: "day", label: "Günlük" }, { value: "week", label: "Haftalık" }, { value: "month", label: "Aylık" }, { value: "year", label: "Yıllık" }].map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select><ChevronDown size={15} /></label>
            </section>
            <section className="report-flow-grid">
              <article className="catalog-panel report-flow-card inbound"><div><span className="summary-icon green"><ArrowDownToLine size={16} /></span><div><h2>Stok girişi</h2><small>{reportPeriodLabel} &#183; {reportMovements.filter((movement) => movement.type === "in").length} işlem</small></div></div><strong>{movementQuantityFormatter.format(reportFlow.inbound)}</strong><small>birim giriş</small></article>
              <article className="catalog-panel report-flow-card outbound"><div><span className="summary-icon amber"><ArrowUpRight size={16} /></span><div><h2>Stok çıkışı</h2><small>{reportPeriodLabel} &#183; {reportMovements.filter((movement) => movement.type === "out").length} işlem</small></div></div><strong>{movementQuantityFormatter.format(reportFlow.outbound)}</strong><small>birim çıkış</small></article>
            </section>
            <section className="summary-grid report-grid inventory-report-kpis">
              <article className="summary-card"><span>Ürün çeşidi</span><strong>{isLoading ? "—" : products.length}</strong><small>Aktif ürün kartı</small></article>
              <article className="summary-card"><span>Toplam stok</span><strong>{isLoading ? "—" : movementQuantityFormatter.format(reportStockQuantity)}</strong><small>Mevcut stoktaki toplam miktar</small></article>
              <article className="summary-card"><span>Kritik / tükenen</span><strong>{isLoading ? "—" : reportCriticalCount}</strong><small>Minimum seviyenin altındaki ürün</small></article>
              <article className="summary-card"><span>Stok satış değeri</span><strong>{isLoading ? "—" : formatCurrency(reportStockValue)}</strong><small>Tanımlı satış fiyatlarıyla yaklaşık değer</small></article>
            </section>
            <section className="report-top-products">
              {[{ type: "inbound" as const, title: "En çok stok girişi", icon: <ArrowDownToLine size={16} />, metric: "inbound" as const }, { type: "outbound" as const, title: "En çok stok çıkışı", icon: <ArrowUpRight size={16} />, metric: "outbound" as const }].map((group) => {
                const rows = [...reportTopProducts].filter((item) => item[group.metric] > 0).sort((a, b) => b[group.metric] - a[group.metric]).slice(0, 5);
                const max = Math.max(1, ...rows.map((item) => item[group.metric]));
                return <article className="catalog-panel report-top-card" key={group.type}><div className="catalog-heading"><div className="report-top-title">{group.icon}<h2>{group.title}</h2></div><small>{reportPeriodLabel}</small></div>{rows.length ? <div className="report-top-list">{rows.map(({ product, ...totals }, index) => <div className="report-top-row" key={product.id}><span>{index + 1}</span><ProductThumbnail imageUrl={product.imageUrl} className="movement-history-thumbnail" /><div><strong>{product.name}</strong><i><b style={{ width: `${totals[group.metric] / max * 100}%` }} /></i></div><strong>{movementQuantityFormatter.format(totals[group.metric])} {product.unit}</strong></div>)}</div> : <div className="overview-empty">Bu dönemde stok hareketi bulunmuyor.</div>}</article>;
              })}
            </section>
            <section className="report-detail-grid">
              <article className="catalog-panel"><div className="catalog-heading"><div><h2>Kategori bazında stok</h2><p>Stok miktarı en yüksek kategoriler</p></div></div>{reportCategoryLevels.length ? <div className="category-report">{reportCategoryLevels.map((item) => <div className="category-report-row" key={item.category}>
                <div className="category-report-summary">
                  <div className="category-report-label"><strong>{item.category}</strong><span>{item.products} ürün</span></div>
                  <strong className="category-report-quantity">{movementQuantityFormatter.format(item.quantity)}<small>stok</small></strong>
                </div>
                <div className="category-report-track" role="progressbar" aria-label={`${item.category} stok payı`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(item.share)}><span style={{ width: `${Math.min(100, Math.max(0, item.share))}%` }} /></div>
              </div>)}</div> : <div className="overview-empty">Henüz kategori raporu oluşturacak veri yok.</div>}</article>
              <article className="catalog-panel"><div className="catalog-heading"><div><h2>Stok uyarıları</h2><p>Minimum stok seviyesine göre</p></div><span className="table-count">{reportCriticalCount}</span></div>{reportStockLevels.filter((level) => level.status !== "normal").length ? <div className="report-stock-alerts">{reportStockLevels.filter((level) => level.status !== "normal").sort((a, b) => a.quantity - b.quantity).map(({ product, quantity, status }) => <div className="report-stock-alert" key={product.id}><ProductThumbnail imageUrl={product.imageUrl} className="movement-history-thumbnail" /><div><strong>{product.name}</strong><small>{status === "out" ? "Stokta yok" : `Kritik seviye \u00b7 minimum ${movementQuantityFormatter.format(product.minimumStock)} ${product.unit}`}</small></div><b>{movementQuantityFormatter.format(quantity)} {product.unit}</b></div>)}</div> : <div className="overview-empty report-stock-ok">Tüm ürünler minimum stok seviyesinin üzerinde.</div>}</article>
            </section>
          </>}

          {currentPage === "products" && <section className="catalog-panel">
            <div className="catalog-heading">
              <div>
                <h2>Ürün listesi <span className="table-count">{products.length}</span></h2>
              </div>
            </div>

            <div className="table-toolbar">
              <label className="search-field">
                <Search size={17} />
                <input
                  type="search"
                  placeholder="Ürün adı veya stok kodu ara..."
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  aria-label="Ürünlerde ara"
                />
                {search && (
                  <button type="button" className="clear-search" onClick={() => setSearch("")} aria-label="Aramayı temizle">
                    <X size={15} />
                  </button>
                )}
              </label>
              <label className="category-select">
                <span>Kategori:</span>
                <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)}>
                  <option>Tüm kategoriler</option>
                  {categories.map((category) => <option key={category}>{category}</option>)}
                </select>
                <ChevronDown size={15} />
              </label>
              <div className="product-view-switch" role="group" aria-label="Ürün görünümü">
                <button type="button" className={productView === "table" ? "active" : ""} onClick={() => changeProductView("table")} aria-pressed={productView === "table"} aria-label="Liste görünümü" title="Liste görünümü">
                  <List size={15} /><span>Liste</span>
                </button>
                <button type="button" className={productView === "cards" ? "active" : ""} onClick={() => changeProductView("cards")} aria-pressed={productView === "cards"} aria-label="Görselli kart görünümü" title="Görselli kart görünümü">
                  <LayoutGrid size={15} /><span>Kartlar</span>
                </button>
              </div>
            </div>

            {(error || notice) && (
              <div className={`feedback-banner ${error ? "error" : "success"}`} role={error ? "alert" : "status"}>
                <span>{error || notice}</span>
                {error && (
                  <span className="feedback-hint">
                    API bağlantısını ve Cloudflare D1 kurulumunu kontrol edin.
                  </span>
                )}
                <button className="feedback-close" onClick={() => { setError(""); setNotice(""); }} aria-label="Bildirimi kapat">
                  <X size={15} />
                </button>
              </div>
            )}

            {isLoading ? <div className="product-view-state">Ürünler yükleniyor...</div> : filteredProducts.length === 0 ? (
              <div className="empty-state product-empty-state">
                <span className="empty-icon"><Package size={21} /></span>
                <strong>{products.length === 0 ? "Henüz ürün kartı yok" : "Aramanızla eşleşen ürün bulunamadı"}</strong>
                <span>{products.length === 0 ? "İlk ürün kartınızı oluşturarak başlayın." : "Farklı bir arama veya kategori deneyin."}</span>
                {products.length === 0 && <button className="text-button" onClick={() => { setSkuPreview(""); setNamePreview(""); setImagePreview(""); setImageError(""); setIsCreating(true); }}><Plus size={15} /> İlk ürünü ekle</button>}
              </div>
            ) : productView === "table" ? <div className="table-scroll">
              <table className="product-table">
                <thead>
                  <tr>
                    <th>ÜRÜN</th>
                    <th>STOK KODU</th>
                    <th>KATEGORİ</th>
                    <th>BİRİM</th>
                    <th>ALIŞ FİYATI</th>
                    <th>SATIŞ FİYATI</th>
                    <th>MIN. STOK</th>
                    <th><span className="sr-only">İşlemler</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filteredStockLevels.map(({ product, quantity, status }) => (
                      <tr key={product.id}>
                        <td data-label="Ürün">
                          <div className="product-name-cell">
                            <span className="product-avatar">
                              <span className="product-avatar-fallback" aria-hidden="true">{product.name.trim().charAt(0).toLocaleUpperCase("tr-TR")}</span>
                              {product.imageUrl && <img src={product.imageUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
                            </span>
                            <span className="product-name-details">
                              <strong>{product.name}</strong>
                              <span className="product-stock-summary">
                                <span>{quantity} {product.unit}</span>
                                <span className={`stock-status-badge ${status}`}>{getStockStatusLabel(status)}</span>
                              </span>
                            </span>
                          </div>
                        </td>
                        <td data-label="Stok kodu"><span className="sku-code">{product.sku}</span></td>
                        <td data-label="Kategori">{product.category || <span className="muted-cell">—</span>}</td>
                        <td data-label="Birim">{product.unit}</td>
                        <td data-label="Alış fiyatı">{formatCurrency(product.costPriceCents)}</td>
                        <td data-label="Satış fiyatı">{formatCurrency(product.salePriceCents)}</td>
                        <td data-label="Min. stok"><span>{product.minimumStock} <span className="muted-cell">{product.unit}</span></span></td>
                        <td data-label="İşlemler">
                          <div className="row-actions">
                            <button className="row-action" onClick={() => openProductEditor(product)} aria-label={`${product.name} ürününü düzenle`}>
                              Düzenle
                            </button>
                            <button className="archive-action" onClick={() => setProductToArchive(product)} aria-label={`${product.name} ürününü arşivle`}>
                              <Archive size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div> : <div className="product-card-grid">
              {filteredStockLevels.map(({ product, quantity, status }) => (
                <article className="visual-product-card" key={product.id}>
                  <div
                    className="visual-product-detail-trigger"
                    role="button"
                    tabIndex={0}
                    aria-label={`${product.name} ürün detaylarını görüntüle`}
                    aria-haspopup="dialog"
                    onClick={() => setViewingProduct(product)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        setViewingProduct(product);
                      }
                    }}
                  >
                    <div className="visual-product-image">
                      <span className="visual-product-image-fallback" aria-hidden="true">{product.name.trim().charAt(0).toLocaleUpperCase("tr-TR") || <Package size={28} />}</span>
                      {product.imageUrl && <img src={product.imageUrl} alt="" loading="lazy" decoding="async" onError={(event) => { event.currentTarget.style.display = "none"; }} />}
                    </div>
                    <div className="visual-product-content">
                      <div className="visual-product-heading">
                        <div><h3 title={product.name}>{product.name}</h3></div>
                        <span className={`stock-status-badge ${status}`}>{getStockStatusLabel(status)}</span>
                      </div>
                      <div className="visual-product-meta"><strong className="visual-product-stock">{quantity} {product.unit} stokta</strong></div>
                    </div>
                  </div>
                  <div className="visual-product-actions">
                    <button className="row-action" onClick={() => openProductEditor(product)} aria-label={`${product.name} ürününü düzenle`}>Düzenle</button>
                    <button className="archive-action" onClick={() => setProductToArchive(product)} aria-label={`${product.name} ürününü arşivle`}><Archive size={15} /></button>
                  </div>
                </article>
              ))}
            </div>}

            <div className="table-footer">
              <span>{filteredProducts.length} üründen {filteredProducts.length} tanesi gösteriliyor</span>
            </div>
          </section>}
        </div>
      </section>

      {viewingProduct && (
        <ModalBackdrop onClose={() => setViewingProduct(null)}>
          <section className="product-modal product-detail-modal" role="dialog" aria-modal="true" aria-labelledby="product-details-title">
            <div className="modal-header">
              <div>
                <span className="modal-icon">
                  {viewingProduct.imageUrl
                    ? <img src={viewingProduct.imageUrl} alt="" />
                    : <Package size={19} />}
                </span>
                <div>
                  <h2 id="product-details-title">{viewingProduct.name}</h2>
                  <p>Ürün detayları</p>
                </div>
              </div>
              <button className="icon-button" onClick={() => setViewingProduct(null)} aria-label="Pencereyi kapat"><X size={19} /></button>
            </div>
            <div className="product-detail-content">
              <div className="product-detail-image">
                {viewingProduct.imageUrl
                  ? <img src={viewingProduct.imageUrl} alt={viewingProduct.name} />
                  : <Package size={42} aria-hidden="true" />}
              </div>
              <div className="product-detail-grid">
                <div className="product-detail-field product-detail-sku"><span>Stok kodu</span><strong>{viewingProduct.sku}</strong></div>
                <div className="product-detail-field"><span>Kategori</span><strong>{viewingProduct.category || "Kategorisiz"}</strong></div>
                <div className="product-detail-field"><span>Stok miktarı</span><strong>{viewingProductStock?.quantity ?? 0} {viewingProduct.unit}</strong></div>
                <div className="product-detail-field"><span>Stok durumu</span><strong>{getStockStatusLabel(viewingProductStock?.status ?? "out")}</strong></div>
                <div className="product-detail-field"><span>Minimum stok seviyesi</span><strong>{viewingProduct.minimumStock} {viewingProduct.unit}</strong></div>
                <div className="product-detail-field"><span>Alış fiyatı</span><strong>{formatCurrency(viewingProduct.costPriceCents)}</strong></div>
                <div className="product-detail-field"><span>Satış fiyatı</span><strong>{formatCurrency(viewingProduct.salePriceCents)}</strong></div>
                {viewingProduct.notes && <div className="product-detail-field product-detail-notes"><span>Açıklama</span><strong>{viewingProduct.notes}</strong></div>}
              </div>
            </div>
          </section>
        </ModalBackdrop>
      )}
      {(isCreating || editingProduct) && (
        <ModalBackdrop onClose={closeForm}>
          <section className="product-modal" role="dialog" aria-modal="true" aria-labelledby="product-modal-title">
            <div className="modal-header">
              <div>
                <span className="modal-icon">
                  {imagePreview ? <img src={imagePreview} alt="" /> : <Package size={19} />}
                </span>
                <div>
                  <h2 id="product-modal-title">{editingProduct ? "Ürün kartını düzenle" : "Yeni ürün kartı"}</h2>
                </div>
              </div>
              <button className="icon-button" onClick={closeForm} aria-label="Pencereyi kapat"><X size={19} /></button>
            </div>
            {formError && <div className="modal-error" role="alert">{formError}</div>}
            <form className="product-form" onSubmit={saveProduct}>
              <div className="form-grid">
                <div className="full-width image-upload-field">
                  <span>Ürün görseli</span>
                  <div className="image-upload-control">
                    {imagePreview ? <img className="image-upload-preview" src={imagePreview} alt="Seçilen ürün görseli" /> : <span className="image-upload-placeholder"><ImagePlus size={22} /></span>}
                    <div className="image-upload-actions">
                      <label className="secondary-button" htmlFor="product-image-upload">{imagePreview ? "Görseli değiştir" : "Görsel seç"}</label>
                      <input id="product-image-upload" type="file" accept="image/*" onChange={(event) => {
                        const file = event.currentTarget.files?.[0];
                        if (!file) return;
                        setImageError("");
                        setIsPreparingImage(true);
                        void prepareProductImage(file)
                          .then((dataUrl) => { setImagePreview(dataUrl); setImageError(""); })
                          .catch((uploadError: unknown) => setImageError(getErrorMessage(uploadError)))
                          .finally(() => setIsPreparingImage(false));
                      }} />
                      <small>GitHub’a kaydedilir · en fazla 5 MB</small>
                      {imageError && <small className="image-error" role="alert">{imageError}</small>}
                    </div>
                  </div>
                </div>
                <label className="form-field">
                  <span>Ürün adı <i>*</i></span>
                  <input name="name" required maxLength={120} placeholder="Örn. Endüstriyel rulman" value={namePreview} onChange={(event) => setNamePreview(event.target.value)} autoFocus />
                </label>
                <label className="form-field">
                  <span>Stok kodu <i>*</i></span>
                  <input name="sku" required maxLength={64} placeholder="Örn. RUL-6204" value={skuPreview} onChange={(event) => setSkuPreview(event.target.value)} />
                </label>
                <label className="form-field">
                  <span>Kategori</span>
                  <select name="category" value={categoryPreview} onChange={(event) => setCategoryPreview(event.target.value)}>
                    <option value="">Kategori seçin</option>
                    {categories.map((category) => <option key={category} value={category}>{category}</option>)}
                  </select>
                  <button type="button" className="text-button category-add-button" onClick={() => { setIsAddingCategory(true); setCategoryError(""); }}><Plus size={13} /> Yeni kategori tanımla</button>
                  {isAddingCategory && <div className="category-inline-create"><input aria-label="Yeni kategori adı" maxLength={80} value={newCategoryName} onChange={(event) => { setNewCategoryName(event.target.value); setCategoryError(""); }} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); addCategory(); } }} placeholder="Kategori adı" /><button type="button" className="secondary-button" onClick={addCategory}>Ekle</button>{categoryError && <small className="category-form-error" role="alert">{categoryError}</small>}</div>}
                </label>
                <label className="form-field">
                  <span>Birim <i>*</i></span>
                  <select name="unit" required defaultValue={editingProduct?.unit ?? "Adet"}>
                    {["Adet", "Kutu", "Paket", "Kg", "Gr", "Litre", "Metre", "Set"].map((unit) => <option key={unit}>{unit}</option>)}
                  </select>
                </label>
                <label className="form-field">
                  <span>Alış fiyatı</span>
                  <div className="input-with-suffix">
                    <input name="costPrice" type="number" min="0" step="0.01" placeholder="0,00" defaultValue={editingProduct ? priceToInput(editingProduct.costPriceCents) : ""} />
                    <span>TRY</span>
                  </div>
                </label>
                <label className="form-field">
                  <span>Satış fiyatı</span>
                  <div className="input-with-suffix">
                    <input name="salePrice" type="number" min="0" step="0.01" placeholder="0,00" defaultValue={editingProduct ? priceToInput(editingProduct.salePriceCents) : ""} />
                    <span>TRY</span>
                  </div>
                </label>
                <label className="form-field">
                  <span>Minimum stok seviyesi</span>
                  <input name="minimumStock" type="number" min="0" step="0.001" defaultValue={editingProduct?.minimumStock ?? 0} />
                  <small>Stok bu eşiğin altına indiğinde uyarı verilecek.</small>
                </label>
                {editingProduct && <label className="form-field">
                  <span>Stok miktarı</span>
                  <input name="productStockQuantity" type="number" min="0" step="0.001" value={productStockQuantity} onChange={(event) => setProductStockQuantity(event.target.value)} />
                  <small>Değişiklik stok hareketlerine eklenir.</small>
                </label>}
                <div className="full-width label-preview-wrap">
                  <div className="label-preview-title"><strong>Tek etiket önizlemesi</strong><span>4 × 6 inç · giriş ve çıkış birlikte</span></div>
                  {skuPreview.trim() ? <div className={`live-print-preview${imagePreview ? " live-print-preview-with-image" : ""}`}><BarcodeLabel sku={skuPreview} productName={namePreview} imageUrl={imagePreview || null} /></div> : <div className="barcode-empty">Stok kodu girildiğinde tek etiket önizlemesi burada görünür.</div>}
                </div>
              </div>
                <div className="form-footer">
                <span><i>*</i> Zorunlu alanlar</span>
                <div>
                  <button type="button" className="secondary-button print-button" disabled={!skuPreview.trim()} onClick={() => window.print()}><Printer size={14} /> Yazdırma önizlemesi</button>
                  <button type="button" className="secondary-button" onClick={closeForm}>Vazgeç</button>
                  <button type="submit" className="primary-button" disabled={isSaving || isPreparingImage}>
                    {isPreparingImage ? "Görsel hazırlanıyor..." : isSaving ? "Kaydediliyor..." : editingProduct ? "Değişiklikleri kaydet" : "Ürün kartı oluştur"}
                  </button>
                </div>
              </div>
            </form>
          </section>
        </ModalBackdrop>
      )}
      {productToArchive && <ModalBackdrop onClose={() => { if (!isArchivingProduct) setProductToArchive(null); }}>
        <section className="product-modal confirmation-modal" role="alertdialog" aria-modal="true" aria-labelledby="archive-product-title" aria-describedby="archive-product-message">
          <div className="modal-header"><div><span className="modal-icon"><Archive size={19} /></span><div><h2 id="archive-product-title">Ürün arşivlensin mi?</h2></div></div><button type="button" className="icon-button" onClick={() => setProductToArchive(null)} disabled={isArchivingProduct} aria-label="Pencereyi kapat"><X size={19} /></button></div>
          <div className="confirmation-content"><p id="archive-product-message"><strong>{productToArchive.name}</strong> ürün kartı arşive taşınacak.</p><div className="form-footer"><div><button type="button" className="secondary-button" onClick={() => setProductToArchive(null)} disabled={isArchivingProduct}>Vazgeç</button><button type="button" className="danger-button" onClick={() => void archiveProduct()} disabled={isArchivingProduct}>{isArchivingProduct ? "Arşivleniyor..." : "Arşivle"}</button></div></div></div>
        </section>
      </ModalBackdrop>}
      {movementMode && <StockMovementModal
        mode={movementMode}
        products={products}
        productId={movementProductId}
        type={movementType}
        quantity={movementQuantity}
        date={movementDate}
        note={movementNote}
        error={movementError}
        isSaving={isSavingMovement}
        isDeleting={isDeletingMovement}
        bulkLines={bulkLines}
        onProductChange={setMovementProductId}
        onTypeChange={setMovementType}
        onQuantityChange={setMovementQuantity}
        onDateChange={setMovementDate}
        onNoteChange={setMovementNote}
        onBulkLinesChange={setBulkLines}
        onSubmit={submitMovement}
        onDelete={() => void deleteEditingMovement()}
        onClose={() => { if (!isDeletingMovement) setMovementMode(null); }}
      />}
      {adjustingStock && <StockAdjustmentModal
        product={adjustingStock.product}
        currentQuantity={adjustingStock.quantity}
        targetQuantity={stockTargetQuantity}
        error={stockAdjustmentError}
        onTargetQuantityChange={setStockTargetQuantity}
        onSubmit={submitStockAdjustment}
        onClose={() => setAdjustingStock(null)}
      />}
      {(isCreating || editingProduct) && skuPreview.trim() && <div className="barcode-print-sheet print-only-sheet" aria-hidden="true">
        <BarcodeLabel sku={skuPreview} productName={namePreview} imageUrl={imagePreview || null} />
      </div>}
    </main>
  );
}
