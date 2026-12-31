"use client";

import { CalendarDays, Camera, Check, ChevronLeft, ChevronRight, Download, ExternalLink, FileText, Mail, Plus, RefreshCw, Search, Wrench, X } from "lucide-react";
import { createPortal } from "react-dom";
import { CSSProperties, FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { buildLoonaWorkbook } from "@/features/loona/xlsx";
import { LOONA_MARKETPLACE_PREFILL_KEY, LoonaMarketplacePrefill } from "@/features/loona/marketplace-prefill";

type Page = "home" | "create" | "search" | "all" | "service" | "report";
type ServiceSource = "all" | "bizden" | "harici";
type ServiceOperation = { islem: string; parca: string; test: string };
type Fault = { id: string; bildirim: string; gecmis: boolean; serviseGelis: string; tekrarGonderim: string; tur: string; sebep: string; durum: string; islemler: ServiceOperation[]; servis: Record<string, string> };
type Service = { urun?: string; formTarihi?: string; serviseGelis?: string; tekrarGonderim?: string; sure?: string; onarim?: string; cihaz?: string; garanti?: string; ucret?: string; yetkili?: string; arizalar?: Fault[] };
type Visit = { id: string; version: string; createdAt: string; data: { customer: Record<string, string>; servis: Service } };
type Device = { adSoyad: string; firmaAdi: string; telefon: string; adres: string; seriNo: string; platform: string; email: string; siparisTarihi: string; gonderimTarihi: string; bildirilenArizalar: string; yapilanIslemler: string; siparisNo: string; servis: Service; kayitId: string; olusturma: string; surum: string; satir: number; basvurular: Visit[] };
type CompanyGroup = { firmaGrubu: true; firmaKey: string; adSoyad: string; adet: number; servisAdet: number };
type ListedRecord = Device | CompanyGroup;
type RecordResult = { total: number; cardTotal: number; platformCounts: { label: string; count: number }[]; rows: ListedRecord[]; nextOffset: number | null };
type Activity = { id: string; activity_type: string; customer_name: string; serial_number: string; platform_label: string; changed_fields: string; occurred_at: string };
type MailItem = { uid: number; subject: string; from: string; date: string; unread: boolean; answered: boolean };
type SentReply = { uid: number; from: string; to: string; date: string; body: string; html: string };
type MailDetails = MailItem & { to: string; body: string; html: string; images: { name: string; url: string }[]; imageNotice: boolean; replies: SentReply[] };
type Report = { today: string; selectedYear: number | null; availableYears: number[]; updated: string; totals: { day: number; week: number; month: number; year: number }; platforms: { name: string; day: number; week: number; month: number; year: number; allTime: number }[]; trend: { key: string; count: number }[]; allTime: number; lifetimeTotal: number; records: { total: number }; service: { devices: number; visits: number; faults: number; pending: number; resolved: number; needsAttention: number; legacy: number }; externalService: { records: number; devices: number; visits: number; faults: number; pending: number; resolved: number; needsAttention: number; legacy: number } };
type Draft = { adSoyad: string; telefon: string; adres: string; seriNo: string; platform: string; firmaAdi: string; email: string; siparisNo: string; siparisTarihi: string; gonderimTarihi: string; bildirilenArizalar: string; yapilanIslemler: string; servis: Service };
type OcrWorker = { recognize(input: File | HTMLCanvasElement): Promise<{ data: { text: string } }>; setParameters(params: { tessedit_pageseg_mode: string }): Promise<void>; terminate(): Promise<void> };
type OcrWindow = Window & { Tesseract?: { createWorker(language: string, oem: number, options?: { logger?: (event: { status?: string; progress?: number }) => void }): Promise<OcrWorker> } };
let ocrLibrary: Promise<NonNullable<OcrWindow["Tesseract"]>> | null = null;
let ocrWorkerPromise: Promise<OcrWorker> | null = null;
let activeOcrProgress: ((event: { status?: string; progress?: number }) => void) | null = null;
let ocrJobQueue: Promise<void> = Promise.resolve();
let serialBarcodeDetector: { detect(source: ImageBitmap | HTMLCanvasElement): Promise<{ rawValue?: string }[]> } | null = null;
const loadOcrLibrary = async () => {
  const win = window as OcrWindow;
  if (win.Tesseract) return win.Tesseract;
  ocrLibrary ??= new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
    script.async = true;
    script.onload = () => win.Tesseract ? resolve(win.Tesseract) : reject(new Error("OCR kütüphanesi yüklenemedi."));
    script.onerror = () => reject(new Error("OCR kütüphanesi yüklenemedi."));
    document.head.appendChild(script);
  });
  return ocrLibrary.catch((error) => { ocrLibrary = null; throw error; });
};
const getSerialOcrWorker = async () => {
  ocrWorkerPromise ??= loadOcrLibrary().then((library) => library.createWorker("eng", 1, {
    logger: (event) => activeOcrProgress?.(event),
  })).catch((error) => { ocrWorkerPromise = null; throw error; });
  return ocrWorkerPromise;
};
const runSerialOcrJob = async <T,>(progress: (event: { status?: string; progress?: number }) => void, job: () => Promise<T>) => {
  const queued = ocrJobQueue.then(async () => {
    activeOcrProgress = progress;
    try { return await job(); }
    finally { activeOcrProgress = null; }
  });
  ocrJobQueue = queued.then(() => undefined, () => undefined);
  return queued;
};
const extractSerialNumbers = (value: string) => {
  // The printed M004/KY + 12-character format uniquely identifies this Loona SN;
  // other product barcodes do not match this shape.
  const text = value.toUpperCase().replace(/[\u200B-\u200D]/g, "").replace(/\r?\n/g, " ");
  const found: string[] = [];
  const pattern = /(?:^|[^A-Z0-9])(M\s*[0O]\s*[0O]\s*4\s*[/\\|]?\s*K\s*Y\s*((?:[A-Z0-9]\s*){12}))(?![A-Z0-9])/g;
  for (const match of text.matchAll(pattern)) {
    const serial = match[1].replace(/\s/g, "").replace(/[\\|]/g, "/").replace(/^M[O0]{2}4/, "M004").replace(/^M004\/?KY/, "M004/KY");
    if (/^M004\/KY[A-Z0-9]{12}$/.test(serial)) found.push(serial);
  }
  return [...new Set(found)];
};

const recognizeSerialImage = async (worker: OcrWorker, input: File | HTMLCanvasElement, thorough = true, pageMode = "11") => {
  const barcodeWindow = window as Window & { BarcodeDetector?: new () => { detect(source: ImageBitmap | HTMLCanvasElement): Promise<{ rawValue?: string }[]> } };
  if (barcodeWindow.BarcodeDetector) {
    let bitmap: ImageBitmap | null = null;
    try {
      const source = input instanceof HTMLCanvasElement ? input : (bitmap = await createImageBitmap(input));
      serialBarcodeDetector ??= new barcodeWindow.BarcodeDetector();
      const values = await serialBarcodeDetector.detect(source);
      const serials = [...new Set(values.map(({ rawValue }) => (rawValue || "").trim().toUpperCase()).filter((value) => /^M004\/KY[A-Z0-9]{12}$/.test(value)))];
      if (serials.length) return serials;
    } catch { /* Unsupported browser detector or barcode format; continue with text OCR. */ }
    finally { bitmap?.close(); }
  }
  await worker.setParameters({ tessedit_pageseg_mode: pageMode });
  const first = await worker.recognize(input);
  const firstMatches = extractSerialNumbers(first.data.text);
  if (firstMatches.length) return firstMatches;
  if (!thorough) return [];

  // Match the Apps Script fallback: retry the complete photo after grayscale,
  // contrast enhancement and upscaling instead of scanning arbitrary fragments.
  const bitmap = await createImageBitmap(input);
  try {
    const scale = Math.min(2.5, 2600 / bitmap.width, 2600 / bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return [];
    context.filter = "grayscale(1) contrast(1.35)";
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    context.filter = "none";
    for (const pageMode of ["6", "7"]) {
      await worker.setParameters({ tessedit_pageseg_mode: pageMode });
      const retry = await worker.recognize(canvas);
      const matches = extractSerialNumbers(retry.data.text);
      if (matches.length) return matches;
    }
    return [];
  } finally {
    bitmap.close();
  }
};

const platforms = ["Shopify", "ikas", "Trendyol", "Hepsiburada", "Kurumsal"];
const monthNames = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];
const logoByPlatform: Record<string, string> = { shopify: "/platform-logos/shopify.svg?v=2", ikas: "/platform-logos/ikas.svg?v=2", trendyol: "/platform-logos/trendyol.svg?v=2", hepsiburada: "/platform-logos/hepsiburada.svg", "d&r": "/platform-logos/dr.svg", rxdynamic: "/platform-logos/rxdynamic.svg" };
const blankService = (): Service => ({ urun: "Loona Petbot", formTarihi: "", serviseGelis: "", tekrarGonderim: "", sure: "", onarim: "", cihaz: "", garanti: "", ucret: "", yetkili: "", arizalar: [] });
const blankDraft = (): Draft => ({ adSoyad: "", telefon: "", adres: "", seriNo: "", platform: "", firmaAdi: "", email: "", siparisNo: "", siparisTarihi: "", gonderimTarihi: "", bildirilenArizalar: "", yapilanIslemler: "", servis: blankService() });
const isoToday = () => { const now = new Date(); return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`; };
const formatDate = (value?: string) => { if (!value) return "Belirtilmemiş"; const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? `${match[3]}.${match[2]}.${match[1]}` : value; };
const formatDateInput = (value: string) => { if (!value) return ""; const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); return match ? `${match[3]}/${match[2]}/${match[1]}` : value; };
const parseDateInput = (value: string) => { const match = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})$/.exec(value.trim()); if (!match) return ""; const day = Number(match[1]), month = Number(match[2]), year = Number(match[3]), date = new Date(year, month - 1, day); return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}` : ""; };
const serviceDurationDays = (start: string, end: string) => { const parse = (value: string) => { const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value); if (!match) return null; const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]), time = Date.UTC(year, month - 1, day); const date = new Date(time); return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null; }; const from = parse(start), to = parse(end); return from === null || to === null || to < from ? "" : String(Math.max(1, (to - from) / 86400000)); };
const normalizeCompany = (value: string) => value.normalize("NFKD").replace(/[^a-z0-9]/gi, "").toLocaleLowerCase("en-US");
const escapeHtml = (value: unknown) => String(value ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
const hasService = (record: Device) => Boolean(record.bildirilenArizalar || record.yapilanIslemler || record.servis?.arizalar?.length || record.basvurular?.length || Object.entries(record.servis || {}).some(([key, value]) => key !== "urun" && key !== "arizalar" && Boolean(value)));
class SerialConflict extends Error {
  constructor(readonly serial: string) { super("Seri numarası zaten kayıtlı."); }
}

const rpc = async <T,>(method: string, ...args: unknown[]): Promise<T> => { const response = await fetch("/api/loona/rpc", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ method, args }) }); const data = await response.json() as { result?: T; error?: string; duplicateSerial?: string };
  if (data.duplicateSerial) throw new SerialConflict(data.duplicateSerial);
  if (!response.ok) throw new Error(data.error || "İşlem tamamlanamadı."); return data.result as T; };

