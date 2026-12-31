"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ShoppingBag, Check, Copy, ExternalLink, Eye, Package, Printer, RefreshCw, Trash2, Unplug, Upload, X } from "lucide-react";
import { init as initZplRenderer, zplToBase64MultipleAsync } from "zpl-renderer-js/external";
import { formatCurrency, Product } from "@/lib/products";
import { ModalBackdrop } from "@/features/inventory/modal-backdrop";
import { LOONA_MARKETPLACE_PREFILL_KEY } from "@/features/loona/marketplace-prefill";

export type Marketplace = "trendyol" | "hepsiburada" | "shopify" | "ikas";
type SummaryPeriod = "daily" | "weekly" | "monthly" | "yearly" | "all";
type OrderStatus = "incoming" | "all" | "active" | "archived" | "unpaid" | "awaiting" | "resends" | "historical" | "new" | "processing" | "shipped" | "delivered" | "undelivered" | "cancelled" | "returned" | "refund" | "preparing" | "waiting";
type Mapping = { id: string; marketplace: string; marketplace_sku: string; product_sku: string; product_name: string; product_image_url: string | null };
type OrderLine = {
  order_id?: string;
  eligible?: boolean;
  payment_status?: string;
  package_status?: string;
  archived?: boolean;
  id: string;
  marketplace: string;
  package_id: string;
  order_number: string;
  marketplace_sku: string;
  quantity: number;
  status: string;
  shipped_at: string | null;
  cancelled_at: string | null;
  stock_deducted: number;
  updated_at: string;
  product_sku: string | null;
  product_name: string | null;
  product_image_url: string | null;
  order_date: string | null;
  customer_name: string | null;
  cargo_company: string | null;
  tracking_number: string | null;
  trendyol_cargo_tracking_number?: string | null;
  trendyol_cargo_payer?: string | null;
  tracking_url: string | null;
  barcode: string | null;
  marketplace_product_name: string | null;
  unit_price_cents: number | null;
  discount_cents: number | null;
  package_total_cents: number | null;
  delivery_address: string | null;
  shipment_number: string | null;
};
type ReturnLine = { id: string; claim_id: string; claim_item_id: string; order_package_id: string | null; order_number: string; marketplace_sku: string | null; product_name: string | null; quantity: number; unit_price_cents: number | null; status: string; order_date: string | null; claim_date: string | null; customer_name: string | null; cargo_company: string | null; tracking_number: string | null; tracking_url: string | null; product_id: string | null; product_sku: string | null; erp_product_name: string | null; product_image_url: string | null };
type CatalogProduct = { id: string; marketplace: string; content_id: string; product_main_id: string | null; marketplace_sku: string; seller_stock_code: string | null; barcode: string | null; title: string; image_url: string | null; is_active: number; is_archived: number; quantity: number | null; sale_price_cents: number | null; product_id: string | null; product_sku: string | null; product_name: string | null; product_image_url: string | null };
type Snapshot = {
  marketplace: string;
  mappings: Mapping[];
  products: Pick<Product, "id" | "sku" | "name" | "imageUrl">[];
  unmatched: { marketplace: string; marketplace_sku: string }[];
  orders: OrderLine[];
  catalog: CatalogProduct[];
  catalogSummary: { total: number; active: number; activePackages?: number };
  returns: ReturnLine[];
  sync: { marketplace: string; last_sync_at: string | null; last_error: string | null }[];
};

const empty: Snapshot = { marketplace: "trendyol", mappings: [], products: [], unmatched: [], orders: [], catalog: [], catalogSummary: { total: 0, active: 0 }, returns: [], sync: [] };
let zplRendererReady: ReturnType<typeof initZplRenderer> | null = null;
const marketplaces: Marketplace[] = ["trendyol", "hepsiburada", "shopify", "ikas"];
const marketplaceStatusTabs: Record<Marketplace, { id: OrderStatus; label: string; href?: string }[]> = {
  ikas: [
    { id: "incoming", label: "Yeni siparişler" },
    { id: "all", label: "Tümü" },
    { id: "new", label: "Oluşturuldu" },
    { id: "preparing", label: "Hazırlanıyor" },
    { id: "processing", label: "Gönderildi" },
    { id: "delivered", label: "Teslim Edildi" },
    { id: "cancelled", label: "İptal Edildi" },
    { id: "refund", label: "İade Edildi" },
  ],
  shopify: [
    { id: "incoming", label: "Yeni siparişler" },
    { id: "all", label: "Tümü" },
    { id: "new", label: "Gönderilmedi" },
    { id: "unpaid", label: "Ödenmedi" },
    { id: "active", label: "Açık" },
    { id: "archived", label: "Arşivlendi" },
  ],
  trendyol: [
    { id: "all", label: "Tüm Siparişler" },
    { id: "new", label: "Yeni" },
    { id: "processing", label: "İşleme Alınanlar" },
    { id: "shipped", label: "Taşıma Durumunda" },
    { id: "delivered", label: "Teslim Edilen" },
    { id: "resends", label: "Yeniden Gönderimler", href: "https://partner.trendyol.com/orders/shipment-packages/resends" },
    { id: "awaiting", label: "Askıdaki Siparişler" },
    { id: "cancelled", label: "İptal Edilenler" },
    { id: "returned", label: "İadeler" },
  ],
  hepsiburada: [
    { id: "new", label: "Paketlenecek" },
    { id: "processing", label: "Gönderime hazır" },
    { id: "shipped", label: "Kargoda" },
    { id: "delivered", label: "Teslim edildi" },
    { id: "undelivered", label: "Teslim edilemedi" },
    { id: "waiting", label: "Ödemesi bekleniyor", href: "https://merchant.hepsiburada.com/fulfilment/payment-awaiting" },
    { id: "cancelled", label: "İptal edildi" },
    { id: "returned", label: "İadeler" },
  ],
};
const platformName = (value: string) => value === "ikas" ? "ikas" : value === "shopify" ? "Shopify" : value === "trendyol" ? "Trendyol" : "Hepsiburada";
const normalizedStatus = (status: string): OrderStatus => status === "open" ? "new" : status as OrderStatus;
const paymentLabels: Record<string, string> = {
  PAID: "Ödeme Alındı", WAITING: "Ödeme Bekleniyor", REFUNDED: "Ödeme İade Edildi",
  PARTIALLY_REFUNDED: "Kısmi İade", PARTIALLY_PAID: "Kısmi Ödeme",
};
function displayStatus(order: OrderLine): OrderStatus {
  if (order.marketplace === "ikas") {
    if (order.status === "waiting") return order.package_status === "FULFILLED" ? "processing" : "new";
    if (["historical", "shipped"].includes(order.status)) return "processing";
  }
  return normalizedStatus(order.status);
}
// Fixed start so unshipped orders remain visible across days.
const ikasIncomingStart = Date.parse("2026-12-30T00:00:00+03:00");
function matchesTab(order: OrderLine, tab: OrderStatus) {
  const state = displayStatus(order);
  if (tab === "incoming") {
    const inScope = order.marketplace === "shopify" ||
      (order.marketplace === "ikas" && Date.parse(order.order_date ?? "") >= ikasIncomingStart);
    return inScope
      && order.payment_status === "PAID" && !order.archived && !order.cancelled_at
      && !order.shipped_at && !order.stock_deducted && ["new", "preparing"].includes(order.status);
  }
  if (tab === "all") return order.marketplace !== "trendyol" || ["new", "processing", "shipped", "delivered"].includes(state);
  if (order.marketplace === "shopify") {
    if (tab === "active") return order.archived === false && !order.cancelled_at;
    if (tab === "archived") return order.archived === true;
    if (tab === "unpaid") return ["PENDING", "AUTHORIZED", "PARTIALLY_PAID", "EXPIRED"].includes(order.payment_status ?? "");
    if (tab === "new") return order.package_status ? order.package_status === "UNFULFILLED" : state === "new";
  }
  return state === tab;
}
function orderLabel(order: OrderLine) {
  if (order.marketplace === "shopify") {
    if (order.cancelled_at) return "İptal edildi";
    if (order.package_status === "PARTIALLY_FULFILLED") return "Kısmen gönderildi";
    if (order.package_status === "FULFILLED") return "Gönderildi";
    return matchesTab(order, "new") ? "Gönderilmedi" : order.package_status || "Gönderildi";
  }
  const label = marketplaceStatusTabs[order.marketplace as Marketplace].find(tab => tab.id === displayStatus(order))?.label;
  return order.marketplace === "ikas" && order.payment_status
    ? label + " · " + (paymentLabels[order.payment_status] ?? order.payment_status) : label;
}
function canPrint(order: OrderLine) {
  if (order.marketplace === "ikas" || order.marketplace === "shopify" || !order.package_id) return false;
  if (order.marketplace === "hepsiburada") return order.status === "processing";
  return ["new", "open", "processing"].includes(order.status) &&
    Boolean(order.trendyol_cargo_tracking_number) && order.trendyol_cargo_payer !== "seller";
}
const packageCount = (orders: OrderLine[]) => new Set(orders.map((order) => order.order_id || order.package_id || order.id)).size;
function ActivePackages({ count }: { count?: number }) {
  return <div className="marketplace-active-packages" title="Seçili dönemden bağımsız aktif siparişler">
    <span>Aktif sipariş</span><b>{count ?? "—"}</b>
  </div>;
}
function MarketplaceProductThumb({ src, alt }: { src: string | null; alt: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || src === failedSrc || !/^(https?:\/\/|\/|data:image\/)/i.test(src)) {
    return <span className="marketplace-product-image-empty"><Package size={15} /></span>;
  }
  return <img src={src} alt={alt} loading="lazy" onError={() => setFailedSrc(src)} />;
}
function isInSummaryPeriod(value: string | null, period: SummaryPeriod, year: number, now = new Date()) {
  if (period === "all") return true;
  if (!value) return false;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  if (period === "yearly") return date.getFullYear() === year;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "daily") return date >= start && date < new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1);
  if (period === "weekly") {
    const monday = new Date(start);
    monday.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    const nextMonday = new Date(monday);
    nextMonday.setDate(monday.getDate() + 7);
    return date >= monday && date < nextMonday;
  }
  return date >= new Date(now.getFullYear(), now.getMonth(), 1) && date < new Date(now.getFullYear(), now.getMonth() + 1, 1);
}