function Logo({ name, className = "" }: { name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  const key = normalizeCompany(name), src = key === "dr" ? logoByPlatform["d&r"] : key === "rxdynamic" ? logoByPlatform.rxdynamic : logoByPlatform[key];
  useEffect(() => setFailed(false), [src]);
  return src && !failed ? <img className={`loona-logo ${className}`} src={src} alt={name} onError={() => setFailed(true)} /> : <span className="loona-platform-text">{name || "Belirtilmemiş"}</span>;
}

function DateField({ label, value, onChange, required = false }: { label: string; value: string; onChange(value: string): void; required?: boolean }) {
  const [display, setDisplay] = useState(formatDateInput(value));
  const dateInputRef = useRef<HTMLInputElement>(null);
  useEffect(() => setDisplay(formatDateInput(value)), [value]);
  const openPicker = () => {
    const input = dateInputRef.current;
    if (!input) return;
    try { if ("showPicker" in input && typeof input.showPicker === "function") input.showPicker(); else { input.focus(); input.click(); } }
    catch { input.focus(); input.click(); }
  };
  return <label className="loona-field">{label}<span className="loona-date-input"><input inputMode="numeric" placeholder="GG/AA/YYYY" value={display} required={required} onChange={(event) => { const next = event.target.value; setDisplay(next); onChange(parseDateInput(next)); }} /><span className="loona-native-date-wrap"><button type="button" aria-label={`${label}, takvimi aç`} title="Takvimden seç" onClick={openPicker}><CalendarDays size={17} /></button><input ref={dateInputRef} aria-label={`${label}, takvimden seç`} tabIndex={-1} type="date" value={value} onChange={(event) => { onChange(event.target.value); setDisplay(formatDateInput(event.target.value)); }} /></span></span></label>;
}

type SelectOption = { value: string; label: string };
function LoonaSelect({ value, onChange, options, ariaLabel }: { value: string; onChange(value: string): void; options: SelectOption[]; ariaLabel: string }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(Math.max(0, options.findIndex((option) => option.value === value)));
  const [opensUp, setOpensUp] = useState(false);
  const [menuStyle, setMenuStyle] = useState<CSSProperties>({});
  const rootRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const close = () => setOpen(false);
  const show = (index = selectedIndex) => {
    setActive(index);
    const bounds = triggerRef.current?.getBoundingClientRect();
    if (bounds) {
      const below = window.innerHeight - bounds.bottom - 16;
      const above = bounds.top - 16;
      const expandUp = below < 210 && above > below;
      const maxHeight = Math.max(100, Math.min(260, (expandUp ? above : below) - 12));
      setOpensUp(expandUp);
      setMenuStyle({ position: "fixed", left: bounds.left, width: bounds.width, maxHeight, ...(expandUp ? { top: "auto", bottom: window.innerHeight - bounds.top + 6 } : { top: bounds.bottom + 6, bottom: "auto" }) });
    }
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => { if (!rootRef.current?.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) close(); };
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") { event.stopPropagation(); close(); triggerRef.current?.focus(); } };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => { document.removeEventListener("pointerdown", onPointerDown); document.removeEventListener("keydown", onKeyDown); };
  }, [open]);
  useEffect(() => { if (open) optionRefs.current[active]?.focus(); }, [open, active]);
  const moveActive = (index: number) => setActive((index + options.length) % options.length);
  return <div className={`loona-select${open ? " is-open" : ""}${opensUp ? " opens-up" : ""}`} ref={rootRef}>
    <button ref={triggerRef} className="loona-select-trigger" type="button" aria-label={ariaLabel} aria-haspopup="listbox" aria-expanded={open} onClick={() => open ? close() : show()} onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); if (!open) show(event.key === "ArrowDown" ? selectedIndex : Math.max(0, selectedIndex - 1)); else moveActive(active + (event.key === "ArrowDown" ? 1 : -1)); }
      else if ((event.key === "Enter" || event.key === " ") && !open) { event.preventDefault(); show(); }
    }}><span>{options.find((option) => option.value === value)?.label || options[0]?.label || "Seçin"}</span><ChevronLeft size={16} className="loona-select-chevron" /></button>
    {open && typeof document !== "undefined" && createPortal(<div ref={menuRef} className="loona-select-menu" style={menuStyle} role="listbox" aria-label={ariaLabel}>{options.map((option, index) => <button key={`${option.value}-${index}`} ref={(element) => { optionRefs.current[index] = element; }} type="button" role="option" aria-selected={option.value === value} className={`loona-select-option${index === active ? " is-active" : ""}`} onClick={() => { onChange(option.value); close(); triggerRef.current?.focus(); }} onKeyDown={(event) => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); moveActive(active + (event.key === "ArrowDown" ? 1 : -1)); }
      else if (event.key === "Home" || event.key === "End") { event.preventDefault(); moveActive(event.key === "Home" ? 0 : options.length - 1); }
      else if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onChange(option.value); close(); triggerRef.current?.focus(); }
      else if (event.key === "Escape") { event.preventDefault(); close(); triggerRef.current?.focus(); }
    }}>{option.label}{option.value === value && <span aria-hidden="true">✓</span>}</button>)}</div>, document.body)}
  </div>;
}

function SerialField({ label = "Seri Nu (S/N)", value, onChange }: { label?: string; value: string; onChange(value: string): void }) {
  const [scanStatus, setScanStatus] = useState("");
  const [fileElement, setFileElement] = useState<HTMLInputElement | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [cameraError, setCameraError] = useState("");
  const [liveScanStatus, setLiveScanStatus] = useState("");
  const [detectedSerial, setDetectedSerial] = useState("");
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  useEffect(() => {
    const video = videoRef.current;
    const frame = canvasRef.current;
    if (!cameraStream || !video || !frame) return;
    let cancelled = false;
    let timer: number | undefined;
    let worker: OcrWorker | null = null;
    let failedFrames = 0;
    video.srcObject = cameraStream;
    void video.play().catch(() => setCameraError("Kamera \u00f6nizlemesi ba\u015flat\u0131lamad\u0131."));

    const scanLiveCamera = async () => {
      try {
        worker = await runSerialOcrJob((event) => {
          if (!cancelled && event.status === "recognizing text") setLiveScanStatus(`Canl\u0131 kamera taran\u0131yor \u00b7 %${Math.round((event.progress || 0) * 100)}`);
        }, getSerialOcrWorker);
        while (!cancelled) {
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && video.videoWidth && video.videoHeight) {
            frame.width = video.videoWidth;
            frame.height = video.videoHeight;
            const context = frame.getContext("2d");
            if (context) {
              context.drawImage(video, 0, 0, frame.width, frame.height);
              // Rotate OCR page modes on live frames but keep each frame to one pass.
              const pageMode = ["11", "6", "7"][failedFrames % 3];
              const serials = await runSerialOcrJob((event) => {
                if (!cancelled && event.status === "recognizing text") setLiveScanStatus(`Canl\u0131 kamera taran\u0131yor \u00b7 %${Math.round((event.progress || 0) * 100)}`);
              }, () => recognizeSerialImage(worker as OcrWorker, frame, false, pageMode));
              if (cancelled) break;
              if (serials.length === 1) {
                failedFrames = 0;
                setDetectedSerial(serials[0]);
                setLiveScanStatus("Seri numaras\u0131 bulundu. Onay i\u015faretine bas\u0131n.");
                setCameraStream(null);
                break;
              }
              failedFrames += 1;
              setLiveScanStatus(serials.length > 1 ? "Birden fazla Loona seri numaras\u0131 g\u00f6r\u00fcld\u00fc." : "S/N etiketi aran\u0131yor. Etiket kadraj\u0131n herhangi bir yerinde olabilir.");
            }
          }
          await new Promise<void>((resolve) => { timer = window.setTimeout(resolve, 350); });
        }
      } catch (cause) {
        if (!cancelled) setLiveScanStatus(cause instanceof Error ? cause.message : "Canl\u0131 tarama ba\u015flat\u0131lamad\u0131.");
      }
    };
    void scanLiveCamera();
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearTimeout(timer);
      cameraStream.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
    };
  }, [cameraStream]);
  const readPhoto = async (file?: File) => {
    if (!file) return;
    setScanStatus("Foto\u011fraf okunuyor\u2026");
    try {
      const serials = await runSerialOcrJob((event) => {
        if (event.status) setScanStatus(event.status === "recognizing text" ? `Metin okunuyor \u00b7 %${Math.round((event.progress || 0) * 100)}` : "OCR haz\u0131rlan\u0131yor\u2026");
      }, async () => recognizeSerialImage(await getSerialOcrWorker(), file));
      if (serials.length !== 1) throw new Error(serials.length ? "Foto\u011frafta birden fazla seri numaras\u0131 bulundu." : "Seri numaras\u0131 net okunamad\u0131. Numaray\u0131 yak\u0131nla\u015ft\u0131r\u0131p yeniden deneyin.");
      setDetectedSerial(serials[0]);
      setLiveScanStatus("Foto\u011frafta seri numaras\u0131 bulundu. Onay i\u015faretine bas\u0131n.");
      setCameraOpen(true);
    } catch (cause) {
      setScanStatus(cause instanceof Error ? cause.message : "Seri numaras\u0131 okunamad\u0131.");
    }
    if (fileElement) fileElement.value = "";
  };
  const openCamera = async () => {
    setCameraError("");
    setDetectedSerial("");
    setLiveScanStatus("Etiketi g\u00f6r\u00fcnt\u00fcn\u00fcn herhangi bir yerinde g\u00f6sterin.");
    if (!navigator.mediaDevices?.getUserMedia) { setCameraError("Canl\u0131 kamera bu taray\u0131c\u0131da kullan\u0131lam\u0131yor. Foto\u011fraf y\u00fckleyebilirsiniz."); setCameraOpen(true); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      setCameraStream(stream);
      setCameraOpen(true);
    } catch (cause) {
      const name = cause instanceof DOMException ? cause.name : "";
      setCameraError(name === "NotAllowedError" || name === "SecurityError" ? "Kamera izni verilmedi. Taray\u0131c\u0131 ayarlar\u0131ndan kamera iznini a\u00e7\u0131n." : name === "NotFoundError" ? "Bu cihazda kullan\u0131labilir kamera bulunamad\u0131." : "Kamera a\u00e7\u0131lamad\u0131. Foto\u011fraf y\u00fckleyerek devam edebilirsiniz.");
      setCameraOpen(true);
    }
  };
  const captureFrame = () => {
    const video = videoRef.current, canvas = document.createElement("canvas");
    if (!video || !video.videoWidth || !video.videoHeight) { setCameraError("Kamera g\u00f6r\u00fcnt\u00fcs\u00fc haz\u0131r de\u011fil; bir saniye sonra yeniden deneyin."); return; }
    canvas.width = video.videoWidth; canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (!context) { setCameraError("Kamera g\u00f6r\u00fcnt\u00fcs\u00fc i\u015flenemedi."); return; }
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => {
      setCameraStream(null); setCameraOpen(false);
      if (blob) void readPhoto(new File([blob], "seri-numarasi-kamera.jpg", { type: "image/jpeg" }));
      else setScanStatus("Kamera foto\u011fraf\u0131 al\u0131namad\u0131.");
    }, "image/jpeg", 0.94);
  };
  const confirmDetectedSerial = () => {
    if (!detectedSerial) return;
    onChangeRef.current(detectedSerial);
    setScanStatus("Seri numaras\u0131 kameradan okundu.");
    setDetectedSerial("");
    setCameraOpen(false);
    setCameraStream(null);
  };
  const closeCamera = () => { setCameraOpen(false); setCameraStream(null); setDetectedSerial(""); setLiveScanStatus(""); };
  return <>
    <label className="loona-field">{label}<span className="loona-serial-input"><input value={value} autoComplete="off" onChange={(event) => onChange(event.target.value)} /><button type="button" className="loona-icon-button" aria-label="Kamerayla foto&#287;raf &#231;ek" title="Kamerayla foto&#287;raf &#231;ekip seri numaras&#305;n&#305; okut" onClick={() => void openCamera()}><Camera size={18} /></button><input ref={setFileElement} className="loona-file-capture" type="file" accept="image/*" capture="environment" onChange={(event) => void readPhoto(event.target.files?.[0])} /></span>{scanStatus && <small className="loona-muted" role="status">{scanStatus}</small>}</label>
    {cameraOpen && createPortal(<div className="loona-camera-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeCamera(); }}><section className={`loona-camera-dialog${detectedSerial ? " has-result" : ""}`} role="dialog" aria-modal="true" aria-labelledby="loona-camera-title" onKeyDown={(event) => { if (event.key === "Escape") { event.stopPropagation(); closeCamera(); } }}><header><h2 id="loona-camera-title">Seri numaras&#305; okut</h2><button className="loona-icon-button" type="button" aria-label="Kameray&#305; kapat" autoFocus onClick={closeCamera}><X size={18} /></button></header>{cameraStream ? <div className="loona-camera-preview"><div className="loona-camera-scan-frame"><video ref={videoRef} autoPlay muted playsInline /></div><canvas ref={canvasRef} hidden /><p role="status">{liveScanStatus || "Etiketi g\u00f6r\u00fcnt\u00fcn\u00fcn herhangi bir yerinde g\u00f6stermen yeterli."}</p></div> : detectedSerial ? <div className="loona-camera-result"><Check size={28} aria-hidden="true" /><span>Bulunan seri numaras&#305;</span><strong>{detectedSerial}</strong><p>Do&#287;ruysa onay i&#351;aretine bas.</p></div> : <div className="loona-camera-unavailable"><Camera size={30} /><p>{cameraError || "Kamera ba\u015flat\u0131l\u0131yor\u2026"}</p></div>}<footer>{detectedSerial ? <><button type="button" className="loona-button loona-button-secondary" onClick={() => void openCamera()}><Camera size={17} /> Yeniden tara</button><button type="button" className="loona-button loona-button-primary" aria-label="Okunan seri numaras\u0131n\u0131 inputa aktar" onClick={confirmDetectedSerial}><Check size={18} /> Kullan</button></> : <><button type="button" className="loona-button loona-button-secondary" onClick={() => { closeCamera(); fileElement?.click(); }}>Foto&#287;raf y&#252;kle</button>{cameraStream && <button type="button" className="loona-button loona-button-primary" onClick={captureFrame}><Camera size={17} /> Foto&#287;raf&#305; &#231;ek ve okut</button>}</>}</footer></section></div>, document.body)}
  </>;
}

function FaultEditor({ value, onChange }: { value: Fault[]; onChange(value: Fault[]): void }) {
  const addFault = () => onChange([...value, { id: crypto.randomUUID(), bildirim: "", gecmis: false, serviseGelis: "", tekrarGonderim: "", tur: "", sebep: "", durum: "Devam ediyor", islemler: [], servis: { formTarihi: isoToday(), serviseGelis: "", tekrarGonderim: "", sure: "", onarim: "", cihaz: "", garanti: "", ucret: "", yetkili: "" } }]);
  const update = (index: number, patch: Partial<Fault>) => onChange(value.map((fault, i) => i === index ? { ...fault, ...patch } : fault));
  const updateOperation = (faultIndex: number, operationIndex: number, key: keyof ServiceOperation, fieldValue: string) => onChange(value.map((fault, i) => i === faultIndex ? { ...fault, islemler: (fault.islemler || []).map((operation, oi) => oi === operationIndex ? { ...operation, [key]: fieldValue } : operation) } : fault));
  const fields: [keyof Fault["servis"], string][] = [["formTarihi", "Form tarihi"], ["serviseGelis", "Teknik servise geliş"], ["tekrarGonderim", "Müşteriye yeniden gönderim"], ["sure", "Arıza işlem süresi (gün)"], ["onarim", "Onarım durumu"], ["cihaz", "Cihaz durumu"], ["garanti", "Garanti türü"], ["ucret", "Ücret (TL)"], ["yetkili", "Teknik servis yetkilisi"]];
  return <section className="loona-fault-editor"><div className="loona-section-heading"><div><h3>Teknik servis · Arıza takibi</h3><p>Her arızanın servis bilgileri ayrı tutulur.</p></div><button className="loona-button loona-button-secondary" type="button" onClick={addFault}><Plus size={16} /> Yeni arıza ekle</button></div>{value.map((fault, index) => <article className="loona-fault-card" key={fault.id}><div className="loona-fault-card-heading"><strong>Arıza {index + 1}</strong><button type="button" className="loona-icon-button" aria-label="Arızayı kaldır" onClick={() => onChange(value.filter((_, i) => i !== index))}><X size={17} /></button></div><Field label="Arıza bildirimi" value={fault.bildirim} onChange={(value) => update(index, { bildirim: value })} multiline required /><div className="loona-fault-meta-grid"><label className="loona-field">Arıza türü<input value={fault.tur} onChange={(event) => update(index, { tur: event.target.value })} /></label><label className="loona-field">Durum<LoonaSelect ariaLabel="Arıza durumu" value={fault.durum} onChange={(durum) => update(index, { durum })} options={[{ value: "Devam ediyor", label: "Devam ediyor" }, { value: "Giderildi", label: "Giderildi" }, { value: "Giderilmedi", label: "Giderilmedi" }]} /></label><Field label="Olası sebep" className="loona-field-full" value={fault.sebep} onChange={(value) => update(index, { sebep: value })} multiline /></div><div className="loona-form-grid">{fields.map(([key, label]) => {
    if (key === "formTarihi") return <DateField key={key} label={label} value={fault.servis[key] || ""} onChange={(date) => update(index, { servis: { ...fault.servis, [key]: date } })} />;
    if (key === "serviseGelis" || key === "tekrarGonderim") return <DateField key={key} label={label} value={fault.servis[key] || fault[key] || ""} onChange={(date) => {
      const service = { ...fault.servis, [key]: date };
      const start = key === "serviseGelis" ? date : service.serviseGelis || fault.serviseGelis;
      const end = key === "tekrarGonderim" ? date : service.tekrarGonderim || fault.tekrarGonderim;
      service.sure = serviceDurationDays(start, end);
      update(index, { servis: service, ...(key === "serviseGelis" ? { serviseGelis: date } : { tekrarGonderim: date }) });
    }} />;
    if (key === "sure") return <Field key={key} label={label} value={serviceDurationDays(fault.servis.serviseGelis || fault.serviseGelis, fault.servis.tekrarGonderim || fault.tekrarGonderim) || fault.servis.sure || ""} onChange={() => {}} readOnly placeholder="Tarihlerden hesaplanır" />;
    return <Field key={key} label={label} value={fault.servis[key] || ""} onChange={(text) => update(index, { servis: { ...fault.servis, [key]: text } })} />;
  })}</div><div className="loona-section-heading loona-operation-heading"><h4>Yapılan işlemler</h4></div>{(fault.islemler || []).map((operation, operationIndex) => <div className="loona-operation-row" key={`${fault.id}-${operationIndex}`}><div className="loona-operation-fields"><Field label={`İşlem ${operationIndex + 1}`} value={operation.islem} onChange={(v) => updateOperation(index, operationIndex, "islem", v)} multiline /><Field label="Değiştirilen parça" value={operation.parca} onChange={(v) => updateOperation(index, operationIndex, "parca", v)} multiline /><Field label="Test ve sonuç" value={operation.test} onChange={(v) => updateOperation(index, operationIndex, "test", v)} multiline /></div></div>)}<div className="loona-operation-add"><button className="loona-button loona-button-secondary" type="button" onClick={() => update(index, { islemler: [...(fault.islemler || []), { islem: "", parca: "", test: "" }] })}><Plus size={15} /> İşlem ekle</button></div></article>)}{!value.length && <p className="loona-muted">Bu kayda teknik servis bilgisi eklenmedi.</p>}</section>;
}

function LoonaMailbox() {
  const [messages, setMessages] = useState<MailItem[]>([]);
  const [selected, setSelected] = useState<MailDetails | null>(null);
  const [total, setTotal] = useState(0);
  const [mailboxTotal, setMailboxTotal] = useState(0);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [answeredTotal, setAnsweredTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [filterUnread, setFilterUnread] = useState(false);
  const [filterUnanswered, setFilterUnanswered] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [replyOpen, setReplyOpen] = useState(false);
  const [replyDraft, setReplyDraft] = useState("");
  const [sentNotice, setSentNotice] = useState("");
  const [translatedText, setTranslatedText] = useState("");
  const [translating, setTranslating] = useState(false);

  const load = useCallback(async (nextOffset: number) => {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({
        offset: String(nextOffset),
        unread: String(filterUnread),
        unanswered: String(filterUnanswered),
      });
      const response = await fetch("/api/email/notifications?" + params.toString(), { cache: "no-store" });
      const data = await response.json() as {
        messages?: MailItem[];
        total?: number;
        mailboxTotal?: number;
        unreadTotal?: number;
        answeredTotal?: number;
        error?: string;
      };
      if (!response.ok) throw new Error(data.error || "E-postalar yüklenemedi.");
      setMessages(data.messages || []);
      setTotal(data.total || 0);
      setMailboxTotal(data.mailboxTotal || 0);
      setUnreadTotal(data.unreadTotal || 0);
      setAnsweredTotal(data.answeredTotal || 0);
      setOffset(nextOffset);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "E-postalar yüklenemedi.");
    } finally {
      setBusy(false);
    }
  }, [filterUnread, filterUnanswered]);

  useEffect(() => { void load(0); }, [load]);

  const openMessage = async (uid: number) => {
    const wasUnread = messages.some((message) => message.uid === uid && message.unread);
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/email/notifications?uid=" + uid, { cache: "no-store" });
      const data = await response.json() as { message?: MailDetails; error?: string };
      if (!response.ok || !data.message) throw new Error(data.error || "E-posta açılamadı.");
      setSelected({ ...data.message, unread: false });
      setReplyOpen(false);
      setReplyDraft("");
      setSentNotice("");
      setTranslatedText("");
      const nextOffset = filterUnread && wasUnread ? Math.min(offset, Math.floor(Math.max(0, total - 2) / 20) * 20) : offset;
      await load(nextOffset);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "E-posta açılamadı.");
    } finally {
      setBusy(false);
    }
  };

  const sendReply = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected || !replyDraft.trim()) return;
    const removesFromFilter = filterUnanswered && !selected.answered;
    setBusy(true);
    setError("");
    setSentNotice("");
    try {
      const response = await fetch("/api/email/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid: selected.uid, body: replyDraft }),
      });
      const data = await response.json() as { sent?: boolean; recipient?: string; answered?: boolean; sentCopySaved?: boolean; error?: string };
      if (!response.ok || !data.sent) throw new Error(data.error || "Yanıt gönderilemedi.");
      setSelected((current) => current ? { ...current, answered: true } : current);
      setSentNotice(data.sentCopySaved === false
        ? "Yanıt gönderildi ancak Gönderilenler klasörüne kaydedilemedi."
        : data.answered === false
        ? "Yanıt " + data.recipient + " adresine gönderildi; posta kutusu yanıt durumunu işaretleyemedi."
        : "Yanıt " + data.recipient + " adresine gönderildi.");
      setReplyDraft("");
      setReplyOpen(false);
      const nextOffset = removesFromFilter ? Math.min(offset, Math.floor(Math.max(0, total - 2) / 20) * 20) : offset;
      await load(nextOffset);
      const threadResponse = await fetch("/api/email/notifications?uid=" + selected.uid, { cache: "no-store" });
      const threadData = await threadResponse.json() as { message?: MailDetails };
      if (threadResponse.ok && threadData.message) setSelected(threadData.message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Yanıt gönderilemedi.");
    } finally {
      setBusy(false);
    }
  };

  const translateMessage = async () => {
    if (!selected || !selected.body.trim()) return;
    setTranslating(true);
    setError("");
    try {
      const response = await fetch("/api/email/notifications", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "translate", text: selected.body }),
      });
      const data = await response.json() as { translated?: string; error?: string };
      if (!response.ok || !data.translated) throw new Error(data.error || "Çeviri alınamadı.");
      setTranslatedText(data.translated);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Çeviri alınamadı.");
    } finally {
      setTranslating(false);
    }
  };

  const dateLabel = (value: string) => new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date(value));
  const closeMessage = () => { setSelected(null); setReplyOpen(false); setError(""); };

  return <>
    <section className="loona-panel loona-mailbox">
      <div className="loona-section-heading loona-mailbox-heading">
        <div>
          <h2><Mail size={19} /> Gelen e-postalar</h2>
          <p>{mailboxTotal} ileti · {unreadTotal} okunmamış · {answeredTotal} yanıtlandı</p>
        </div>
        <button className="loona-button loona-button-secondary" type="button" disabled={busy} onClick={() => void load(offset)}>
          <RefreshCw size={14} /> Yenile
        </button>
      </div>
      <div className="loona-mail-filters" aria-label="E-posta filtreleri">
        <button className={!filterUnread && !filterUnanswered ? "is-active" : ""} type="button" aria-pressed={!filterUnread && !filterUnanswered} onClick={() => { setFilterUnread(false); setFilterUnanswered(false); setOffset(0); }}>Tümü</button>
        <button className={filterUnread ? "is-active" : ""} type="button" aria-pressed={filterUnread} onClick={() => { setFilterUnread((current) => !current); setOffset(0); }}>Okunmamış ({unreadTotal})</button>
        <button className={filterUnanswered ? "is-active" : ""} type="button" aria-pressed={filterUnanswered} onClick={() => { setFilterUnanswered((current) => !current); setOffset(0); }}>Yanıtlanmamış ({mailboxTotal - answeredTotal})</button>
        {(filterUnread || filterUnanswered) && <span>{total} eşleşme</span>}
      </div>
      <div className="loona-mailbox-content" tabIndex={0} aria-label="E-posta listesi">
        {error && <p className="loona-mailbox-error" role="alert">{error}</p>}
        {messages.length ? <div className="loona-mail-list">
          {messages.map((message) => <button
            className={"loona-mail-row" + (message.unread ? " is-unread" : "")}
            key={message.uid}
            type="button"
            disabled={busy}
            onClick={() => void openMessage(message.uid)}
          >
            <span className="loona-mail-row-main">
              <strong>{message.subject}</strong>
              <small>{message.from}</small>
            </span>
            <span className="loona-mail-row-meta">
              <span className="loona-mail-statuses">
                <span className={"loona-mail-status" + (message.unread ? " is-unread" : "")}>{message.unread ? "Okunmadı" : "Okundu"}</span>
                <span className={"loona-mail-status" + (message.answered ? " is-answered" : "")}>{message.answered ? "Yanıtlandı" : "Yanıtlanmadı"}</span>
              </span>
              <time>{dateLabel(message.date)}</time>
            </span>
          </button>)}
        </div> : !busy && !error ? <p className="loona-muted">{filterUnread || filterUnanswered ? "Bu filtrelerle eşleşen e-posta yok." : "Gelen kutusunda ileti yok."}</p> : null}
      </div>
      <div className="loona-mail-pagination">
        <button className="loona-button loona-button-secondary" type="button" disabled={busy || offset === 0} onClick={() => void load(Math.max(0, offset - 20))}>
          <ChevronLeft size={15} /> Daha yeni
        </button>
        <span>{total ? (offset + 1) + "–" + Math.min(offset + messages.length, total) + " / " + total : ""}</span>
        <button className="loona-button loona-button-secondary" type="button" disabled={busy || offset + 20 >= total} onClick={() => void load(offset + 20)}>
          Daha eski <ChevronRight size={15} />
        </button>
      </div>
    </section>
    {selected && typeof document !== "undefined" && createPortal(
      <div className="loona-modal-backdrop loona-mail-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeMessage(); }}>
        <section className="loona-modal loona-mail-modal" role="dialog" aria-modal="true" aria-labelledby="loona-mail-modal-title" onKeyDown={(event) => { if (event.key === "Escape") closeMessage(); }}>
          <header>
            <div className="loona-mail-modal-heading">
              <h2 id="loona-mail-modal-title">{selected.subject}</h2>
              <p>{selected.from} · {dateLabel(selected.date)}</p>
            </div>
            <div className="loona-mail-modal-actions">
              <button className="loona-button loona-button-secondary loona-mail-translate-button" type="button" disabled={translating || !selected.body.trim()} onClick={() => translatedText ? setTranslatedText("") : void translateMessage()}>
                {translating ? "Çevriliyor…" : translatedText ? "Orijinali göster" : "Türkçeye çevir"}
              </button>
            <button className="loona-icon-button" type="button" aria-label="E-postayı kapat" autoFocus onClick={closeMessage}><X size={18} /></button>
            </div>
          </header>
          <div className="loona-modal-body loona-mail-modal-body">
            {error && <p className="loona-mailbox-error" role="alert">{error}</p>}
            <div className="loona-mail-modal-statuses">
              <span><strong>Okunma:</strong> Okundu</span>
              <span><strong>Yanıt:</strong> {selected.answered ? "Yanıtlandı" : "Yanıtlanmadı"}</span>
            </div>
            <div className="loona-mail-meta">
              <span><strong>Kimden:</strong> {selected.from}</span>
              <span><strong>Kime:</strong> {selected.to}</span>
            </div>
            {selected.imageNotice && <p className="loona-mail-image-note">E-postadaki URL görselleri ve ekli resimler burada görüntülenir.</p>}
            {translatedText ? <div className="loona-mail-translation"><strong>Türkçe çeviri</strong><p>{translatedText}</p></div> : selected.html ? <div className="loona-mail-html" dangerouslySetInnerHTML={{ __html: selected.html }} /> : <pre>{selected.body}</pre>}
            {selected.images.length > 0 && <div className="loona-mail-attachments"><h4>Ekli görseller</h4><div>{selected.images.map((image, index) => <figure key={image.name + "-" + index}><img src={image.url} alt={image.name} /><figcaption>{image.name}</figcaption></figure>)}</div></div>}
            <section className="loona-mail-thread" aria-label="Konuşma geçmişi">
              <h3>Konuşma geçmişi <span>{selected.replies.length} yanıt</span></h3>
              {selected.replies.length ? selected.replies.map((reply) => <article key={reply.uid}>
                <header><div><strong>{reply.from}</strong><small>Kime: {reply.to || selected.from}</small></div><time>{dateLabel(reply.date)}</time></header>
                {reply.html ? <div className="loona-mail-html" dangerouslySetInnerHTML={{ __html: reply.html }} /> : <pre>{reply.body || "İleti metni bulunamadı."}</pre>}
              </article>) : <p className="loona-muted">Bu e-postaya gönderilen kayıtlı yanıt bulunamadı.</p>}
            </section>
            {sentNotice && <p className="loona-mail-sent" role="status">{sentNotice}</p>}
            {replyOpen ? <form className="loona-mail-reply" onSubmit={sendReply}>
              <label htmlFor="loona-mail-reply-text">Yanıtınız</label>
              <textarea id="loona-mail-reply-text" value={replyDraft} onChange={(event) => setReplyDraft(event.target.value)} maxLength={20_000} rows={6} placeholder="Yanıtınızı yazın…" required />
              <div>
                <button className="loona-button loona-button-secondary" type="button" disabled={busy} onClick={() => setReplyOpen(false)}>Vazgeç</button>
                <button className="loona-button loona-button-primary" type="submit" disabled={busy || !replyDraft.trim()}>{busy ? "Gönderiliyor…" : "Yanıtı gönder"}</button>
              </div>
            </form> : <button className="loona-button loona-button-primary loona-mail-reply-button" type="button" onClick={() => setReplyOpen(true)}><Mail size={15} /> Yanıtla</button>}
          </div>
        </section>
      </div>,
      document.body,
    )}
  </>;
}
export function LoonaApp() {
  const [page, setPage] = useState<Page>("home");
  const [activity, setActivity] = useState<Activity[]>([]);
  const [activityError, setActivityError] = useState("");
  const [duplicates, setDuplicates] = useState<string[]>([]);
  const [draft, setDraft] = useState<Draft>(blankDraft);
  const bulkSerialNextId = useRef(1);
  const [bulkSerials, setBulkSerials] = useState([{ id: 0, value: "" }]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [error, setError] = useState("");
  const [query, setQuery] = useState({ adSoyad: "", telefon: "", email: "", siparisNo: "", seriNo: "" });
  const [searchResults, setSearchResults] = useState<Device[]>([]);
  const [searched, setSearched] = useState(false);
  const [records, setRecords] = useState<ListedRecord[]>([]);
  const [companyGroup, setCompanyGroup] = useState<CompanyGroup | null>(null);
  const [companyDevices, setCompanyDevices] = useState<Device[]>([]);
  const [companyNextOffset, setCompanyNextOffset] = useState<number | null>(null);
  const [companyServiceFilters, setCompanyServiceFilters] = useState<{ serviceOnly: boolean; pending: boolean; source: Exclude<ServiceSource, "all"> | "" }>({ serviceOnly: false, pending: false, source: "" });
  const [servicePendingRows, setServicePendingRows] = useState<ListedRecord[]>([]);
  const [serviceAllRows, setServiceAllRows] = useState<ListedRecord[]>([]);
  const [servicePendingNextOffset, setServicePendingNextOffset] = useState<number | null>(null);
  const [serviceAllNextOffset, setServiceAllNextOffset] = useState<number | null>(null);
  const [servicePendingTotal, setServicePendingTotal] = useState(0);
  const [serviceAllTotal, setServiceAllTotal] = useState(0);
  const [serviceSource, setServiceSource] = useState<ServiceSource>("all");
  const [serviceSourceCounts, setServiceSourceCounts] = useState({ all: 0, bizden: 0, harici: 0 });
  const [totalRecords, setTotalRecords] = useState(0);
  const [cardTotal, setCardTotal] = useState(0);
  const [platformCounts, setPlatformCounts] = useState<RecordResult["platformCounts"]>([]);
  const [recordQuery, setRecordQuery] = useState("");
  const [recordPlatform, setRecordPlatform] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [selected, setSelected] = useState<Device | null>(null);
  const [pdfFaultPickerOpen, setPdfFaultPickerOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [serviceVisit, setServiceVisit] = useState(false);
  const [editingVisit, setEditingVisit] = useState<Visit | null>(null);
  const [editDraft, setEditDraft] = useState<Draft>(blankDraft);
  const [visitDraft, setVisitDraft] = useState<Draft>(blankDraft);
  const [report, setReport] = useState<Report | null>(null);
  const [reportPeriod, setReportPeriod] = useState<number | "all">(0);

  useEffect(() => {
    const raw = sessionStorage.getItem(LOONA_MARKETPLACE_PREFILL_KEY);
    if (!raw) return;
    sessionStorage.removeItem(LOONA_MARKETPLACE_PREFILL_KEY);
    try {
      const prefill = JSON.parse(raw) as Partial<LoonaMarketplacePrefill>;
      setDraft({
        ...blankDraft(),
        adSoyad: typeof prefill.adSoyad === "string" ? prefill.adSoyad : "",
        telefon: typeof prefill.telefon === "string" ? prefill.telefon : "",
        email: typeof prefill.email === "string" ? prefill.email : "",
        adres: typeof prefill.adres === "string" ? prefill.adres : "",
        siparisNo: typeof prefill.siparisNo === "string" ? prefill.siparisNo : "",
        siparisTarihi: typeof prefill.siparisTarihi === "string" ? prefill.siparisTarihi : "",
        gonderimTarihi: typeof prefill.gonderimTarihi === "string" ? prefill.gonderimTarihi : "",
        platform: prefill.platform === "ikas" ? "ikas" : prefill.platform === "Shopify" ? "Shopify" : prefill.platform === "Hepsiburada" ? "Hepsiburada" : "Trendyol",
        seriNo: "",
      });
      setPage("create");
      window.history.pushState({ ...(window.history.state || {}), loonaPage: "create" }, "", window.location.href);
    } catch {
      // Ignore damaged one-time marketplace form data.
    }
  }, []);

  const refreshActivity = useCallback(async () => { try { setActivity(await rpc<Activity[]>("loonaHareketleriGetir", 8)); setActivityError(""); } catch (cause) { setActivity([]); setActivityError(cause instanceof Error ? cause.message : "Hareketler yüklenemedi."); } }, []);
  const loadRecords = useCallback(async (offset = 0, replace = true, q = recordQuery, platform = recordPlatform, onlyPending = pendingOnly) => {
    setBusy(true); setError("");
    try { const result = await rpc<RecordResult>("tumKayitlariGetir", offset, 30, { q, platform, bekleyenAriza: onlyPending }); setRecords((current) => replace ? result.rows : [...current, ...result.rows]); setTotalRecords(result.total); setCardTotal(result.cardTotal); setPlatformCounts(result.platformCounts || []); setNextOffset(result.nextOffset); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Kayıtlar yüklenemedi."); }
    finally { setBusy(false); }
  }, [recordQuery, recordPlatform, pendingOnly]);
  const loadServiceRecords = useCallback(async (pending: boolean, offset = 0, append = false) => {
    setBusy(true); setError("");
    try {
      const source = pending || serviceSource === "all" ? "" : serviceSource;
      const result = await rpc<RecordResult>("tumKayitlariGetir", offset, 30, { q: "", platform: "", servisIslemi: true, kaynak: source, bekleyenAriza: pending });
      if (pending) { setServicePendingRows((current) => append ? [...current, ...result.rows] : result.rows); setServicePendingNextOffset(result.nextOffset); setServicePendingTotal(result.total); }
      else { setServiceAllRows((current) => append ? [...current, ...result.rows] : result.rows); setServiceAllNextOffset(result.nextOffset); setServiceAllTotal(result.total); }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Teknik servis kayıtları yüklenemedi."); }
    finally { setBusy(false); }
  }, [serviceSource]);
  const loadReport = useCallback(async (scope: number | "all" = reportPeriod) => { setBusy(true); setError(""); try { const result = await rpc<Report>("siparisRaporu", scope || undefined); setReport(result); if (scope === 0) setReportPeriod(result.selectedYear ?? "all"); } catch (cause) { setError(cause instanceof Error ? cause.message : "Rapor yüklenemedi."); } finally { setBusy(false); } }, [reportPeriod]);

  useEffect(() => { void refreshActivity(); }, [refreshActivity]);
  useEffect(() => { if (page === "report") void loadReport(); }, [page, loadReport]);
  useEffect(() => {
    if (!window.history.state?.loonaPage && !window.history.state?.loonaModal) {
      window.history.replaceState({ ...(window.history.state || {}), loonaPage: page }, "", window.location.href);
    }
  }, [page]);
  useEffect(() => {
    const onPopState = (event: PopStateEvent) => {
      if (selected || companyGroup) { setSelected(null); setPdfFaultPickerOpen(false); setCompanyGroup(null); setEditing(false); setServiceVisit(false); setEditingVisit(null); return; }
      const next = (event.state as { loonaPage?: Page } | null)?.loonaPage;
      setPage(next || "home");
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [selected, companyGroup]);
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    if (selected || companyGroup) document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (selected || companyGroup) {
        if (window.history.state?.loonaModal) window.history.back();
        else { setSelected(null); setPdfFaultPickerOpen(false); setCompanyGroup(null); setEditing(false); setServiceVisit(false); setEditingVisit(null); }
      } else if (page !== "home") {
        if (window.history.state?.loonaPage) window.history.back();
        else setPage("home");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => { document.body.style.overflow = previousOverflow; window.removeEventListener("keydown", onKeyDown); };
  }, [selected, companyGroup, page]);

  const navigate = (next: Page) => { setError(""); setMessage(""); setSearched(false); if (next !== page) window.history.pushState({ ...(window.history.state || {}), loonaPage: next }, "", window.location.href); setPage(next); window.scrollTo({ top: 0, behavior: "smooth" }); };
  const openPendingRecords = () => navigate("service");
  const closeOverlay = () => { if (window.history.state?.loonaModal) { window.history.back(); return; } setSelected(null); setPdfFaultPickerOpen(false); setCompanyGroup(null); setEditing(false); setServiceVisit(false); setEditingVisit(null); };
  const setField = (key: keyof Draft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const searchRecords = async (event: FormEvent) => { event.preventDefault(); setBusy(true); setError(""); setSearched(true); try { const result = await rpc<Device[]>("kayitSorgula", query); setSearchResults(result); } catch (cause) { setSearchResults([]); setError(cause instanceof Error ? cause.message : "Sorgu tamamlanamadı."); } finally { setBusy(false); } };
  const viewDuplicate = async (serial: string) => {
    setBusy(true);
    try {
      openRecord(await rpc<Device>("seriKaydi", serial));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Kayıt açılamadı.");
    } finally { setBusy(false); }
  };
  const submitRecord = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(""); setMessage(""); setSuccessMessage("");
    setDuplicates([]);
    const payload = { ...draft, siparisTarihi: parseDateInput(draft.siparisTarihi) || draft.siparisTarihi, gonderimTarihi: parseDateInput(draft.gonderimTarihi) || draft.gonderimTarihi, servis: { ...draft.servis, urun: "Loona Petbot" } };
    const serials = bulkSerials.map(({ value }) => value.trim()).filter(Boolean);
    try {
      if (payload.platform === "Kurumsal" && serials.length) {
        const result = await rpc<{ saved: string[]; failed: string[]; duplicates?: string[] }>("kurumsalTopluKayit", payload, serials);
        if (result.failed.length) {
          setDuplicates(result.duplicates || []);
          setError(result.failed.filter(line => !result.duplicates?.some(serial => line.startsWith(serial + ": "))).join("\n"));
          if (result.saved.length) {
            setMessage(result.saved.length + " cihaz kaydedildi. Kalan seri numaralarını kontrol edin.");
            setBulkSerials(current => current.filter(item => !result.saved.includes(item.value.trim())));
            void refreshActivity();
          }
          return;
        }
        else setSuccessMessage(`${result.saved.length} cihaz kaydedildi.`);
      }
      else { await rpc("kayitEkle", payload); setSuccessMessage("Yeni kayıt oluşturuldu."); }
      setDraft(blankDraft()); setBulkSerials([{ id: bulkSerialNextId.current++, value: "" }]); void refreshActivity();
    } catch (cause) {
      if (cause instanceof SerialConflict) setDuplicates([cause.serial]);
      else setError(cause instanceof Error ? cause.message : "Kayıt oluşturulamadı.");
    }
    finally { setBusy(false); }
  };
  const openRecord = (record: Device) => { window.history.pushState({ ...(window.history.state || {}), loonaPage: page, loonaModal: true }, "", window.location.href); setCompanyGroup(null); setSelected(record); setPdfFaultPickerOpen(false); setEditing(false); setServiceVisit(false); };
  const openCompany = async (group: CompanyGroup, serviceFilter?: { serviceOnly: boolean; pending: boolean; source: Exclude<ServiceSource, "all"> | "" }) => { const filters = serviceFilter || { serviceOnly: false, pending: pendingOnly, source: "" }; setBusy(true); setError(""); try { const result = await rpc<{ total: number; rows: Device[]; nextOffset: number | null }>("kurumsalFirmaCihazlari", group.firmaKey, 0, { q: "", servisIslemi: filters.serviceOnly, kaynak: filters.source, bekleyenAriza: filters.pending }); window.history.pushState({ ...(window.history.state || {}), loonaPage: page, loonaModal: true }, "", window.location.href); setCompanyGroup(group); setCompanyDevices(result.rows); setCompanyNextOffset(result.nextOffset); setCompanyServiceFilters(filters); } catch (cause) { setError(cause instanceof Error ? cause.message : "Firma cihazları yüklenemedi."); } finally { setBusy(false); } };
  const openEdit = () => { if (!selected) return; const service = selected.servis || blankService(); setEditDraft({ adSoyad: selected.adSoyad || "", telefon: selected.telefon || "", adres: selected.adres || "", seriNo: selected.seriNo || "", platform: selected.platform || "", firmaAdi: selected.firmaAdi || "", email: selected.email || "", siparisNo: selected.siparisNo || "", siparisTarihi: selected.siparisTarihi || "", gonderimTarihi: selected.gonderimTarihi || "", bildirilenArizalar: selected.bildirilenArizalar || "", yapilanIslemler: selected.yapilanIslemler || "", servis: { ...blankService(), ...service } }); setEditing(true); };
  const saveEdit = async (event: FormEvent) => { event.preventDefault(); if (!selected) return; setBusy(true); setError(""); try { await rpc("kayitGuncelle", { ...editDraft, servis: editDraft.servis, kayitId: selected.kayitId, satir: selected.satir, orijinalSurum: selected.surum, orijinalSeriNo: selected.seriNo || "", orijinalAdSoyad: selected.adSoyad || "" }); closeOverlay(); void loadRecords(); void refreshActivity(); setSuccessMessage("Kayıt değişiklikleri kaydedildi."); } catch (cause) { setError(cause instanceof Error ? cause.message : "Kayıt güncellenemedi."); } finally { setBusy(false); } };
  const saveVisit = async (event: FormEvent) => { event.preventDefault(); if (!selected) return; setBusy(true); setError(""); try { await rpc("basvuruKaydet", { kayitId: selected.kayitId, surum: selected.surum }, { id: editingVisit?.id || "", version: editingVisit?.version || "", customer: { adSoyad: visitDraft.adSoyad, telefon: visitDraft.telefon, email: visitDraft.email, adres: visitDraft.adres, siparisNo: visitDraft.siparisNo, siparisTarihi: visitDraft.siparisTarihi }, servis: visitDraft.servis }); closeOverlay(); void loadRecords(); void refreshActivity(); setSuccessMessage(editingVisit ? "Teknik servis değişiklikleri kaydedildi." : "Teknik servis kaydı kaydedildi."); } catch (cause) { setError(cause instanceof Error ? cause.message : "Başvuru kaydedilemedi."); } finally { setBusy(false); } };

  const downloadExcel = async (method: "servisExcelOlustur" | "tumKayitExcelOlustur" | "teknikServisTekSayfaExcel") => {
    setBusy(true); setError("");
    try { const data = await rpc<{ sheets: { name: string; rows: unknown[][]; highlightedRows?: number[] }[] }>(method); if (!data.sheets?.length) throw new Error("İndirilecek veri bulunamadı."); const blob = buildLoonaWorkbook(data.sheets); const url = URL.createObjectURL(blob); const anchor = document.createElement("a"); anchor.href = url; anchor.download = `${method === "tumKayitExcelOlustur" ? "LOONA_Tum_Kayitlar" : "LOONA_Teknik_Servis"}_${isoToday()}.xlsx`; document.body.appendChild(anchor); anchor.click(); anchor.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 30000); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Dışa aktarma başarısız."); }
    finally { setBusy(false); }
  };
  const printRecord = async (record: Device, visitId = "", onlyRecord = false, faultId = "") => {
    const printWindow = window.open("", "_blank", "width=900,height=900");
    if (!printWindow) { setError("Yazdırma penceresine izin verin ve yeniden deneyin."); return; }
    setBusy(true); setError("");
    try {
      const result = await rpc<{ record: Device; filename: string }>("servisPdfOlustur", { kayitId: record.kayitId, satir: record.satir, surum: record.surum, basvuruId: visitId, sadeceKayit: onlyRecord });
      const printable = result.record;
      const selectedVisit = visitId ? printable.basvurular?.find((visit) => visit.id === visitId) : undefined;
      const service = selectedVisit?.data.servis || printable.servis || blankService();
      const fault = service.arizalar?.find((item) => item.id === faultId) || (faultId === "__service__" ? { id: faultId, bildirim: printable.bildirilenArizalar || "Arıza bilgisi girilmemiştir.", gecmis: false, serviseGelis: service.serviseGelis || "", tekrarGonderim: service.tekrarGonderim || "", tur: "", sebep: "", durum: service.onarim || "", islemler: [{ islem: printable.yapilanIslemler || "", parca: "", test: "" }], servis: service } : undefined);
      const customer = selectedVisit?.data.customer || printable;
      const serviceDetails = { ...service, ...(fault?.servis || {}) };
      const esc = (value: unknown) => escapeHtml(String(value ?? "Belirtilmemiş"));
      const field = (label: string, value: unknown) => `<div class="field"><small>${esc(label)}</small><strong>${esc(value || "Belirtilmemiş")}</strong></div>`;
      const escape = (value: unknown) => escapeHtml(value ?? "");
      const dateValue = (value?: string) => value ? formatDate(value) : "";
      const row = (label: string, value: unknown) => `<div class="data-row"><span>${label}</span><strong>${escape(value || "")}</strong></div>`;
      const operationText = (key: "islem" | "parca" | "test") => (fault?.islemler || []).map((item) => item[key]).filter(Boolean).join("\n");
      const calculatedDays = serviceDurationDays(fault?.serviseGelis || serviceDetails.serviseGelis || "", fault?.tekrarGonderim || serviceDetails.tekrarGonderim || "");
      const serviceDuration = calculatedDays || serviceDetails.sure || "";
      const repairAndDevice = [serviceDetails.onarim || fault?.durum, serviceDetails.cihaz].filter(Boolean).join(" / ");
      const html = `<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Teknik Servis Raporu</title><style>
@page{size:A4 portrait;margin:0}*{box-sizing:border-box}html,body{margin:0;padding:0;background:#fff;color:#252525;font-family:Arial,sans-serif}.sheet{width:210mm;height:297mm;padding:11mm 12mm 12mm;overflow:hidden;position:relative;background:#fff}.content{position:relative;z-index:1;width:100%;height:100%;transform-origin:top left}.top-swoosh,.bottom-swoosh{position:absolute;z-index:0;pointer-events:none}.top-swoosh{top:0;right:0;width:72mm;height:47mm}.bottom-swoosh{left:0;bottom:0;width:72mm;height:42mm}.header{position:relative;display:grid;grid-template-columns:1.04fr 1fr;align-items:center;gap:9mm;min-height:46mm;padding:1mm 3mm 5mm;border-bottom:1px solid #e2e2e2}.header-logo{width:66mm;height:25mm;object-fit:contain;object-position:left center}.title-block{padding:1mm 2mm 0 0;text-align:center}.title-block h1{margin:0;color:#292929;font-size:22pt;line-height:1.03;font-weight:800;letter-spacing:.3px}.date-pill{display:flex;justify-content:center;align-items:center;gap:1mm;min-height:9mm;margin:4mm 0 0 auto;padding:0 5mm;border-radius:6mm;background:#f1f1f1;color:#333;font-size:10pt;font-weight:700;width:65mm}.section{position:relative;margin-top:4mm}.section-head{height:10mm;display:flex;align-items:center;position:relative;padding-left:0}.section-head:before{content:"";position:absolute;inset:0 0 0 5mm;border:1px solid #e7e7e7;border-radius:6mm;background:linear-gradient(90deg,#f1f1f1,#f8f8f8)}.section-head b{position:relative;z-index:1;display:grid;place-items:center;flex:0 0 10mm;width:10mm;height:10mm;border:2px solid #fff;border-radius:50%;background:#f39216;color:#fff;font-size:14pt;font-weight:700}.section-head strong{position:relative;z-index:1;margin-left:2mm;padding-right:3mm;color:#292929;font-size:13pt;line-height:1.05;font-weight:700}.section-body{display:block;margin:2mm 0 0 5mm;padding:3mm 4mm;border:1px solid #e8e8e8;border-radius:4mm;background:#fff;box-shadow:0 1mm 3mm rgba(20,20,20,.035)}.section-icon,.divider{display:none}.section-icon svg{width:0;height:0;stroke:currentColor;fill:none}.rows{display:flex;flex-direction:column;gap:0;padding:0}.data-row{display:grid;grid-template-columns:49mm minmax(0,1fr);gap:3mm;align-items:start;min-height:7mm;padding:1.5mm 0;border-bottom:1px solid #ededed;font-size:10.2pt;line-height:1.2}.data-row:last-child{border-bottom:0}.data-row span{color:#707070;font-weight:600}.data-row strong{color:#292929;font-weight:500;white-space:pre-line;overflow-wrap:anywhere}.section-three .data-row{grid-template-columns:49mm minmax(0,1fr);font-size:9.7pt;min-height:7mm;padding:1.4mm 0}.sign-area{position:static;margin:4mm 0 0 auto;width:65mm;min-height:28mm;padding:2mm 4mm;border:0;border-radius:0;background:none;color:#292929;text-align:center;font-size:9.5pt;font-weight:700}.sign-area .sign-name{display:block;margin-top:13mm;color:#444;font-size:10.5pt;font-weight:600}.section-one .section-body,.section-two .section-body,.section-three .section-body{min-height:0}.section-three{margin-bottom:0}@media print{.sheet{height:297mm}}
</style></head><body><main class="sheet"><svg class="top-swoosh" viewBox="0 0 300 190" aria-hidden="true"><path d="M40 0C112 43 205 53 300 82" fill="none" stroke="#aaa" stroke-width="2"/><path d="M135 0C204 32 260 51 300 106" fill="none" stroke="#ff9800" stroke-width="16"/></svg><svg class="bottom-swoosh" viewBox="0 0 300 180" aria-hidden="true"><path d="M0 35C70 100 177 106 300 151" fill="none" stroke="#ff9800" stroke-width="16"/><path d="M50 92C133 126 215 135 300 163" fill="none" stroke="#aaa" stroke-width="3"/></svg><div class="content" id="content"><header class="header"><img class="header-logo" src="/loona-logo.png" alt="Loona"><div class="title-block"><h1>TEKN&#304;K SERV&#304;S<br>RAPORU</h1><div class="date-pill">Form Tarihi:&nbsp; ${escape(dateValue(serviceDetails.formTarihi))}</div></div></header><section class="section section-one"><div class="section-head"><b>1</b><strong>M&#252;&#351;teri Bilgileri</strong></div><div class="section-body"><div class="rows">${row("Ad Soyad:", customer.adSoyad)}${row("Telefon:", customer.telefon)}${row("E-Posta:", customer.email)}${row("Adres:", customer.adres || printable.adres)}${row("Sipari&#351; Tarihi:", dateValue(customer.siparisTarihi || printable.siparisTarihi))}</div></div></section><section class="section section-two"><div class="section-head"><b>2</b><strong>Servis Bilgileri</strong></div><div class="section-body"><div class="rows">${row("Servise Geli&#351; Tarihi:", dateValue(fault?.serviseGelis || serviceDetails.serviseGelis))}${row("Yeniden G&#246;nderim Tarihi:", dateValue(fault?.tekrarGonderim || serviceDetails.tekrarGonderim))}${row("&#304;&#351;lem S&#252;resi:", serviceDuration ? `${escape(serviceDuration)} ${String.fromCharCode(103, 252, 110)}` : "")}${row("Ar&#305;za T&#252;r&#252;:", fault?.tur)}${row("Onar&#305;m &amp; Cihaz Durumu:", repairAndDevice)}${row("Garanti:", serviceDetails.garanti)}${row("&#220;cret:", serviceDetails.ucret ? `${escape(serviceDetails.ucret)} TL` : "")}</div></div></section><section class="section section-three"><div class="section-head"><b>3</b><strong>Ar&#305;za ve Uygulanan &#304;&#351;lemler</strong></div><div class="section-body"><div class="rows">${row("Ar&#305;za Bildirimi:", fault?.bildirim)}${row("Olas&#305; Sebep:", fault?.sebep)}${row("Yap&#305;lan &#304;&#351;lemler:", operationText("islem"))}${row("De&#287;i&#351;tirilen Par&#231;alar:", operationText("parca"))}${row("Test ve Sonu&#231;:", operationText("test"))}</div></div></section><div class="sign-area">TEKN&#304;K SERV&#304;S YETK&#304;L&#304;S&#304;<span class="sign-name">${escape(serviceDetails.yetkili || "")}</span></div></div></main><script>window.onload=()=>{const s=document.querySelector('.sheet'),c=document.querySelector('#content');const limit=c.clientHeight;if(c.scrollHeight>limit){const scale=limit/c.scrollHeight;c.style.transform='scale('+scale+')';c.style.width=(100/scale)+'%'}window.print()}<\/script></body></html>`;
      printWindow.opener = null;
      printWindow.document.write(html);
      printWindow.document.close();
    } catch (cause) { printWindow.close(); setError(cause instanceof Error ? cause.message : "PDF hazırlanamadı."); }
    finally { setBusy(false); }
  };

  const printReport = (value: Report) => {
    const printWindow = window.open("", "_blank", "width=1000,height=900");
    if (!printWindow) { setError("Yazdırma penceresine izin verin ve yeniden deneyin."); return; }
    const table = (headers: string[], rows: unknown[][]) => `<table><thead><tr>${headers.map((header) => `<th>${escapeHtml(header)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
    const platformRows = value.platforms.map((platform) => [platform.name, platform.allTime, platform.day, platform.week, platform.month, platform.year]);
    const monthlyRows = value.trend.map((item) => [value.selectedYear === null ? item.key : monthNames[Number(item.key.slice(5)) - 1] || item.key, item.count]);
    printWindow.opener = null;
    printWindow.document.write(`<!doctype html><html lang="tr"><head><meta charset="utf-8"><title>Loona Durum Raporu</title><style>body{font:13px Arial,sans-serif;color:#20242c;margin:32px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:2px solid #cbd5e1;padding-bottom:12px}header img{width:95px}h1{font-size:23px;margin:0}h2{font-size:17px;margin:20px 0 10px}.meta{color:#64748b;margin:6px 0 18px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0}.stat{border:1px solid #cbd5e1;border-radius:7px;padding:12px}.stat strong{display:block;font-size:22px;margin-top:7px}table{width:100%;border-collapse:collapse;margin:8px 0 16px}th,td{padding:8px;border:1px solid #d8dee8;text-align:left}th{background:#edf2f7}.platform-page{break-before:page;page-break-before:always}.note{font-size:11px;color:#64748b}@media print{body{margin:12mm}}</style></head><body><section><header><h1>Loona Durum Raporu</h1><img src="/loona-logo.png" alt="Loona"></header><p class="meta">Rapor dönemi: ${value.selectedYear || "Tüm zamanlar"} · Hazırlandı: ${formatDate(value.today)}</p><div class="stats"><div class="stat">Firma satış / gönderim<strong>${value.allTime}</strong></div><div class="stat">Kayıt<strong>${value.records.total}</strong></div><div class="stat">Harici servis cihazı<strong>${value.externalService.devices}</strong></div><div class="stat">Teknik servis cihazı<strong>${value.service.devices}</strong></div></div><h2>Gönderim özeti</h2>${table(["Dönem", "Gönderilen cihaz"], [["Bugün", value.totals.day], ["Bu hafta", value.totals.week], ["Bu ay", value.totals.month], [value.selectedYear || "Seçilen dönem", value.totals.year]])}<h2>${value.selectedYear === null ? "Yıllık gönderim dağılımı" : "Aylık gönderim dağılımı"}</h2>${table([value.selectedYear === null ? "Yıl" : "Ay", "Gönderim"], monthlyRows)}<p class="note">Harici cihazlar platformu belirtilmemiş, başka yerden alınarak servis için getirilen kayıtlardır.</p></section><section class="platform-page"><header><h1>Platformlar</h1><img src="/loona-logo.png" alt="Loona"></header><p class="meta">Platformlara göre tüm zamanlar ve dönem dağılımı</p>${table(["Platform", "Tüm yıllar", "Bugün", "Bu hafta", "Bu ay", String(value.selectedYear || "Seçilen yıl")], platformRows)}<p class="note">Kurumsal platform kayıtları D&R ve RXDynamic olarak ayrı izlenir. Platformu belirtilmemiş harici cihazlar satış gönderim toplamlarına dahil edilmez.</p></section><script>window.onload=()=>window.print()<\/script></body></html>`);
    printWindow.document.close();
  };
  const nav = (title: string) => <button className="loona-back" type="button" onClick={() => navigate("home")}><ChevronLeft size={18} /> Ana Menü <span>{title}</span></button>;
  const recordFilter = useMemo(() => ({ q: recordQuery, platform: recordPlatform, pendingOnly }), [recordQuery, recordPlatform, pendingOnly]);
  const sortedPlatformCounts = useMemo(() => [...platformCounts].sort((a, b) => {
    const aUnspecified = a.label.toLocaleLowerCase("tr-TR").startsWith("belirtilmemiş");
    const bUnspecified = b.label.toLocaleLowerCase("tr-TR").startsWith("belirtilmemiş");
    return Number(aUnspecified) - Number(bUnspecified) || b.count - a.count || a.label.localeCompare(b.label, "tr");
  }), [platformCounts]);
  useEffect(() => { if (page !== "all") return; const timer = window.setTimeout(() => { void loadRecords(0, true, recordFilter.q, recordFilter.platform, recordFilter.pendingOnly); }, 240); return () => window.clearTimeout(timer); }, [recordFilter, page, loadRecords]);
  useEffect(() => {
    if (page !== "service") return;
    let active = true;
    setBusy(true); setError("");
    const base = { q: "", platform: "", servisIslemi: true };
    const selectedFilter = serviceSource === "all" ? base : { ...base, kaynak: serviceSource };
    Promise.all([
      rpc<RecordResult>("tumKayitlariGetir", 0, 30, { ...base, bekleyenAriza: true }),
      rpc<RecordResult>("tumKayitlariGetir", 0, 30, selectedFilter),
      rpc<RecordResult>("tumKayitlariGetir", 0, 1, { ...base, kaynak: "bizden" }),
      rpc<RecordResult>("tumKayitlariGetir", 0, 1, { ...base, kaynak: "harici" }),
      rpc<RecordResult>("tumKayitlariGetir", 0, 1, base),
    ]).then(([pendingResult, selectedResult, bizdenCount, hariciCount, allCount]) => {
      if (!active) return;
      setServicePendingRows(pendingResult.rows); setServicePendingNextOffset(pendingResult.nextOffset); setServicePendingTotal(pendingResult.total);
      setServiceAllRows(selectedResult.rows); setServiceAllNextOffset(selectedResult.nextOffset); setServiceAllTotal(selectedResult.total);
      setServiceSourceCounts({ all: allCount.total, bizden: bizdenCount.total, harici: hariciCount.total });
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : "Teknik servis kayıtları yüklenemedi."); }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [page, serviceSource]);

  const servicePdfFaults = selected ? [
    ...(selected.servis?.arizalar || []).map((fault, index) => ({ key: `record:${fault.id}`, visitId: "", faultId: fault.id, title: `Kayıt servisi · Arıza ${index + 1}`, summary: fault.bildirim || fault.tur || "Arıza ayrıntısı" })),
    ...(selected.basvurular || []).flatMap((visit, visitIndex) => (visit.data.servis.arizalar || []).map((fault, index) => ({ key: `${visit.id}:${fault.id}`, visitId: visit.id, faultId: fault.id, title: `Başvuru ${visitIndex + 1} · Arıza ${index + 1}`, summary: fault.bildirim || fault.tur || "Arıza ayrıntısı" }))),
  ] : [];
  if (selected && !servicePdfFaults.length && hasService(selected)) servicePdfFaults.push({ key: "record:__service__", visitId: "", faultId: "__service__", title: "Teknik servis ? Genel rapor", summary: selected.bildirilenArizalar || "Servis ?zeti" });

  return <main className="loona-app">
    {page === "home" && <><header className="loona-home-header"><img src="/loona-logo.png" alt="Loona" /><span>Loona Robot Köpek · Takip</span></header><section className="loona-home-cards" aria-label="Loona işlemleri"><HomeCard icon={<Plus />} title="Yeni Oluştur" detail="Müşteri ve seri numarası kaydet" onClick={() => { setDuplicates([]); setDraft(blankDraft()); navigate("create"); }} /><HomeCard icon={<Search />} title="Sorgula" detail="Mevcut müşteri kayıtlarını sorgula" onClick={() => navigate("search")} /><HomeCard icon={<span className="loona-list-icon">☷</span>} title="Tüm Kayıtlar" detail="Kayıtlı tüm müşterileri görüntüle" onClick={() => navigate("all")} /><HomeCard icon={<Wrench />} title="Teknik Servis" detail="Servis işlemi bulunan kayıtları görüntüle" onClick={() => navigate("service")} /><HomeCard icon={<span className="loona-list-icon">▥</span>} title="Durum Raporu" detail="Loona satış ve gönderim istatistikleri" onClick={() => navigate("report")} /></section><LoonaMailbox /><section className="loona-activity"><div className="loona-section-heading"><div><h2>Hareketler</h2><p>Yeni kayıtlar, güncellemeler ve teknik servis başvuruları</p></div></div>{activityError ? <p className="loona-muted">Hareketler şu anda yüklenemiyor.</p> : activity.length ? <div className="loona-activity-list">{activity.map((item) => { const changes = activityChanges(item.changed_fields); return <article key={item.id}><time>{new Intl.DateTimeFormat("tr-TR", { dateStyle: "short", timeStyle: "short" }).format(new Date(item.occurred_at))}</time><span>{activityLabel(item.activity_type)}</span><div className="loona-activity-person"><strong>{item.customer_name || "İsimsiz kayıt"}</strong><small>{item.serial_number || "Seri numarası belirtilmemiş"}</small><small className="loona-activity-platform">{item.platform_label || "Platform belirtilmemiş"}</small></div>{changes.length > 0 && <small className="loona-activity-changes">Düzenlenen: {changes.join(", ")}</small>}</article>; })}</div> : <p className="loona-muted">Henüz hareket yok.</p>}</section></>}

    {page === "create" && <>{nav("Yeni kayıt")}<PageHeading title="Yeni Kayıt Oluştur" detail="Müşteri ve cihaz bilgilerini girerek yeni kayıt oluşturun." /><InlineNotice message={message} error={error} /><form className="loona-form loona-panel" onSubmit={submitRecord}><RecordFields value={draft} onChange={setDraft} />{draft.platform === "Kurumsal" && <section className="loona-bulk-serials"><div className="loona-section-heading"><div><h3>Cihaz seri numaraları</h3><p>Her cihazı kamerayla okutabilir veya numarayı yazabilirsin.</p></div><button className="loona-button loona-button-secondary" type="button" onClick={() => setBulkSerials((current) => [...current, { id: bulkSerialNextId.current++, value: "" }])}><Plus size={16} /> Satır ekle</button></div><div className="loona-bulk-serial-list">{bulkSerials.map((item, index) => <div className="loona-bulk-serial-row" key={item.id}><SerialField label={`Cihaz ${index + 1} · Seri Nu (S/N)`} value={item.value} onChange={(value) => setBulkSerials((current) => current.map((entry) => entry.id === item.id ? { ...entry, value } : entry))} /><button className="loona-icon-button" type="button" aria-label={`Cihaz ${index + 1} seri numarasını kaldır`} title="Satırı kaldır" onClick={() => setBulkSerials((current) => current.length === 1 ? [{ ...current[0], value: "" }] : current.filter((entry) => entry.id !== item.id))}><X size={16} /></button></div>)}</div></section>}<FaultEditor value={draft.servis.arizalar || []} onChange={(faults) => setDraft((current) => ({ ...current, servis: { ...current.servis, arizalar: faults } }))} />
      {duplicates.filter(serial => draft.platform === "Kurumsal" && bulkSerials.some(item => item.value.trim())
        ? bulkSerials.some(item => item.value.trim() === serial)
        : draft.seriNo.trim() === serial).map(serial => (
        <div key={serial} className="loona-notice is-error loona-serial-conflict" role="alert">
          <span><strong>{serial}</strong> seri numarası zaten kayıtlı. Formdaki bilgileriniz korundu.</span>
          <button type="button" className="loona-button" disabled={busy} onClick={() => void viewDuplicate(serial)}>Kaydı görüntüle</button>
        </div>
      ))}
      <div className="loona-form-actions"><button className="loona-button loona-button-primary" disabled={busy}><Plus size={16} /> {busy ? "Kaydediliyor…" : "Kaydı Oluştur"}</button></div></form></>}

    {page === "search" && <>{nav("Sorgula")}<PageHeading title="Kayıt Sorgula" detail="Kayıtlı müşteriyi bulmak için en az bir alanı doldurun." /><form className="loona-form loona-panel" onSubmit={searchRecords}><div className="loona-form-grid"><Field label="Ad Soyad" value={query.adSoyad} onChange={(value) => setQuery((current) => ({ ...current, adSoyad: value }))} /><Field label="Telefon" value={query.telefon} onChange={(value) => setQuery((current) => ({ ...current, telefon: value }))} /><Field label="E-posta" type="email" value={query.email} onChange={(value) => setQuery((current) => ({ ...current, email: value }))} /><Field label="Sipariş Nu" value={query.siparisNo} onChange={(value) => setQuery((current) => ({ ...current, siparisNo: value }))} /><Field label="Seri Nu (S/N)" value={query.seriNo} onChange={(value) => setQuery((current) => ({ ...current, seriNo: value }))} /></div><div className="loona-form-actions"><button className="loona-button loona-button-primary" disabled={busy}><Search size={16} /> {busy ? "Sorgulanıyor…" : "Sorgula"}</button></div></form>{searched && (searchResults.length ? <><div className="loona-section-heading"><h2>Sonuçlar · {searchResults.length}</h2></div><RecordGrid rows={searchResults} onOpen={openRecord} /></> : !error && <p className="loona-empty">Eşleşen kayıt bulunamadı.</p>)}</>}

    {page === "all" && <>{nav("Tüm kayıtlar")}<div className="loona-list-heading"><div><h1>Tüm Kayıtlar</h1><span className="loona-count">{totalRecords} cihaz / kayıt · {cardTotal} kart</span></div><div className="loona-export-actions"><button className="loona-button loona-button-success" type="button" disabled={busy} onClick={() => void downloadExcel("tumKayitExcelOlustur")}><Download size={15} /> Tüm Kayıtları Excel İndir</button><button className="loona-button loona-button-secondary" type="button" disabled={busy} onClick={() => void downloadExcel("servisExcelOlustur")}><Download size={15} /> Teknik Servis Excel İndir</button></div></div><div className="loona-platform-summary">{sortedPlatformCounts.map((item) => <article key={item.label}><Logo name={item.label} /><strong>{item.count}</strong></article>)}</div><div className="loona-panel loona-filters"><label className="loona-field">Kayıtlarda ara<input value={recordQuery} placeholder="Ad, seri no, telefon veya sipariş no" onChange={(event) => setRecordQuery(event.target.value)} /></label><label className="loona-field">Platform<LoonaSelect ariaLabel="Platforma göre filtrele" value={recordPlatform} onChange={setRecordPlatform} options={[{ value: "", label: "Tüm platformlar" }, { value: "Shopify", label: "Shopify" }, { value: "ikas", label: "ikas" }, { value: "Trendyol", label: "Trendyol" }, { value: "Hepsiburada", label: "Hepsiburada" }, { value: "Kurumsal", label: "Kurumsal" }]} /></label></div>{records.length ? <RecordGrid rows={records} onOpen={openRecord} onCompany={(group) => void openCompany(group)} /> : !busy && <p className="loona-empty">Kayıt bulunamadı.</p>}{nextOffset !== null && <button className="loona-button loona-button-secondary loona-load-more" type="button" disabled={busy} onClick={() => void loadRecords(nextOffset, false)}>Daha fazla göster</button>}{busy && !records.length && <p className="loona-muted">Kayıtlar yükleniyor…</p>}</>}

    {page === "service" && <>{nav("Teknik servis")}<div className="loona-service-header"><PageHeading title="Teknik Servis" detail="Servis işlemi bulunan cihazlar. Bekleyen arızalar ilk sırada, tüm servis kayıtları aşağıda listelenir." /><div className="loona-service-toolbar"><button className="loona-button loona-button-success" type="button" disabled={busy} onClick={() => void downloadExcel("teknikServisTekSayfaExcel")}><Download size={16} /> Teknik Servis Excel İndir</button></div></div><InlineNotice error={error} /><section className="loona-service-list-section"><div className="loona-section-heading"><div><h2>Bekleyen arızalar</h2><p>{servicePendingTotal} kayıt</p></div></div>{servicePendingRows.length ? <RecordGrid rows={servicePendingRows} onOpen={openRecord} onCompany={(group) => void openCompany(group, { serviceOnly: true, pending: true, source: "" })} /> : !busy && <p className="loona-empty">Bekleyen arıza bulunmuyor.</p>}{servicePendingNextOffset !== null && <button className="loona-button loona-button-secondary loona-load-more" type="button" disabled={busy} onClick={() => void loadServiceRecords(true, servicePendingNextOffset, true)}>Daha fazla göster</button>}</section><section className="loona-service-list-section"><div className="loona-section-heading"><div><h2>Teknik servis kayıtları</h2><p>{serviceAllTotal} servis kaydı</p></div></div><div className="loona-service-source-tabs" role="group" aria-label="Servis kaynağı">{([["all", "Tümü", serviceSourceCounts.all], ["bizden", "Bizden", serviceSourceCounts.bizden], ["harici", "Harici", serviceSourceCounts.harici]] as const).map(([source, label, count]) => <button key={source} type="button" className={serviceSource === source ? "is-active" : ""} aria-pressed={serviceSource === source} onClick={() => setServiceSource(source)}><span>{label}</span><strong>{count}</strong></button>)}</div>{serviceAllRows.length ? <RecordGrid rows={serviceAllRows} onOpen={openRecord} onCompany={(group) => void openCompany(group, { serviceOnly: true, pending: false, source: serviceSource === "all" ? "" : serviceSource })} /> : !busy && <p className="loona-empty">Teknik servis işlemi bulunan kayıt yok.</p>}{serviceAllNextOffset !== null && <button className="loona-button loona-button-secondary loona-load-more" type="button" disabled={busy} onClick={() => void loadServiceRecords(false, serviceAllNextOffset, true)}>Daha fazla göster</button>}</section></>}


    {page === "report" && <>{nav("Durum raporu")}<PageHeading title="Loona Durum Raporu" detail="Satış ve gönderim performansı, platform dağılımı ve servis durumu." /><div className="loona-report-toolbar"><label className="loona-field">Rapor dönemi<LoonaSelect ariaLabel="Rapor dönemi" value={String(reportPeriod || report?.selectedYear || "all")} onChange={(value) => { const scope = value === "all" ? "all" : Number(value); setReportPeriod(scope); void loadReport(scope); }} options={[{ value: "all", label: "Tüm zamanlar" }, ...(report?.availableYears || []).map((year) => ({ value: String(year), label: String(year) }))]} /></label><button className="loona-button loona-button-success" type="button" disabled={busy} onClick={() => void downloadExcel("tumKayitExcelOlustur")}><Download size={16} /> Tüm zamanlar Excel indir</button><button className="loona-button loona-button-secondary" type="button" disabled={busy || !report} onClick={() => report && printReport(report)}><FileText size={16} /> Durum Raporu PDF</button></div><InlineNotice error={error} />{report && <><div className="loona-report-total"><div><span>Firma satış / gönderim{report.selectedYear ? ` · ${report.selectedYear}` : " · Tüm zamanlar"}</span><strong>{report.allTime}</strong><small>kayıt</small></div><p><b>{report.records.total}</b> kayıt<br /><b>{report.externalService.records}</b> harici cihaz</p></div><div className="loona-report-stats">{[["Bugün", report.totals.day], ["Bu hafta", report.totals.week], ["Bu ay", report.totals.month], ["Seçilen dönem", report.totals.year]].map(([label, count]) => <article key={String(label)}><span>{label}</span><strong>{count}</strong><small>gönderilen cihaz</small></article>)}</div><section className="loona-panel"><h2>Aylık gönderim dağılımı</h2><div className="loona-chart">{report.trend.map((item) => <div key={item.key} title={`${item.key}: ${item.count}`}><span>{item.count}</span><i style={{ height: `${Math.max(3, item.count / Math.max(1, ...report.trend.map((entry) => entry.count)) * 100)}%` }} /><small>{monthNames[Number(item.key.slice(5)) - 1] || item.key}</small></div>)}</div></section><section className="loona-panel"><h2>Platform performansı</h2><div className="loona-platform-table">{report.platforms.map((item) => { const corporate = normalizeCompany(item.name) === "dr" || normalizeCompany(item.name) === "rxdynamic"; return <article className={corporate ? "is-corporate" : ""} key={item.name}><Logo name={item.name} /><b className="loona-platform-all-time">{item.allTime}</b><div className="loona-platform-metrics"><span className={corporate ? "is-not-tracked" : ""}><small>Bugün</small><strong>{corporate ? "—" : item.day}</strong></span><span><small>Bu hafta</small><strong>{item.week}</strong></span><span><small>Bu ay</small><strong>{item.month}</strong></span><span><small>{report.selectedYear || "Yıl"}</small><strong>{item.year}</strong></span></div></article>; })}</div></section><section className="loona-panel loona-service-report"><h2>Teknik servis durumu</h2><p className="loona-muted">Harici cihazlar platformu belirtilmemiş, başka yerden alınıp servis için getirilen kayıtlardır. Toplam, bizden alınan ve harici cihaz sayılarını birlikte gösterir.</p><div className="loona-service-matrix"><div className="loona-service-matrix-head"><span>Gösterge</span><strong>Bizden</strong><strong>Harici</strong><strong>Toplam</strong></div>{[["Servis kaydı olan cihaz", report.service.devices, report.externalService.devices], ["Bekleyen arıza", report.service.pending, report.externalService.pending], ["Giderilen arıza", report.service.resolved, report.externalService.resolved]].map(([label, total, external]) => <div className="loona-service-matrix-row" key={String(label)}><span>{label}{label === "Bekleyen arıza" && <button className="loona-pending-link" type="button" aria-label="Bekleyen arızaları gör" title="Bekleyen arızaları gör" onClick={openPendingRecords}><ExternalLink size={14} /></button>}</span><strong>{Number(total) - Number(external)}</strong><strong>{external}</strong><strong>{total}</strong></div>)}</div></section></>}</>}

    <InlineNotice message={message} error={error && page !== "create" ? error : ""} />
    {companyGroup && <div className="loona-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeOverlay(); }}><section className="loona-modal" role="dialog" aria-modal="true" aria-labelledby="loona-company-title"><header><h2 id="loona-company-title">{companyGroup.adSoyad} · Cihazlar</h2><button className="loona-icon-button" aria-label="Kapat" onClick={closeOverlay}><X size={18} /></button></header><div className="loona-modal-body"><p className="loona-muted">{companyGroup.adet} cihaz · {companyGroup.servisAdet} servis kaydı olan cihaz</p><RecordGrid rows={companyDevices} onOpen={openRecord} />{companyNextOffset !== null && <button className="loona-button loona-button-secondary loona-load-more" disabled={busy} onClick={async () => { try { const result = await rpc<{ rows: Device[]; nextOffset: number | null }>("kurumsalFirmaCihazlari", companyGroup.firmaKey, companyNextOffset, { q: "", servisIslemi: companyServiceFilters.serviceOnly, kaynak: companyServiceFilters.source, bekleyenAriza: companyServiceFilters.pending }); setCompanyDevices((current) => [...current, ...result.rows]); setCompanyNextOffset(result.nextOffset); } catch (cause) { setError(cause instanceof Error ? cause.message : "Cihazlar yüklenemedi."); } }}>Daha fazla cihaz</button>}</div></section></div>}
    {selected && <div className="loona-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) closeOverlay(); }}><section className="loona-modal" role="dialog" aria-modal="true" aria-labelledby="loona-modal-title"><header><h2 id="loona-modal-title">{serviceVisit ? (editingVisit ? "Teknik servis başvurusunu düzenle" : "Teknik servis başvurusu") : editing ? "Kaydı düzenle" : "Müşteri detayları"}</h2><button className="loona-icon-button" aria-label="Kapat" onClick={closeOverlay}><X size={18} /></button></header>{serviceVisit ? <form className="loona-form loona-modal-body" onSubmit={saveVisit}><div className="loona-form-grid"><Field label="Servise gönderen kişi" required value={visitDraft.adSoyad} onChange={(v) => setVisitDraft((current) => ({ ...current, adSoyad: v }))} /><Field label="Telefon" value={visitDraft.telefon} onChange={(v) => setVisitDraft((current) => ({ ...current, telefon: v }))} /><Field label="E-posta" value={visitDraft.email} onChange={(v) => setVisitDraft((current) => ({ ...current, email: v }))} /><Field label="Adres" value={visitDraft.adres} onChange={(v) => setVisitDraft((current) => ({ ...current, adres: v }))} multiline /></div><FaultEditor value={visitDraft.servis.arizalar || []} onChange={(faults) => setVisitDraft((current) => ({ ...current, servis: { ...current.servis, arizalar: faults } }))} /><button className="loona-button loona-button-primary" disabled={busy}>Başvuruyu Kaydet</button></form> : editing ? <form className="loona-form loona-modal-body" onSubmit={saveEdit}><RecordFields value={editDraft} onChange={setEditDraft} /><FaultEditor value={editDraft.servis.arizalar || []} onChange={(faults) => setEditDraft((current) => ({ ...current, servis: { ...current.servis, arizalar: faults } }))} /><button className="loona-button loona-button-primary" disabled={busy}>Değişiklikleri Kaydet</button></form> : <div className="loona-modal-body"><div className="loona-detail-product"><img src="/loona-petbot.webp" alt="Loona Robot Köpek" /><div><strong>Loona Petbot</strong><Logo name={selected.platform === "Kurumsal" ? selected.firmaAdi : selected.platform} /></div></div><DetailRows record={selected} />{hasService(selected) && <><h3>Teknik servis bilgileri</h3><ServiceSummary service={selected.servis} /></>}{selected.basvurular?.map((visit, index) => <article className="loona-visit" key={visit.id}><strong>Başvuru {index + 1} · {visit.data.customer.adSoyad}</strong><span>{formatDate(visit.data.servis.formTarihi)}</span><p>{visit.data.servis.arizalar?.map((fault) => `${fault.bildirim} (${fault.durum})`).join(" · ") || "Arıza detayı yok"}</p><button className="loona-button loona-button-secondary" type="button" onClick={() => { setEditingVisit(visit); setVisitDraft({ ...blankDraft(), ...visit.data.customer, servis: { ...blankService(), ...visit.data.servis } }); setServiceVisit(true); }}>Başvuruyu düzenle</button><button className="loona-button loona-button-secondary" type="button" onClick={() => { const faults = visit.data.servis.arizalar || []; if (faults.length === 1) void printRecord(selected, visit.id, false, faults[0].id); else setPdfFaultPickerOpen(true); }}>Servis raporu PDF</button></article>)}<div className="loona-modal-actions"><button className="loona-button loona-button-secondary" type="button" onClick={openEdit}>Kaydı düzenle</button><button className="loona-button loona-button-secondary" type="button" onClick={() => void printRecord(selected, "", true)}><FileText size={15} /> PDF indir</button>{hasService(selected) && <button className="loona-button loona-button-secondary" type="button" onClick={() => { if (servicePdfFaults.length === 1) void printRecord(selected, servicePdfFaults[0].visitId, false, servicePdfFaults[0].faultId); else setPdfFaultPickerOpen(true); }}><FileText size={15} /> Teknik servis PDF</button>}<button className="loona-button loona-button-secondary" type="button" onClick={closeOverlay}>Kapat</button></div>{pdfFaultPickerOpen && <section className="loona-pdf-fault-picker"><div><h3>Rapora eklenecek arızayı seçin</h3><button type="button" className="loona-button loona-button-secondary" onClick={() => setPdfFaultPickerOpen(false)}>Vazgeç</button></div>{servicePdfFaults.map((fault) => <button key={fault.key} type="button" className="loona-pdf-fault-option" onClick={() => { setPdfFaultPickerOpen(false); void printRecord(selected, fault.visitId, false, fault.faultId); }}><strong>{fault.title}</strong><span>{fault.summary}</span></button>)}</section>}</div>}</section></div>}
    {successMessage && createPortal(<div className="loona-success-backdrop" role="presentation"><section className="loona-success-dialog" role="alertdialog" aria-modal="true" aria-labelledby="loona-success-title"><Check size={30} aria-hidden="true" /><h2 id="loona-success-title">Kaydedildi</h2><p>{successMessage}</p><button className="loona-button loona-button-primary" type="button" onClick={() => setSuccessMessage("")}>Tamam</button></section></div>, document.body)}
    <InlineNotice error={selected ? error : ""} />
  </main>;
}

function HomeCard({ icon, title, detail, onClick }: { icon: ReactNode; title: string; detail: string; onClick(): void }) { return <button className="loona-home-card" type="button" onClick={onClick}><span className="loona-home-icon">{icon}</span><strong>{title}</strong><small>{detail}</small></button>; }
function PageHeading({ title, detail }: { title: string; detail: string }) { return <header className="loona-page-title"><h1>{title}</h1><p>{detail}</p></header>; }
function AutoGrowTextarea({ value, onChange, placeholder, required, readOnly }: { value: string; onChange(value: string): void; placeholder: string; required: boolean; readOnly: boolean }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const resize = (element: HTMLTextAreaElement) => {
    element.style.height = "auto";
    element.style.height = `${Math.max(78, element.scrollHeight)}px`;
  };
  useEffect(() => { if (ref.current) resize(ref.current); }, [value]);
  return <textarea ref={ref} value={value} placeholder={placeholder} required={required} readOnly={readOnly} onChange={(event) => { resize(event.currentTarget); onChange(event.currentTarget.value); }} />;
}

function Field({ label, value, onChange, type = "text", placeholder = "", required = false, readOnly = false, className = "", multiline = false }: { label: string; value: string; onChange(value: string): void; type?: string; placeholder?: string; required?: boolean; readOnly?: boolean; className?: string; multiline?: boolean }) { return <label className={`loona-field ${className}`.trim()}>{label}{multiline ? <AutoGrowTextarea value={value} placeholder={placeholder} required={required} readOnly={readOnly} onChange={onChange} /> : <input type={type} value={value} placeholder={placeholder} required={required} readOnly={readOnly} onChange={(event) => onChange(event.target.value)} />}</label>; }
function CompanyField({ value, onChange }: { value: string; onChange(value: string): void }) {
  const isKnown = normalizeCompany(value) === "dr" || normalizeCompany(value) === "rxdynamic";
  const [custom, setCustom] = useState(() => Boolean(value && !isKnown));
  useEffect(() => { if (isKnown) setCustom(false); else if (value) setCustom(true); }, [isKnown, value]);
  const selected = normalizeCompany(value) === "dr" ? "D&R" : normalizeCompany(value) === "rxdynamic" ? "RXDynamic" : custom ? "__other" : "";
  return <div className="loona-field loona-field-full loona-company-field"><span>Firma adı</span><LoonaSelect ariaLabel="Firma adı" value={selected} onChange={(choice) => {
    if (choice === "__other") { setCustom(true); if (isKnown) onChange(""); return; }
    setCustom(false); onChange(choice);
  }} options={[{ value: "", label: "Firma seçin" }, { value: "D&R", label: "D&R" }, { value: "RXDynamic", label: "RXDynamic" }, { value: "__other", label: "Yeni firma ekle" }]} />{custom && <input aria-label="Yeni firma adı" placeholder="Yeni firma adını yazın" value={isKnown ? "" : value} onChange={(event) => onChange(event.target.value)} />}</div>;
}
function RecordFields({ value, onChange }: { value: Draft; onChange(value: Draft): void }) {
  const set = (key: keyof Draft, val: string) => onChange({ ...value, [key]: val });
  return <><div className="loona-form-grid"><Field label="Ad Soyad" value={value.adSoyad} onChange={(v) => set("adSoyad", v)} /><Field label="Telefon" value={value.telefon} onChange={(v) => set("telefon", v)} /><Field label="E-posta" type="email" value={value.email} onChange={(v) => set("email", v)} /><SerialField value={value.seriNo} onChange={(v) => set("seriNo", v)} /><Field label="Adres" className="loona-field-full" value={value.adres} onChange={(v) => set("adres", v)} multiline />{value.platform === "Kurumsal" && <CompanyField value={value.firmaAdi} onChange={(v) => set("firmaAdi", v)} />}<label className="loona-field">Platform<LoonaSelect ariaLabel="Platform" value={value.platform} onChange={(platform) => set("platform", platform)} options={[{ value: "", label: "Belirtilmemiş" }, ...platforms.map((platform) => ({ value: platform, label: platform }))]} /></label><Field label="Sipariş Nu" value={value.siparisNo} onChange={(v) => set("siparisNo", v)} /><DateField label="Sipariş tarihi" value={value.siparisTarihi} onChange={(v) => set("siparisTarihi", v)} /><DateField label="Gönderim tarihi" value={value.gonderimTarihi} onChange={(v) => set("gonderimTarihi", v)} /></div></>;
}
function DetailRows({ record }: { record: Device }) { const values: [string, string][] = [["Ad Soyad", record.adSoyad], ["Telefon", record.telefon], ["E-posta", record.email], ["Seri Nu (S/N)", record.seriNo], ["Adres", record.adres], ["Platform", record.platform === "Kurumsal" ? `Kurumsal · ${record.firmaAdi}` : record.platform], ["Sipariş Nu", record.siparisNo], ["Sipariş tarihi", formatDate(record.siparisTarihi)], ["Gönderim tarihi", formatDate(record.gonderimTarihi)]]; const copyable = new Set(["Ad Soyad", "Telefon", "E-posta", "Adres", "Seri Nu (S/N)", "Sipariş Nu"]); return <div className="loona-detail-grid">{values.map(([label, value]) => <div key={label} className={label === "Adres" ? "loona-detail-address" : undefined}><small>{label}</small><span><strong>{value || "Belirtilmemiş"}</strong>{copyable.has(label) && value && <button type="button" className="loona-copy-button" title="Kopyala" aria-label={`${label} kopyala`} onClick={() => void navigator.clipboard?.writeText(value)}>⧉</button>}</span></div>)}</div>; }
function ServiceSummary({ service }: { service: Service }) {
  const details = (fault?: Fault) => ({ ...service, ...(fault?.servis || {}) });
  const fields = (item: ReturnType<typeof details>): [string, string][] => { const entries: [string, string][] = [["Form tarihi", formatDate(item.formTarihi)], ["Teknik servise geli\u015f", formatDate(item.serviseGelis)], ["Yeniden g\u00f6nderim", formatDate(item.tekrarGonderim)], ["Ar\u0131za i\u015flem s\u00fcresi", item.sure || ""], ["Onar\u0131m durumu", item.onarim || ""], ["Cihaz durumu", item.cihaz || ""], ["Garanti", item.garanti || ""], ["\u00dccret", item.ucret || ""], ["Teknik servis yetkilisi", item.yetkili || ""]]; return entries.filter(([, value]) => value && value !== "Belirtilmemi\u015f"); };
  const faults = service.arizalar || [];
  if (!faults.length) return <div className="loona-detail-grid">{fields(details()).map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div>;
  return <div className="loona-detail-fault-list">{faults.map((fault, index) => <details className="loona-detail-fault" key={fault.id}><summary className="loona-detail-fault-heading"><div className="loona-detail-fault-title"><strong>Ar&#305;za {index + 1}</strong><small>{fault.bildirim || "Ar?za bilgisi verilmemi?tir."}</small></div><span>{fault.durum || "Durum belirtilmemi\u015f"}</span></summary><div className="loona-detail-service-grid">{fields(details(fault)).map(([label, value]) => <div key={label}><small>{label}</small><strong>{value}</strong></div>)}</div><div className="loona-detail-fault-description"><small>Ar&#305;za bildirimi</small><p>{fault.bildirim || "Ar\u0131za bilgisi verilmemi\u015ftir."}</p></div>{fault.sebep && <div className="loona-detail-fault-description"><small>Olas&#305; sebep</small><p>{fault.sebep}</p></div>}{Boolean(fault.islemler?.length) && <section className="loona-detail-operations"><h4>Yap&#305;lan i&#351;lemler</h4>{fault.islemler.map((operation, operationIndex) => <div className="loona-detail-operation" key={operationIndex}><div><small>Yap&#305;lan i&#351;lem {operationIndex + 1}</small><p>{operation.islem || "Belirtilmemi\u015f"}</p></div><div><small>De&#287;i&#351;tirilen par&#231;a</small><p>{operation.parca || "Belirtilmemi\u015f"}</p></div><div><small>Test ve sonu&#231;</small><p>{operation.test || "Belirtilmemi\u015f"}</p></div></div>)}</section>}</details>)}</div>;
}
function RecordGrid({ rows, onOpen, onCompany }: { rows: ListedRecord[]; onOpen(record: Device): void; onCompany?(group: CompanyGroup): void }) {
  return <div className="loona-record-grid">{rows.map((row, index) => "firmaGrubu" in row ? <button className="loona-record-card loona-company-card" type="button" key={`${row.firmaKey}-${index}`} onClick={() => onCompany?.(row)}><div><strong>{row.adSoyad}</strong><p>{row.adet} cihaz ? {row.servisAdet} servis kaydı olan cihaz</p><small>Cihazları görüntüle →</small></div><Logo name={row.adSoyad} /></button> : <article className={`loona-record-card${hasService(row) ? " has-service" : ""}`} role="group" aria-label={`${row.adSoyad || row.firmaAdi || "İsimsiz kayıt"} müşteri kartı`} tabIndex={0} key={row.kayitId || index} onClick={(event) => { if (event.target instanceof Element && event.target.closest("a,button")) return; onOpen(row); }} onKeyDown={(event) => { if (event.target !== event.currentTarget) return; if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(row); } }}><img className="loona-record-product" src="/loona-petbot.webp" alt="" /><strong>{row.adSoyad || row.firmaAdi || "İsimsiz kayıt"}</strong><span className="loona-record-serial">S/N: {row.seriNo ? row.seriNo : "Belirtilmemiş"}</span><span className="loona-record-phone">Telefon: {row.telefon || "-"}</span><span>Sipariş Nu: {row.siparisNo || "-"}</span>{row.telefon && <a className="loona-call-button" href={`tel:${row.telefon.replace(/[^\d+]/g, "")}`} aria-label={`${row.adSoyad || row.seriNo}: ara`} onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>Ara</a>}{hasService(row) && <small className="loona-service-badge"><Wrench size={12} /> Teknik Servis</small>}<Logo name={row.platform === "Kurumsal" ? row.firmaAdi : row.platform || "Belirtilmemiş"} /></article>)}</div>;
}
function InlineNotice({ message = "", error = "" }: { message?: string; error?: string }) { if (!message && !error) return null; return <p className={`loona-notice ${error ? "is-error" : "is-success"}`} role={error ? "alert" : "status"}>{error || message}</p>; }
function activityLabel(value: string) { return ({ record_created: "Yeni kayıt", record_updated: "Kayıt güncellendi", service_opened: "Teknik servis açıldı", service_updated: "Servis kaydı güncellendi" } as Record<string, string>)[value] || value; }
function activityChanges(value: string) { try { const fields = JSON.parse(value) as unknown; return Array.isArray(fields) ? fields.filter((field): field is string => typeof field === "string" && field.length > 0) : []; } catch { return []; } }