function formatCustomerName(value: string) {
  return value.trim().toLocaleLowerCase("tr-TR").replace(/(^|[\s\-’'])(\p{L})/gu, (_match, separator: string, letter: string) => `${separator}${letter.toLocaleUpperCase("tr-TR")}`);
}

type OverviewData = {
  dates: Record<Marketplace, (string | null)[]>;
  active: Partial<Record<Marketplace, number>>;
  sync: Snapshot["sync"];
};

function MarketplaceSummary({dates, active: activeCounts, sync: states, marketplace, onSelect, actions, children}: OverviewData & {
  marketplace?: Marketplace;
  onSelect: (name: Marketplace) => void;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  const activeTotal = marketplaces.every(name => activeCounts[name] !== undefined)
    ? marketplaces.reduce((sum, name) => sum + (activeCounts[name] ?? 0), 0) : undefined;
  const [summaryPeriod, setSummaryPeriod] = useState<SummaryPeriod>("daily");
  const [summaryYear, setSummaryYear] = useState(new Date().getFullYear());

  const summaryYears = [...new Set(Object.values(dates).flatMap((orders) => orders.map((date) => date ? new Date(date).getFullYear() : null).filter((year): year is number => year !== null && Number.isFinite(year))))].sort((a, b) => b - a);
  if (!summaryYears.includes(new Date().getFullYear())) summaryYears.unshift(new Date().getFullYear());
  const filteredMarketplaceOrderCounts = (Object.keys(dates) as Marketplace[]).reduce((counts, name) => {
    counts[name] = dates[name].filter(date => isInSummaryPeriod(date, summaryPeriod, summaryYear)).length;
    return counts;
  }, { trendyol: 0, hepsiburada: 0, shopify: 0, ikas: 0 } as Record<Marketplace, number>);


  return <>
      <section className="marketplace-overview-panel" aria-label="Pazaryeri sipariş özeti">

        <div className="marketplace-summary-bar">
          <div className="marketplace-totals"><ShoppingBag size={16} /> Toplam sipariş <strong>{marketplaces.reduce((sum, name) => sum + filteredMarketplaceOrderCounts[name], 0)}</strong>
            <ActivePackages count={activeTotal} />
          </div>
        <div className="marketplace-summary-periods" role="group" aria-label="Sipariş özeti tarih filtresi">
          {([{ id: "daily", label: "Günlük" }, { id: "weekly", label: "Haftalık" }, { id: "monthly", label: "Aylık" }, { id: "yearly", label: "Yıllık" }, { id: "all", label: "Tüm zamanlar" }] as { id: SummaryPeriod; label: string }[]).map((period) => <button key={period.id} className={summaryPeriod === period.id ? "active" : ""} onClick={() => setSummaryPeriod(period.id)} aria-pressed={summaryPeriod === period.id}>{period.label}</button>)}
          {summaryPeriod === "yearly" && <select aria-label="Yıl seç" value={summaryYear} onChange={(event) => setSummaryYear(Number(event.target.value))}>{summaryYears.map((year) => <option key={year} value={year}>{year}</option>)}</select>}
        </div>
          {actions}
        </div>
      </section>
      <section className="catalog-panel marketplace-store-panel">
        <nav className="marketplace-store-tabs" aria-label="Pazaryeri seçimi">
          {marketplaces.map((name) => {
            const sync = states.find((item) => item.marketplace === name);
            return (
              <button key={name} data-market={name} className={marketplace === name ? "active" : ""} onClick={() => {
                onSelect(name);
              }} aria-pressed={marketplace === name}>
                <span className="marketplace-store-logo"><Image unoptimized className="marketplace-brand" src={`/platform-logos/${name}.svg?v=2`} alt={platformName(name)} width={112} height={27} /></span>
                <strong>{filteredMarketplaceOrderCounts[name]}</strong>
                <small className={sync?.last_error ? "error" : sync?.last_sync_at ? "ok" : ""}>{sync?.last_error ? "Bağlantı sorunu" : sync?.last_sync_at ? "Bağlı" : "Bekliyor"}</small>
                <span className="store-active" title={name === "ikas" ? "30 Aralık 2026 ve sonrasındaki yeni siparişler" : "Tüm tarihlerde kargoya verilmeyi bekleyenler"}>Aktif <b>{activeCounts[name] ?? "—"}</b></span>
              </button>
            );
          })}
        </nav>

        {children}
      </section>
  </>;
}

function useOrderUpdates(load: (name: Marketplace) => Promise<unknown>, setError: (message: string) => void, setConnected?: (value: boolean) => void) {
  useEffect(() => {
    let stopped = false;
    let socket: WebSocket | undefined;
    let reconnect = 0;
    let delay = 2000;
    const pending = new Map<Marketplace, number>();
    function refresh(name: Marketplace) {
      if (!setConnected) name = "trendyol"; // Coalesce dashboard notifications into one summary request.
      if (stopped || pending.has(name)) return;
      pending.set(name, window.setTimeout(() => {
        pending.delete(name);
        void load(name).catch(() => {
          if (!stopped) setError("Siparişler yenilenemedi. Bağlantınızı kontrol edin.");
        });
      }, 500));
    }
    function retry() {
      if (stopped) return;
      setConnected?.(false);
      reconnect = window.setTimeout(connect, delay);
      delay = Math.min(delay * 2, 60000);
    }
    async function connect() {
      try {
        const response = await fetch("/api/order-stream", { method: "POST", cache: "no-store" });
        if (response.status === 401) return;
        if (!response.ok) return retry();
        const { ticket } = await response.json();
        if (stopped) return;
        socket = new WebSocket("wss://samas-erp-api.incsamas.workers.dev/api/order-stream", ticket);
        socket.onopen = () => {
          if (stopped) return;
          setConnected?.(true);
          if (delay > 2000) marketplaces.forEach(refresh);
          delay = 2000;
        };
        socket.onmessage = ({ data }) => {
          if (data === "trendyol" || data === "hepsiburada" || data === "shopify" || data === "ikas") refresh(data);
        };
        socket.onclose = retry;
      } catch { retry(); }
    }
    void connect();
    return () => {
      stopped = true;
      window.clearTimeout(reconnect);
      pending.forEach(timer => window.clearTimeout(timer));
      socket?.close();
    };
  }, [load, setError, setConnected]);
}

export function MarketplaceOverview({onSelect}: {onSelect: (name: Marketplace) => void}) {
  const [overview, setOverview] = useState<OverviewData>();
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  const refresh = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    try {
      const response = await fetch("/api/marketplaces/overview", {cache: "no-store", signal: controller.signal});
      if (!response.ok) throw new Error();
      const result = await response.json();
      if (!controller.signal.aborted) { setOverview(result); setError(""); }
    } catch {
      if (!controller.signal.aborted) setError("Pazaryeri özeti alınamadı.");
    }
  }, []);
  useOrderUpdates(refresh, setError);
  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [refresh]);
  return <section className="marketplace-page overview-marketplaces" aria-label="Pazaryerleri">
    {overview ? <MarketplaceSummary {...overview} onSelect={onSelect} /> :
      <p role="status">{error || "Pazaryeri özeti yükleniyor…"}</p>}
  </section>;
}

function StockExport({ market, busy, onSync, children }: {market:Marketplace; busy:boolean; onSync:()=>void; children:React.ReactNode}) {
  const [message,setMessage]=useState("");
  const [sending,setSending]=useState(false);
  const url="/api/marketplaces/stock-export?marketplace="+market;
  useEffect(()=>{
    const controller=new AbortController();
    fetch(url,{cache:"no-store",signal:controller.signal}).then(r=>r.json()).then(r=>{
      if(!controller.signal.aborted)setMessage(stockReport(r));
    }).catch(()=>{if(!controller.signal.aborted)setMessage("Aktarım bilgisi alınamadı.")});
    return ()=>controller.abort();
  },[url]);
  async function send(){
    if(!window.confirm(platformName(market)+" mağazasında eşleşmiş ürünlerin stokları ERP’deki kullanılabilir adetlerle güncellensin mi?"))return;
    setSending(true);
    try{
      const response=await fetch(url,{method:"POST"});
      setMessage(stockReport(await response.json()));
    }catch{setMessage("Aktarım sonucu alınamadı.")}
    finally{setSending(false)}
  }
  return (
    <div className="marketplace-heading">
      <div className="marketplace-sync-info">
        {children}
        <p role="status">Otomatik stok aktarımı · 12 saatte bir{message}</p>
      </div>
      <div className="marketplace-sync-actions">
        <button type="button" className="secondary-button" disabled={busy || sending} onClick={onSync}>
          <RefreshCw size={15} /> Şimdi eşitle
        </button>
        <button type="button" className="secondary-button" disabled={busy || sending} onClick={send}>
          <Upload size={15} /> {sending ? "Gönderiliyor…" : "Stokları gönder"}
        </button>
      </div>
    </div>
  );
}

function stockReport(r:{error?:string;started?:number;sent?:number;ticket?:string;skipped?:string[]}){
  const date=r.started?" · "+new Date(r.started).toLocaleString("tr-TR"):"";
  if(r.error)return date+" · "+r.error;
  if(r.sent===undefined)return date?date+" · Sonuç bekleniyor":"";
  return date+" · "+(r.sent?r.sent+" güncelleme "+(r.ticket?"işleme alındı":"gönderildi"):"Gönderilecek fark yok")+(r.skipped?.length?" · Atlanan kodlar: "+r.skipped.join(", "):"");
}

export function MarketplaceMappingPage({initial = "trendyol"}: {initial?: Marketplace}) {
  const [showListings,setShowListings]=useState(false);
  const [marketplace, setMarketplace] = useState<Marketplace>(initial);
  const [payment, setPayment] = useState("");
  const statusTabs = marketplaceStatusTabs[marketplace];
  const [status, setStatus] = useState<OrderStatus>(initial === "hepsiburada" ? "processing" : initial === "trendyol" ? "new" : "incoming");
  const [data, setData] = useState<Snapshot>(empty);
  const [ordersByMarketplace, setOrdersByMarketplace] = useState<OverviewData["dates"]>({ trendyol: [], hepsiburada: [], shopify: [], ikas: [] });
  const [activeCounts, setActiveCounts] = useState<Partial<Record<Marketplace, number>>>({});
  const rememberOrders = useCallback((name: Marketplace, result: Snapshot) => {
    const dates = new Map(result.orders.map(o => [o.order_id || o.package_id || o.id, o.order_date]));
    setOrdersByMarketplace(current => ({ ...current, [name]: [...dates.values()] }));
    const active = name === "ikas"
      ? packageCount(result.orders.filter(order => matchesTab(order, "incoming")))
      : result.catalogSummary.activePackages ?? packageCount(result.orders.filter(order =>
      !order.shipped_at && !order.cancelled_at && ["new", "processing"].includes(normalizedStatus(order.status))));
    setActiveCounts(current => ({ ...current, [name]: active }));
  }, []);
  const [activeOrder, setActiveOrder] = useState<OrderLine | null>(null);
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [syncingAll, setSyncingAll] = useState(false);
  const [cooldown, setCooldown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedStickerPackages, setSelectedStickerPackages] = useState<string[]>([]);
  const [printedStickerPackages, setPrintedStickerPackages] = useState<string[]>(() => {
    if (typeof window === "undefined") return [];
    try {
      const stored: unknown = JSON.parse(localStorage.getItem("samas-marketplace-printed-stickers") || "[]");
      return Array.isArray(stored) ? stored.filter(key => typeof key === "string") : [];
    } catch { return []; }
  });

  const printLabels = useCallback(async (orders: OrderLine[]) => {
    if (!orders.length || !orders.every(canPrint)) return;
    const printWindow = window.open("", "_blank", "popup,width=800,height=900");
    if (!printWindow) {
      setError("Etiket yazdırma penceresi açılamadı. Tarayıcıda açılır pencerelere izin verip tekrar deneyin.");
      return;
    }
    printWindow.document.title = "Kargo etiketleri hazırlanıyor";
    printWindow.document.body.textContent = "Kargo etiketleri hazırlanıyor…";
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const renderedLabels: string[] = [];
      for (const order of orders) {
        if (printWindow.closed) return;
        const response = await fetch(`/api/marketplaces/${order.marketplace}/labels/${encodeURIComponent(order.package_id)}`, { method: "POST", cache: "no-store" });
        const result = await response.json() as { labels?: string[]; format?: string; error?: string };
        if (!response.ok || !result.labels?.length) throw new Error(`Paket ${order.package_id} · ${result.error || "Etiket alınamadı."}`);
        if (order.marketplace === "hepsiburada" && result.format === "PNG") {
          renderedLabels.push(...result.labels);
        } else if (order.marketplace === "trendyol" && result.format === "ZPL") {
          zplRendererReady ??= initZplRenderer({ wasmUrl: "/zebrash.wasm" });
          await zplRendererReady;
          const pages = await zplToBase64MultipleAsync(result.labels.join("\n"), 100, 150, 8, { grayscaleOutput: true });
          if (pages.length < result.labels.length) throw new Error("Trendyol etiketleri eksiksiz görüntülenemedi.");
          renderedLabels.push(...pages);
        } else {
          throw new Error("Beklenmeyen kargo etiketi biçimi.");
        }
      }
      if (printWindow.closed) return;

      const doc = printWindow.document;
      doc.open();
      doc.write("<!doctype html><html><head><meta charset=\"utf-8\"><title>Kargo etiketleri</title></head><body></body></html>");
      doc.close();
      const style = doc.createElement("style");
      style.textContent = "@page{size:100mm 150mm;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0}.label-page{width:100mm;height:150mm;display:flex;align-items:center;justify-content:center;overflow:hidden;page-break-after:always;break-after:page}.label-page:last-child{page-break-after:auto;break-after:auto}.label-page img{display:block;width:100mm;height:150mm;object-fit:contain}@media screen{body{background:#e6e8ed;padding:16px}.label-page{margin:0 auto 16px;background:white;box-shadow:0 2px 12px #0003}}";
      doc.head.append(style);
      const images = renderedLabels.map((encoded) => {
        const page = doc.createElement("section");
        page.className = "label-page";
        const image = doc.createElement("img");
        image.alt = "Kargo etiketi";
        image.src = `data:image/png;base64,${encoded}`;
        page.append(image);
        doc.body.append(page);
        return image;
      });
      await Promise.all(images.map((image) => image.decode()));
      printWindow.document.title = `${renderedLabels.length} kargo etiketi`;
      printWindow.onafterprint = () => {
        printWindow.onafterprint = null;
        printWindow.close();
        if (window.confirm("Etiketler başarıyla yazdırıldı mı?")) {
          const keys = orders.map(order => `${order.marketplace}:${order.package_id}`);
          setPrintedStickerPackages(current => [...new Set([...current, ...keys])]);
          setSelectedStickerPackages(current => current.filter(key => !keys.includes(key)));
        }
      };
      printWindow.focus();
      printWindow.print();
      setNotice(`${renderedLabels.length} kargo etiketi tek yazdırma penceresinde hazırlandı.`);
    } catch (downloadError) {
      printWindow.close();
      setError(downloadError instanceof Error ? downloadError.message : "Kargo etiketi alınamadı.");
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    try { localStorage.setItem("samas-marketplace-printed-stickers", JSON.stringify(printedStickerPackages)); } catch { /* Print badges remain visible for this session. */ }
  }, [printedStickerPackages]);


  const [connected, setConnected] = useState(false);
  const currentPlatform = useRef(marketplace);
  const sequences = useRef({ trendyol: 0, hepsiburada: 0, shopify: 0, ikas: 0 });
  const load = useCallback(async (name: Marketplace) => {
    const sequence = ++sequences.current[name];
    const response = await fetch(`/api/marketplace-mappings?marketplace=${name}`, { cache: "no-store" });
    const result = await response.json() as Snapshot & { error?: string };
    if (!response.ok) throw new Error(result.error || "Pazaryeri bilgileri alınamadı.");
    if (sequence === sequences.current[name]) {
      if (currentPlatform.current === name) setData(result);
      rememberOrders(name, result);
    }
    return result;
  }, [rememberOrders]);

  useOrderUpdates(load, setError, setConnected);
  useEffect(() => {
    let stopped = false;
    for (const name of marketplaces) {
      if (name !== currentPlatform.current) void load(name).catch(() => { if (!stopped) setError(platformName(name) + " özeti alınamadı."); });
    }
    return () => { stopped = true; };
  }, [load]);

  useEffect(() => {
    currentPlatform.current = marketplace;
    setLoading(true);
    setError("");
    void load(marketplace)
      .catch((reason: unknown) => setError(reason instanceof Error ? reason.message : "Yükleme başarısız."))
      .finally(() => setLoading(false));
  }, [load, marketplace]);

  const catalogImages = useMemo(() => new Map(data.catalog.map(product =>
    [product.marketplace_sku, product.image_url])), [data.catalog]);
  const paymentOptions = useMemo(() => [...new Set(data.orders.map(o => o.payment_status).filter((p): p is string => !!p))]
    .map(value => ({ value, count: packageCount(data.orders.filter(o => o.payment_status === value)) })), [data.orders]);
  const filteredOrders = useMemo(() => payment ? data.orders.filter(o => o.payment_status === payment) : data.orders, [data.orders, payment]);
  const visibleOrders = useMemo(
    () => filteredOrders.filter(order => matchesTab(order, status)),
    [filteredOrders, status],
  );
  const visiblePackages = useMemo(() => {
    const groups = new Map<string, { key: string; order: OrderLine; lines: OrderLine[] }>();
    for (const line of visibleOrders) {
      const key = `${line.marketplace}:${line.package_id || line.id}`;
      const group = groups.get(key) || { key, order: line, lines: [] };
      group.lines.push(line);
      groups.set(key, group);
    }
    return [...groups.values()];
  }, [visibleOrders]);
  const visibleReturns = useMemo(() => data.returns, [data.returns]);
  const printable = visiblePackages.filter(({ order }) => canPrint(order));
  const selectedOrders = printable.filter(({ key }) => selectedStickerPackages.includes(key)).map(({ order }) => order);
  const counts = useMemo(() => Object.fromEntries(statusTabs.map((tab) => [
    tab.id,
    tab.id === "returned"
      ? new Set(data.returns.map((item) => item.claim_id)).size
      : packageCount((tab.id === "incoming" ? data.orders : filteredOrders).filter(order => matchesTab(order, tab.id))),
  ])) as Partial<Record<OrderStatus, number>>, [filteredOrders, data.orders, data.returns, statusTabs]);
  const syncStatus = data.sync.find((item) => item.marketplace === marketplace);
  const activePackageLines = activeOrder ? data.orders.filter((order) => order.package_id === activeOrder.package_id) : [];
  const activePackageHasLoona = activePackageLines.some((line) => Boolean(line.product_name) && (line.product_name + " " + (line.product_sku || "")).toLocaleLowerCase("tr-TR").includes("loona"));
  const activePackageTotal = activePackageLines.reduce((sum, order) => sum + (order.unit_price_cents ?? 0) * order.quantity, 0);
  const closeOrder = useCallback(() => setActiveOrder(null), []);
  const copyValue = async (value: string | null | undefined, label: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setNotice(`${label} kopyalandı.`);
    } catch {
      setError(`${label} kopyalanamadı.`);
    }
  };
  const startLoonaRecord = async (order: OrderLine) => {
    const asLocalDate = (value: string | null) => {
      if (!value) return "";
      // OMS supplies calendar dates in Türkiye time, including for late evening orders.
      if (order.marketplace === "hepsiburada" && /^\d{4}-\d{2}-\d{2}T/.test(value)) return value.slice(0, 10);
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    };
    try {
      let contact = { telefon: "", email: "" };
      if (order.marketplace === "ikas") {
        try {
          const response = await fetch(`/api/marketplaces/ikas/loona-contact/${order.order_id}`, { cache: "no-store" });
          if (!response.ok) throw new Error();
          contact = await response.json();
        } catch {
          if (!window.confirm("ikas iletişim bilgileri alınamadı. Telefon ve e-postayı elle girmek için formu açmak istiyor musun?")) return;
        }
      }
      sessionStorage.setItem(LOONA_MARKETPLACE_PREFILL_KEY, JSON.stringify({
        platform: platformName(order.marketplace),
        adSoyad: order.customer_name ? formatCustomerName(order.customer_name) : "",
        telefon: contact.telefon,
        email: contact.email,
        adres: order.delivery_address || "",
        siparisNo: order.order_number || "",
        siparisTarihi: asLocalDate(order.order_date),
        gonderimTarihi: asLocalDate(order.shipped_at),
      }));
      window.location.hash = "#loona";
    } catch {
      setError("Loona kayıt formu sipariş bilgileriyle açılamadı.");
    }
  };

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "İşlem başarısız.");
    } finally {
      setBusy(false);
    }
  }

  const dispatchPackage = (order: OrderLine) => run(async () => {
    if (!window.confirm(order.order_number + " siparişinin bu paketini kargoya teslim ettin mi? ERP stoğundan paketteki adetler düşülecek.")) return;
    const response = await fetch(`/api/marketplaces/${order.marketplace}/dispatch/${order.order_id}/${order.package_id}`, { method: "POST" });
    const result = await response.json();
    await load(order.marketplace === "ikas" ? "ikas" : "shopify");
    if (!response.ok) throw new Error(result.error || "Teslim kaydı oluşturulamadı.");
    setNotice("Kargoya teslim kaydedildi ve ERP stoğu güncellendi.");
  });

  const save = (sku: string) => run(async () => {
    const key = `${marketplace}:${sku}`;
    const response = await fetch("/api/marketplace-mappings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ marketplace, marketplaceSku: sku, productId: selected[key] }),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || "Eşleştirme kaydedilemedi.");
    await load(marketplace);
    setNotice("Ürün eşleştirildi.");
  });

  useEffect(() => {
    if (!cooldown) return;
    const timer = window.setTimeout(() => setCooldown(false), 300000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const syncAll = () => run(async () => {
    if (cooldown || syncingAll) return;
    const stores = marketplaces.filter(name => data.sync.some(item => item.marketplace === name && item.last_sync_at));
    if (!stores.length) throw new Error("Önce bir mağazayı tek başına eşitle.");
    setSyncingAll(true);
    setCooldown(true);
    try {
      const results = await Promise.allSettled(stores.map(async name => {
        const response = await fetch("/api/marketplaces/sync?mode=orders&marketplace=" + name, { method: "POST" });
        if (!response.ok) throw new Error(platformName(name));
        const result = await response.json() as { skipped?: boolean; changed?: boolean };
        if (result.changed && !connected) await load(name);
        return result;
      }));
      const failed = stores.filter((_, i) => results[i].status === "rejected");
      const skipped = results.filter(r => r.status === "fulfilled" && r.value.skipped).length;
      const checked = stores.length - failed.length - skipped;
      const check = await fetch("/api/marketplaces/sync", { cache: "no-store" });
      if (check.ok) {
        const states = await check.json() as Snapshot["sync"];
        setData(current => ({ ...current, sync: states }));
      }
      if (failed.length) setError("Eşitlenemeyen mağazalar: " + failed.map(platformName).join(", "));
      if (checked || skipped) setNotice([
        checked ? checked + " mağazanın siparişleri kontrol edildi." : "",
        skipped ? skipped + " mağaza son 5 dakika içinde kontrol edildiği için atlandı." : "",
      ].filter(Boolean).join(" "));
    } finally {
      setSyncingAll(false);
    }
  });

  const sync = () => run(async () => {
    const version = (items: Snapshot["sync"]) => {
      const state = items.find(item => item.marketplace === marketplace);
      return [state?.last_sync_at, state?.last_error].join("|");
    };
    const before = version(data.sync);
    const response = await fetch("/api/marketplaces/sync?marketplace=" + marketplace, { method: "POST" });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || "Eşitleme başlatılamadı.");

    let changed = false;
    for (const delay of [2000, 4000, 8000, 16000]) {
      await new Promise((resolve) => window.setTimeout(resolve, delay));
      const check = await fetch("/api/marketplaces/sync", { cache: "no-store" });
      if (!check.ok) break;
      const states = await check.json() as Snapshot["sync"];
      if (version(states) !== before) {
        await load(marketplace);
        changed = true;
        break;
      }
    }
    setNotice(changed ? "Sipariş ve bağlantı durumu yenilendi." : "Eşitleme isteği gönderildi; sonuç bağlantı durumunda görünecek.");
  });

  const remove = (id: string) => run(async () => {
    const response = await fetch(`/api/marketplace-mappings/${id}?marketplace=${marketplace}`, { method: "DELETE" });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || "Eşleştirme kaldırılamadı.");
    await load(marketplace);
    setNotice("Eşleştirme kaldırıldı.");
  });

  return (
    <div className="marketplace-page">
      <MarketplaceSummary dates={ordersByMarketplace} active={activeCounts} sync={data.sync} marketplace={marketplace}
        onSelect={name => {
                if (name === marketplace) return;
                setMarketplace(name);
                setData({ ...empty, marketplace: name, sync: data.sync });
                setPayment("");
                setStatus(name === "hepsiburada" ? "processing" : name === "trendyol" ? "new" : "incoming");
        }} actions={<>
            <button className="primary-button" disabled={busy || cooldown} onClick={() => void syncAll()} title="Bağlı mağazaların siparişlerini katalogları indirmeden kontrol et">
              <RefreshCw size={15} /> {syncingAll ? "Eşitleniyor…" : "Tümünü eşitle"}
            </button>
            {cooldown && !syncingAll && <small>Toplu kontrol 5 dakikada bir yapılabilir.</small>}
        </>}>
        <StockExport key={marketplace} market={marketplace} busy={busy || syncingAll} onSync={() => void sync()}>
            <h2><Unplug size={17} /> {platformName(marketplace)} {showListings ? "mağazası" : "siparişleri"}</h2>
            <small className="marketplace-catalog-summary">{connected ? "Canlı bağlantı açık" : "Canlı bağlantı bekleniyor"}</small>
            <p>{syncStatus?.last_sync_at ? `Son başarılı eşitleme: ${new Date(syncStatus.last_sync_at).toLocaleString("tr-TR")}` : "Henüz başarılı eşitleme yok"}</p>
            {!showListings && <small className="marketplace-catalog-summary">{platformName(marketplace)} kataloğu: {data.catalogSummary.total} {marketplace === "shopify" || marketplace === "ikas" ? "varyant" : "ürün"} · {data.catalogSummary.active} aktif</small>}
            {syncStatus?.last_error && <small className="marketplace-connection-error" role="alert">{syncStatus.last_error}</small>}
        </StockExport>
      </MarketplaceSummary>
      <nav className="offer-nav" aria-label="Mağaza işlemleri">
        <button aria-pressed={!showListings} onClick={()=>setShowListings(false)}>Siparişler</button>
        <button aria-pressed={showListings} onClick={()=>setShowListings(true)}>Ürün yönetimi</button>
      </nav>
      {showListings ? <Listings key={marketplace} market={marketplace} data={data} /> : <>
      <section className="catalog-panel">
        <div key={marketplace} className="marketplace-status-tabs" role="group" aria-label={`${platformName(marketplace)} sipariş durumu`}>
          {statusTabs.map((tab) => tab.href ? (
            <a key={tab.id} href={tab.href} target="_blank" rel="noopener noreferrer" title="Satıcı panelinde aç">{tab.label}<ExternalLink size={12} /></a>
          ) : marketplace === "ikas" && tab.id !== "all" && tab.id !== "incoming" && !counts[tab.id] && status !== tab.id ? null : (
            <button key={tab.id} className={status === tab.id ? "active" : ""} onClick={() => { if (tab.id === "incoming") setPayment(""); setStatus(tab.id); }} aria-pressed={status === tab.id}>
              {tab.label}<span>{counts[tab.id]}</span>
            </button>
          ))}
        </div>
        {status === "incoming" && <p className="marketplace-data-window">{marketplace === "ikas" ? "30 Aralık 2026’dan itibaren verilen, ödemesi alınmış ve henüz gönderilmemiş siparişler." : "Ödemesi alınan ve henüz gönderilmemiş siparişler, önceki günler dahil."}</p>}
        {marketplace === "ikas" && <div className="marketplace-data-window marketplace-payment">
          <label>Ödeme Durumu <select value={payment} onChange={e => { setPayment(e.target.value); setStatus("all"); }}>
            <option value="">Tümü ({packageCount(data.orders)})</option>
            {paymentOptions.map(({ value, count }) => <option key={value} value={value}>{paymentLabels[value] ?? value} ({count})</option>)}
          </select></label>
          <span>Eşleşen ürünler gönderildiğinde stok otomatik düşer.</span>
        </div>}
        {marketplace === "shopify" && <p className="marketplace-data-window">Test siparişleri hariçtir. Eşleşen ürünler gönderildiğinde stok otomatik düşer. Geçmiş gönderiler stoğu etkilemez.</p>}
        {marketplace === "trendyol" && <p className="marketplace-data-window">Sayaçlar ERP’ye aktarılan paketleri gösterir. Trendyol eşitlemesi son 30 günü tarar.</p>}
        {error && <div className="marketplace-message error" role="alert">{error}</div>}
        {notice && <div className="marketplace-message success" role="status"><Check size={15} />{notice}</div>}
        {loading ? <div className="marketplace-empty">Yükleniyor…</div> : status === "returned" ? (
          visibleReturns.length ? <div className="marketplace-return-cards">{visibleReturns.map((item) => <article className="marketplace-return-card" key={item.id}>
            <div className="marketplace-order-card-head"><div><span className="marketplace-return-state">{item.status}</span><button className="marketplace-copy-value" onClick={() => void copyValue(item.order_number, "Sipariş numarası")}><strong>Sipariş {item.order_number}</strong><Copy size={14} /></button></div><small>{item.claim_date ? new Date(item.claim_date).toLocaleString("tr-TR") : "İade tarihi yok"}</small></div>
            <div className="marketplace-return-body"><div className="marketplace-product-cell"><MarketplaceProductThumb src={item.product_image_url || catalogImages.get(item.marketplace_sku ?? "") || null} alt="" /><span><strong>{item.erp_product_name || item.product_name || item.marketplace_sku || "Ürün bilgisi yok"}</strong><small>{item.marketplace_sku || ""} · {item.quantity} adet</small></span></div>
              <div className="marketplace-order-card-meta"><span><small>Müşteri</small><button className="marketplace-copy-value" onClick={() => void copyValue(item.customer_name, "Müşteri adı")}>{item.customer_name || "—"}<Copy size={13} /></button></span><span><small>Kargo</small><strong>{item.cargo_company || "—"}</strong></span><span><small>Takip numarası</small><strong>{item.tracking_number || "—"}</strong></span><span><small>İade tutarı</small><strong>{formatCurrency(item.unit_price_cents === null ? null : item.unit_price_cents * item.quantity)}</strong></span></div>
              <p className="marketplace-return-note">İade stoğu otomatik değiştirilmez. Stok girişini manuel kaydedebilirsiniz.</p>
            </div>
          </article>)}</div> : <div className="marketplace-empty">İade kaydı bulunamadı.</div>
        ) : visiblePackages.length ? <>
          {printable.length > 0 && <div className="marketplace-bulk-sticker-bar">
            <label><input type="checkbox" checked={selectedOrders.length === printable.length}
              onChange={(event) => setSelectedStickerPackages(event.target.checked ? printable.map(({ key }) => key) : [])} /> Tüm yazdırılabilir etiketleri seç</label>
            <button className="secondary-button" disabled={!selectedOrders.length || busy} onClick={() => void printLabels(selectedOrders)}>
              <Printer size={15} /> Seçilenleri yazdır ({selectedOrders.length})
            </button>
          </div>}
          <div className="marketplace-order-cards">{visiblePackages.map(({ key, order, lines }) => {
          const fallbackTotal = lines.reduce((sum, line) => sum + (line.unit_price_cents ?? 0) * line.quantity, 0);
          const packageTotal = order.package_total_cents ?? fallbackTotal;
          const loonaOrder = lines.find((line) => [line.product_name, line.product_sku, line.marketplace_product_name, line.marketplace_sku].some((value) => Boolean(value) && value!.toLocaleLowerCase("tr-TR").includes("loona")));
          const hasLoonaMatch = Boolean(loonaOrder);
          const stickerWasPrinted = printedStickerPackages.includes(`${order.marketplace}:${order.package_id || order.id}`);
          return <article className={`marketplace-order-card${stickerWasPrinted ? " is-sticker-printed" : ""}`} key={key}>
            <header className="marketplace-order-card-head">
              <div className="marketplace-order-number-block"><small>Sipariş numarası</small><button className="marketplace-copy-value" onClick={() => void copyValue(order.order_number, "Sipariş numarası")}><strong>{order.order_number || order.package_id}</strong><Copy size={14} /></button></div>
              <div className="marketplace-order-head-detail"><small>Sipariş tarihi</small><strong>{order.order_date ? new Date(order.order_date).toLocaleString("tr-TR") : "Tarih yok"}</strong></div>
              <div className="marketplace-order-head-detail"><small>Paket numarası</small><strong>{order.marketplace === "ikas" ? order.shipment_number || "—" : order.package_id}</strong></div>
              <span className={"marketplace-order-status status-" + normalizedStatus(order.status)}>{orderLabel(order)}</span>{stickerWasPrinted && <span className="marketplace-printed-badge">Sticker yazdırıldı</span>}
            </header>
            <div className="marketplace-order-card-layout">
              <section className="marketplace-order-card-section marketplace-order-card-products">
                <h3>Sipariş içeriği</h3>
                <div className="marketplace-order-card-items">
                  {lines.map((line) => (
                    <div className="marketplace-order-card-item" key={line.id}>
                      <MarketplaceProductThumb src={line.product_image_url || catalogImages.get(line.marketplace_sku) || null} alt="" />
                      <div>
                        <div className="marketplace-item-heading">
                          <strong>{line.product_name || line.marketplace_product_name || "Ürün adı yok"}</strong>
                          <span className="marketplace-item-quantity">{line.quantity} adet</span>
                        </div>
                        <small>ERP stok kodu: {line.product_sku || "Eşleştirilmedi"}</small>
                        <small>{line.marketplace === "ikas" && !line.barcode ? "Barkod tanımlı değil" : "Barkod: " + (line.barcode || line.marketplace_sku)}</small>
                      </div>
                      <b>{formatCurrency(line.unit_price_cents === null ? null : line.unit_price_cents * line.quantity)}</b>
                    </div>
                  ))}
                </div>
              </section>
              <section className="marketplace-order-card-section marketplace-order-card-buyer">{order.marketplace === "shopify" ? <>
                <h3>ERP stok durumu</h3>
                <strong>{order.status === "cancelled" ? "İptal edildi" : order.status === "historical" ? "Geçmiş gönderi" :
                  lines.every(l => l.stock_deducted) ? "Stok düşüldü" : lines.some(l => l.stock_deducted) ? "Kısmen düşüldü" :
                  lines.some(l => !l.product_sku) ? "Eşleştirme bekliyor" : order.status !== "new" && !lines.every(l=>l.eligible) ? "Eşleştirme öncesi" : "Kargo bekleniyor"}</strong>
              </> : <><h3>Alıcı</h3><button className="marketplace-copy-value" onClick={() => void copyValue(order.customer_name, "Müşteri adı")}>{order.customer_name || "Müşteri adı yok"}<Copy size={13} /></button>
                </>}{hasLoonaMatch && order.delivery_address && <button className="marketplace-address-copy" onClick={() => void copyValue(order.delivery_address, "Teslimat adresi")}><span><small>Teslimat adresi</small>{order.delivery_address}</span><Copy size={15} /></button>}
              </section>
              <section className="marketplace-order-card-section marketplace-order-card-summary"><h3>Sipariş özeti</h3><div><span>Kargo firması</span><strong>{order.cargo_company || "—"}</strong></div><div><span>Kargolama tarihi</span><strong>{order.shipped_at ? new Date(order.shipped_at).toLocaleString("tr-TR") : "—"}</strong></div><div><span>İndirim</span><strong>{formatCurrency(order.discount_cents)}</strong></div><div className="marketplace-order-total"><span>Sipariş tutarı</span><strong>{formatCurrency(packageTotal)}</strong></div>{order.tracking_number && <div><span>Kargo takip no</span><strong>{order.tracking_number}</strong></div>}</section>
            </div>
              <footer className="marketplace-order-card-actions">
                {(order.marketplace === "shopify" || order.marketplace === "ikas") && order.status === "processing" && lines.every(l => l.eligible && !l.stock_deducted) && <button className="primary-button" disabled={busy} onClick={() => void dispatchPackage(order)}>Kargoya teslim ettim</button>}
                {canPrint(order) && <label className="marketplace-sticker-select"><input type="checkbox" checked={selectedStickerPackages.includes(key)} onChange={(event) => setSelectedStickerPackages((current) => event.target.checked ? [...new Set([...current, key])] : current.filter((item) => item !== key))} /> Etikete ekle</label>}<button className="secondary-button" onClick={() => setActiveOrder(order)}><Eye size={14} /> Detayları aç</button>{loonaOrder && order.status !== "cancelled" && <button className="secondary-button" disabled={busy} onClick={() => void run(() => startLoonaRecord(loonaOrder))}><ExternalLink size={14} /> Loona kaydı oluştur</button>}{canPrint(order) && <button className="secondary-button" disabled={busy} onClick={() => void printLabels([order])}><Printer size={14} /> {stickerWasPrinted ? "Yeniden yazdır" : "Orijinal etiketi yazdır"}</button>}</footer>
          </article>;
        })}</div></> : <div className="marketplace-empty">Bu durumda sipariş yok.</div>}

      </section>

      <section className="catalog-panel">
        <div className="catalog-heading">
          <div>
            <h2>Eşleştirilecek ürünler <span className="table-count">{data.unmatched.length}</span></h2>
            <p>{platformName(marketplace)} aktif kataloğundan ürün kodlarını ERP ürünlerine bağla. Siparişlerden gelen kayıtlar da listede bulunur.</p>
          </div>
        </div>
        {loading ? <div className="marketplace-empty">Yükleniyor…</div> : data.unmatched.length ? (
          <div className="marketplace-mapping-list">
            {data.unmatched.map(({ marketplace_sku }) => {
              const key = `${marketplace}:${marketplace_sku}`;
              const marketplaceProduct = data.catalog.find((product) => product.marketplace_sku.toLowerCase() === marketplace_sku.toLowerCase());
              const selectedProduct = data.products.find((product) => product.id === selected[key]);
              return (
                <div className="marketplace-map-row" key={key}>
                  <div className="marketplace-map-product-info"><MarketplaceProductThumb src={marketplaceProduct?.image_url ?? null} alt="" /><span><small>{platformName(marketplace)} · {marketplaceProduct?.is_active ? "Aktif ürün" : "Siparişte görüldü"}</small><strong>{marketplace === "shopify" || marketplace === "ikas" ? "Varyant" : marketplace === "hepsiburada" ? "Stok kodu" : "Barkod"}: {marketplace_sku}</strong>{marketplace === "hepsiburada" && marketplaceProduct?.barcode && <small>Barkod: {marketplaceProduct.barcode}</small>}{marketplace !== "hepsiburada" && marketplaceProduct?.seller_stock_code && <small>Stok kodu: {marketplaceProduct.seller_stock_code}</small>}{marketplaceProduct?.title && <small>{marketplaceProduct.title}</small>}</span></div>
                  <div className="marketplace-product-select">
                    <select value={selected[key] || ""} onChange={(event) => setSelected((current) => ({ ...current, [key]: event.target.value }))}>
                      <option value="">ERP ürünü seç</option>
                      {data.products.map((product) => <option key={product.id} value={product.id}>{product.name} · {product.sku}</option>)}
                    </select>
                    {selectedProduct && (selectedProduct.imageUrl ? <img src={selectedProduct.imageUrl} alt={selectedProduct.name} loading="lazy" /> : <span className="marketplace-product-image-empty"><Package size={15} /></span>)}
                  </div>
                  <button className="primary-button" disabled={busy || !selected[key]} onClick={() => void save(marketplace_sku)}>Eşleştir</button>
                </div>
              );
            })}
          </div>
        ) : <div className="marketplace-empty">Eşleştirilmeyi bekleyen ürün yok.</div>}
      </section>

      <section className="catalog-panel">
        <div className="catalog-heading"><div><h2>Aktif eşleştirmeler <span className="table-count">{data.mappings.length}</span></h2></div></div>
        {data.mappings.length ? (
          <div className="marketplace-table-wrap">
            <table className="product-table">
              <thead><tr><th>PAZARYERİ KODU</th><th>ERP ÜRÜNÜ</th><th></th></tr></thead>
              <tbody>{data.mappings.map((mapping) => (
                <tr key={mapping.id}>
                  <td>{mapping.marketplace_sku}{(marketplace === "shopify" || marketplace === "ikas") && <div>{data.catalog.find(v => v.marketplace_sku === mapping.marketplace_sku)?.title}</div>}</td>
                  <td><span className="marketplace-product-cell">{mapping.product_image_url ? <img src={mapping.product_image_url} alt="" loading="lazy" /> : <span className="marketplace-product-image-empty"><Package size={15} /></span>}<span>{mapping.product_name} · {mapping.product_sku}</span></span></td>
                  <td><button className="row-action" disabled={busy} onClick={() => void remove(mapping.id)} aria-label="Eşleştirmeyi kaldır"><Trash2 size={15} /></button></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        ) : <div className="marketplace-empty">Henüz aktif eşleştirme yok.</div>}
      </section>

      </>}
      {activeOrder && (
        <ModalBackdrop onClose={closeOrder}>
          <section className="product-modal marketplace-order-modal" role="dialog" aria-modal="true" aria-labelledby="marketplace-order-title">
            <div className="modal-header">
              <div>
                <span className="modal-icon"><Package size={18} /></span>
                <div>
                  <h2 id="marketplace-order-title">Sipariş {activeOrder.order_number || activeOrder.package_id}</h2>
                  <p>{platformName(marketplace)} · {orderLabel(activeOrder)}</p>
                </div>
              </div>
              <button className="icon-button" onClick={closeOrder} aria-label="Detay penceresini kapat"><X size={18} /></button>
            </div>
            <div className="marketplace-order-detail">
              <div className="marketplace-order-product">
                {activeOrder.product_image_url ? <img src={activeOrder.product_image_url} alt={activeOrder.product_name || activeOrder.marketplace_product_name || "Ürün"} /> : <span className="marketplace-order-image-empty"><Package size={25} /></span>}
                <div>
                  <strong>{activeOrder.product_name || activeOrder.marketplace_product_name || "Ürün bilgisi"}</strong>
                  {activeOrder.product_sku && <span>ERP stok kodu: {activeOrder.product_sku}</span>}
                  <span>Pazaryeri kodu: {activeOrder.marketplace_sku}</span>
                </div>
              </div>
              <div className="product-detail-grid marketplace-order-grid">
                <div className="product-detail-field"><span>Sipariş numarası</span><button className="marketplace-copy-value" onClick={() => void copyValue(activeOrder.order_number, "Sipariş numarası")}>{activeOrder.order_number || "—"}<Copy size={13} /></button></div>
                <div className="product-detail-field"><span>Paket numarası</span><strong>{activeOrder.package_id || "—"}</strong></div>
                <div className="product-detail-field"><span>Sipariş tarihi</span><strong>{activeOrder.order_date ? new Date(activeOrder.order_date).toLocaleString("tr-TR") : "—"}</strong></div>
                <div className="product-detail-field"><span>Müşteri</span><button className="marketplace-copy-value" onClick={() => void copyValue(activeOrder.customer_name, "Müşteri adı")}>{activeOrder.customer_name || "—"}<Copy size={13} /></button></div>
                <div className="product-detail-field"><span>Adet</span><strong>{activeOrder.quantity}</strong></div>
                <div className="product-detail-field"><span>Stok hareketi</span><strong>{activeOrder.stock_deducted ? "Kargoya verildiğinde düşüldü" : "Henüz stok düşmedi"}</strong></div>
                <div className="product-detail-field"><span>Kargoya teslim</span><strong>{activeOrder.shipped_at ? new Date(activeOrder.shipped_at).toLocaleString("tr-TR") : "—"}</strong></div>
                <div className="product-detail-field"><span>İptal tarihi</span><strong>{activeOrder.cancelled_at ? new Date(activeOrder.cancelled_at).toLocaleString("tr-TR") : "—"}</strong></div>
                <div className="product-detail-field"><span>İndirim</span><strong>{formatCurrency(activeOrder.discount_cents)}</strong></div>
                <div className="product-detail-field"><span>Birim fiyat</span><strong>{formatCurrency(activeOrder.unit_price_cents)}</strong></div>
                <div className="product-detail-field"><span>Satır toplamı</span><strong>{formatCurrency(activeOrder.unit_price_cents === null ? null : activeOrder.unit_price_cents * activeOrder.quantity)}</strong></div>
                <div className="product-detail-field"><span>Paket ürün adedi</span><strong>{activePackageLines.reduce((sum, order) => sum + order.quantity, 0)}</strong></div>
                <div className="product-detail-field"><span>Paket toplamı</span><strong>{formatCurrency(activeOrder.package_total_cents ?? activePackageTotal)}</strong></div>
                <div className="product-detail-field"><span>Barkod</span><strong>{activeOrder.barcode || "—"}</strong></div>
                <div className="product-detail-field"><span>Kargo firması</span><strong>{activeOrder.cargo_company || "—"}</strong></div>
                <div className="product-detail-field product-detail-notes"><span>Kargo takip numarası</span><strong>{activeOrder.tracking_number || "—"}</strong></div>
                <div className="product-detail-field product-detail-notes"><span>Gönderi numarası</span><strong>{activeOrder.shipment_number || "—"}</strong></div>
                {activePackageHasLoona && activeOrder.delivery_address && <div className="product-detail-field product-detail-notes marketplace-address-detail"><span>Teslimat adresi</span><button className="marketplace-copy-value" onClick={() => void copyValue(activeOrder.delivery_address, "Teslimat adresi")}>{activeOrder.delivery_address}<Copy size={13} /></button></div>}
                {activeOrder.tracking_url && <a className="marketplace-tracking-link" href={activeOrder.tracking_url} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Kargo takibini aç</a>}
              </div>
              {activePackageLines.length > 1 && <div className="marketplace-package-lines"><h3>Paketteki ürünler</h3>{activePackageLines.map((order) => <div key={order.id}><span>{order.marketplace_product_name || order.product_name || order.marketplace_sku}</span><small>{order.quantity} × {formatCurrency(order.unit_price_cents)}</small></div>)}</div>}
            </div>
          </section>
        </ModalBackdrop>
      )}
    </div>
  );
}

type Offer = {
  id: string;
  key: string;
  sku: string;
  barcode: string;
  title: string;
  stock: number | null;
  price: number | null;
  list: number | null;
  state: string;
  enabled: boolean;
  locked: boolean;
  revision: string;
  group: string;
};
const lira = (n: number | null) =>
  n === null
    ? "—"
    : (n / 100).toLocaleString("tr-TR", { style: "currency", currency: "TRY" });
const amount = (s: string) =>
  /^\d{1,8}([.,]\d{1,2})?$/.test(s)
    ? Math.round(Number(s.replace(",", ".")) * 100)
    : 0;
function Listings({ market, data }: { market: Marketplace; data: Snapshot }) {
  const [items, setItems] = useState<Offer[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [edit, setEdit] = useState<Offer | null>(null);
  const [sale, setSale] = useState(""),
    [list, setList] = useState("");
  const [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  const [saving, setSaving] = useState(false);
  const url = "/api/marketplaces/listings?marketplace=" + market;
  useEffect(() => {
    const c = new AbortController();
    fetch(url, { cache: "no-store", signal: c.signal })
      .then((r) => r.json())
      .then((b) => {
        if (c.signal.aborted) return;
        if (!b.items) throw Error(b.error || "Ürünler alınamadı.");
        setItems(
          (b.items as Offer[]).sort(
            (a, b) =>
              Number(b.state === "Satışta") - Number(a.state === "Satışta"),
          ),
        );
        setLoading(false);
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setError(e.message);
          setLoading(false);
        }
      });
    return () => c.abort();
  }, [url, refresh]);
  function reload() {
    setLoading(true);
    setError("");
    setEdit(null);
    setRefresh((n) => n + 1);
  }
  const rows = items.map((v) => {
    const p = data.catalog.find((c) => c.marketplace_sku === v.key);
    const mapping = data.mappings.find((c) => c.marketplace_sku === v.key);
    return {
      ...v,
      name: v.title || p?.title || mapping?.product_name || v.key,
      code: v.barcode || p?.barcode,
      erp: mapping?.product_sku,
      image: p?.image_url || mapping?.product_image_url || null,
    };
  });
  const groups = [
    "",
    ...new Set(rows.map((v) => v.state)),
    "İndirimli",
    "Fiyatsız",
    "Eşleşmemiş",
  ];
  const matches = (v: (typeof rows)[number], f: string) =>
    !f ||
    v.state === f ||
    (f === "İndirimli" && !!v.price && Number(v.list) > v.price) ||
    (f === "Fiyatsız" && !v.price) ||
    (f === "Eşleşmemiş" && !v.erp);
  const shown = rows.filter(
    (v) =>
      matches(v, filter) &&
      [v.name, v.sku, v.code, v.erp, v.id]
        .join(" ")
        .toLocaleLowerCase("tr")
        .includes(search.trim().toLocaleLowerCase("tr")),
  );
  const statusAction = (v: Offer) =>
    market === "trendyol"
      ? v.enabled
        ? "Arşivle"
        : "Arşivden çıkar"
      : market === "shopify"
        ? v.enabled
          ? "Taslağa al"
          : "Aktifleştir"
        : v.enabled
          ? "Satışa kapat"
          : "Satışa aç";
  async function save(v: (typeof rows)[number], priceChange: boolean) {
    const price = amount(sale),
      original = list ? amount(list) : null;
    if (priceChange && (!price || (list && (!original || original < price)))) {
      setError(
        "Geçerli bir fiyat girin. Liste fiyatı satış fiyatından düşük olamaz.",
      );
      return;
    }
    const detail = priceChange
      ? "Satış fiyatı " +
        lira(v.price) +
        " → " +
        lira(price) +
        (market !== "hepsiburada"
          ? "\nListe fiyatı " + lira(v.list) + " → " + lira(original || price)
          : "")
      : statusAction(v) +
        (["ikas", "shopify"].includes(market)
          ? " · Ürünün tüm varyantları etkilenecek."
          : market === "trendyol"
            ? " · Trendyol arşiv durumu değişecek."
            : "");
    if (
      !window.confirm(
        [
          platformName(market),
          v.name,
          v.sku || v.id,
          detail,
          "Mağazada bu değişikliği onaylıyor musun?",
        ].join("\n"),
      )
    )
      return;
    setSaving(true);
    setMessage("");
    setError("");
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: v.id,
          revision: v.revision,
          confirm: true,
          action: priceChange ? "price" : v.enabled ? "close" : "open",
          price,
          list: original,
        }),
      });
      const b = await r.json();
      if (!r.ok || b.error) throw Error(b.error || "İşlem tamamlanamadı.");
      setMessage(
        v.name +
          " · " +
          (b.ticket
            ? "İşlem sıraya alındı. Sonucu Yenile ile kontrol edin. İşlem no " +
              b.ticket
            : "İstek kabul edildi. Güncel durumu listeden kontrol edin."),
      );
      reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : "İşlem doğrulanamadı.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="catalog-panel offers">
      <div className="offers-head">
        <h2>
          {platformName(market)} ürünleri{" "}
          <span className="table-count">
            {shown.length} {market === "hepsiburada" ? "ilan" : "varyant"}
          </span>
        </h2>
        <input
          type="search"
          aria-label="Ürün ara"
          placeholder="Ürün, stok kodu veya barkod"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setEdit(null);
            setError("");
          }}
          disabled={saving || loading}
        />
        <button
          className="secondary-button"
          disabled={loading || saving}
          onClick={() => {
            setMessage("");
            reload();
          }}
        >
          <RefreshCw size={14} /> Yenile
        </button>
      </div>
      {market === "trendyol" && !loading && (
        <small style={{ padding: "0 20px 12px" }}>
          Arşiv dışı{" "}
          {new Set(items.filter((v) => v.enabled).map((v) => v.group)).size}{" "}
          ürün · Aşağıdaki sayılar arşiv dahil varyantları gösterir.
        </small>
      )}
      <div className="offers-tabs">
        {groups.map((f) => (
          <button
            key={f}
            disabled={saving || loading}
            aria-pressed={filter === f}
            onClick={() => {
              setFilter(f);
              setEdit(null);
              setError("");
            }}
          >
            {f || (market === "hepsiburada" ? "Tüm ilanlar" : "Tüm varyantlar")}{" "}
            <b>{rows.filter((v) => matches(v, f)).length}</b>
          </button>
        ))}
      </div>
      {message && <p role="status">{message}</p>}
      {error && !edit && <p role="alert">{error}</p>}
      {loading ? (
        <p>Mağazadan ürünler alınıyor…</p>
      ) : !shown.length && !error ? (
        <p>Bu filtrede ürün bulunamadı.</p>
      ) : (
        shown.map((v) => (
          <article key={v.id}>
            <div className="offer-row">
              <div className="offer-main">
                <MarketplaceProductThumb src={v.image} alt="" />
                <div>
                  <strong>{v.name}</strong>
                  <small>
                    {[v.sku, v.code, v.erp && "ERP " + v.erp]
                      .filter(Boolean)
                      .join(" · ") || v.id}
                  </small>
                </div>
              </div>
              <span className="offer-state" data-live={v.state === "Satışta"}>
                {v.state}
              </span>
              <div>
                <small>Stok</small>
                <strong>{v.stock ?? "—"}</strong>
              </div>
              <div>
                {v.price && v.list && v.list > v.price ? (
                  <small>
                    <s>{lira(v.list)}</s> −%
                    {Math.round(100 * (1 - v.price / v.list))}
                  </small>
                ) : (
                  <small>Satış fiyatı</small>
                )}
                <strong>{v.price ? lira(v.price) : "—"}</strong>
              </div>
              <button
                className="secondary-button"
                disabled={saving || v.locked}
                onClick={() => {
                  setEdit(edit?.id === v.id ? null : v);
                  setSale(v.price ? String(v.price / 100) : "");
                  setList(
                    v.list && v.list > Number(v.price)
                      ? String(v.list / 100)
                      : "",
                  );
                  setError("");
                  setMessage("");
                }}
              >
                {v.locked ? "Kısıtlı" : edit?.id === v.id ? "Vazgeç" : "Yönet"}
              </button>
            </div>
            {edit?.id === v.id && (
              <div className="offer-edit">
                <label>
                  Satış fiyatı (₺)
                  <input
                    inputMode="decimal"
                    value={sale}
                    onChange={(e) => setSale(e.target.value)}
                  />
                </label>
                {market !== "hepsiburada" && (
                  <label>
                    Liste fiyatı (₺)
                    <input
                      inputMode="decimal"
                      placeholder="İndirim yok"
                      value={list}
                      onChange={(e) => setList(e.target.value)}
                    />
                  </label>
                )}
                <button
                  className="primary-button"
                  disabled={
                    saving ||
                    !amount(sale) ||
                    (amount(sale) === v.price &&
                      (amount(list) || v.price) === (v.list || v.price))
                  }
                  onClick={() => void save(v, true)}
                >
                  Fiyatı güncelle
                </button>
                <button
                  className="secondary-button"
                  disabled={saving}
                  onClick={() => void save(v, false)}
                >
                  {statusAction(v)}
                </button>
                {market !== "hepsiburada" && (
                  <small style={{ flexBasis: "100%" }}>
                    Liste fiyatını boş bırakırsanız indirim kaldırılır.
                  </small>
                )}
                {error && <p role="alert">{error}</p>}
              </div>
            )}
          </article>
        ))
      )}
    </section>
  );
}
