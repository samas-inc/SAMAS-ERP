import type { D1Database } from "@cloudflare/workers-types";

type Env = { DB: D1Database };
type ServiceOperation = { islem: string; parca: string; test: string };
type Fault = {
  id: string;
  bildirim: string;
  gecmis: boolean;
  serviseGelis: string;
  tekrarGonderim: string;
  tur: string;
  sebep: string;
  durum: string;
  islemler: ServiceOperation[];
  servis: Record<string, string>;
};
type Service = {
  formTarihi: string;
  serviseGelis: string;
  tekrarGonderim: string;
  sure: string;
  onarim: string;
  cihaz: string;
  garanti: string;
  ucret: string;
  yetkili: string;
  urun: string;
  siparisDurumu: string;
  arizalar: Fault[];
  [key: string]: unknown;
};
type DeviceRow = {
  id: string;
  customer_name: string;
  phone: string;
  address: string;
  serial_number: string;
  platform: string;
  email: string;
  order_date: string;
  shipment_date: string;
  legacy_faults: string;
  legacy_operations: string;
  order_number: string;
  service_json: string;
  company_name: string;
  created_at: string;
  updated_at: string;
  version: string;
};
type ActivityRow = {
  id: string;
  activity_type: "record_created" | "record_updated" | "service_opened" | "service_updated";
  customer_name: string;
  serial_number: string;
  platform_label: string;
  changed_fields: string;
  occurred_at: string;
};
type VisitRow = {
  id: string;
  device_id: string;
  serial_number: string;
  customer_json: string;
  service_json: string;
  created_at: string;
  updated_at: string;
  version: string;
};
type Device = {
  adSoyad: string;
  firmaAdi: string;
  telefon: string;
  adres: string;
  seriNo: string;
  platform: string;
  email: string;
  siparisTarihi: string;
  gonderimTarihi: string;
  bildirilenArizalar: string;
  yapilanIslemler: string;
  siparisNo: string;
  servis: Service;
  kayitId: string;
  olusturma: string;
  surum: string;
  satir: number;
  basvurular: Visit[];
};
type Visit = {
  id: string;
  deviceId: string;
  serial: string;
  data: { customer: Record<string, string>; servis: Service };
  version: string;
  createdAt: string;
};

const PLATFORMS = ["Shopify", "ikas", "Trendyol", "Hepsiburada", "Kurumsal"];
const SERVICE_FIELDS = ["formTarihi", "serviseGelis", "tekrarGonderim", "sure", "onarim", "cihaz", "garanti", "ucret", "yetkili"] as const;
const serviceDefaults = (): Service => ({
  formTarihi: "", serviseGelis: "", tekrarGonderim: "", sure: "", onarim: "", cihaz: "", garanti: "", ucret: "", yetkili: "",
  urun: "Loona Petbot", siparisDurumu: "Aktif", arizalar: [],
});
const text = (v: unknown) => String(v ?? "").trim();
const normalized = (v: unknown) => text(v).normalize("NFKC").toLocaleLowerCase("tr-TR");
const digits = (v: unknown) => text(v).replace(/\D/g, "");
const uuid = () => crypto.randomUUID();
const todayIstanbul = () => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map((part) => [part.type, part.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
};
const dateValid = (value: string) => !value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) && new Date(`${value}T12:00:00Z`).toISOString().slice(0, 10) === value);
const dateLabel = (value: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(text(value)) ? text(value).split("-").reverse().join(".") : text(value);
const serviceDurationDays = (start: string, end: string) => {
  const parse = (value: string) => {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    if (!match) return null;
    const year = Number(match[1]), month = Number(match[2]), day = Number(match[3]), time = Date.UTC(year, month - 1, day);
    const date = new Date(time);
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? time : null;
  };
  const from = parse(start), to = parse(end);
  return from === null || to === null || to < from ? "" : String(Math.max(1, (to - from) / 86400000));
};

function parseJson<T>(value: string, fallback: T): T {
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function serviceJson(input: unknown): Service {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input as Record<string, unknown> : {};
  const result = serviceDefaults();
  for (const key of SERVICE_FIELDS) result[key] = text(source[key]).slice(0, 10000);
  result.sure = serviceDurationDays(result.serviseGelis, result.tekrarGonderim) || result.sure;
  result.urun = "Loona Petbot";
  result.siparisDurumu = source.siparisDurumu === "İptal" ? "İptal" : "Aktif";
  if (!dateValid(result.formTarihi) || !dateValid(result.serviseGelis) || !dateValid(result.tekrarGonderim)) throw new Error("Tarih YYYY-AA-GG biçiminde olmalıdır.");
  if (result.serviseGelis && result.tekrarGonderim && result.tekrarGonderim < result.serviseGelis) throw new Error("Bitiş veya yeniden gönderim tarihi başlangıç tarihinden önce olamaz.");
  const faults = Array.isArray(source.arizalar) ? source.arizalar : [];
  result.arizalar = faults.map((raw) => {
    const f = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
    const operations = Array.isArray(f.islemler) ? f.islemler : [];
    const nested = f.servis && typeof f.servis === "object" && !Array.isArray(f.servis) ? f.servis as Record<string, unknown> : {};
    const faultService = Object.fromEntries(SERVICE_FIELDS.map((key) => [key, text(nested[key] ?? (key === "serviseGelis" ? f.serviseGelis : key === "tekrarGonderim" ? f.tekrarGonderim : "")).slice(0, 10000)])) as Record<(typeof SERVICE_FIELDS)[number], string>;
    faultService.sure = serviceDurationDays(faultService.serviseGelis, faultService.tekrarGonderim) || faultService.sure;
    const fault: Fault = {
      id: text(f.id) || uuid(), bildirim: text(f.bildirim).slice(0, 10000), gecmis: Boolean(f.gecmis),
      serviseGelis: faultService.serviseGelis, tekrarGonderim: faultService.tekrarGonderim, servis: faultService, tur: text(f.tur), sebep: text(f.sebep), durum: text(f.durum),
      islemler: operations.map((op) => { const item = op && typeof op === "object" ? op as Record<string, unknown> : {}; return { islem: text(item.islem).slice(0, 10000), parca: text(item.parca).slice(0, 10000), test: text(item.test).slice(0, 10000) }; }),
    };
    if (!dateValid(fault.serviseGelis) || !dateValid(fault.servis.formTarihi) || !dateValid(fault.tekrarGonderim) || (fault.serviseGelis && fault.tekrarGonderim && fault.tekrarGonderim < fault.serviseGelis)) throw new Error("Ar\u0131za tarihleri ge\u00e7ersiz.");
    if (!fault.bildirim) throw new Error("Her arıza için bildirim yazın.");
    fault.islemler.forEach((op) => { if (!op.islem) throw new Error("İşlem açıklaması boş olamaz."); });
    if (fault.durum === "Giderildi" && !fault.islemler.length) throw new Error("Giderildi durumunda en az bir işlem girin.");
    return fault;
  });
  if (JSON.stringify(result).length > 45000) throw new Error("Teknik servis kaydı çok uzun.");
  return result;
}

function legacyService(row: DeviceRow): Service {
  const service = parseJson<Service>(row.service_json, serviceDefaults());
  const result: Service = { ...serviceDefaults(), ...service, urun: "Loona Petbot", arizalar: Array.isArray(service.arizalar) ? service.arizalar : [] };
  result.sure = serviceDurationDays(result.serviseGelis, result.tekrarGonderim) || result.sure;
  result.arizalar.forEach((fault) => {
    const faultService = fault.servis || {};
    faultService.sure = serviceDurationDays(faultService.serviseGelis || fault.serviseGelis, faultService.tekrarGonderim || fault.tekrarGonderim) || faultService.sure || "";
    fault.servis = faultService;
  });
  delete result.sonuc;
  delete result.teslimat;
  delete result.islemTarihi;
  result.arizalar.forEach((fault) => fault.islemler?.forEach((op) => { delete (op as ServiceOperation & { tarih?: string }).tarih; delete (op as ServiceOperation & { bitisTarihi?: string }).bitisTarihi; }));
  return result;
}

function visitFromRow(row: VisitRow): Visit {
  return { id: row.id, deviceId: row.device_id, serial: row.serial_number, data: { customer: parseJson(row.customer_json, {}), servis: parseJson(row.service_json, serviceDefaults()) }, version: row.version, createdAt: row.created_at };
}

function deviceFromRow(row: DeviceRow, visits: Visit[], index: number): Device {
  const service = legacyService(row);
  return {
    adSoyad: row.platform === "Kurumsal" && !row.company_name ? "" : row.customer_name,
    firmaAdi: row.platform === "Kurumsal" ? (row.company_name || row.customer_name) : "",
    telefon: row.phone, adres: row.address, seriNo: row.serial_number, platform: row.platform, email: row.email,
    siparisTarihi: row.order_date, gonderimTarihi: row.shipment_date, bildirilenArizalar: row.legacy_faults, yapilanIslemler: row.legacy_operations,
    siparisNo: row.order_number, servis: service, kayitId: row.id, olusturma: row.created_at, surum: row.version, satir: index + 2,
    basvurular: visits.filter((visit) => visit.deviceId === row.id),
  };
}

async function records(env: Env): Promise<Device[]> {
  const [deviceResult, visitResult] = await Promise.all([
    env.DB.prepare("SELECT * FROM loona_devices ORDER BY created_at DESC, rowid DESC").all<DeviceRow>(),
    env.DB.prepare("SELECT * FROM loona_service_visits ORDER BY created_at ASC, rowid ASC").all<VisitRow>(),
  ]);
  const visits = visitResult.results.map(visitFromRow);
  return deviceResult.results.map((row, i) => deviceFromRow(row, visits, i)).filter((r) => Boolean(r.kayitId || r.adSoyad || r.telefon || r.seriNo || r.email || r.adres || r.platform || r.siparisNo || r.siparisTarihi || r.gonderimTarihi || r.bildirilenArizalar || r.yapilanIslemler || serviceRecord(r)));
}

function oldServiceRecord(record: Device) {
  const service = record.servis || serviceDefaults();
  return Boolean(record.bildirilenArizalar || record.yapilanIslemler || service.arizalar.length || SERVICE_FIELDS.some((key) => text(service[key])));
}
function serviceRecord(record: Device) { return oldServiceRecord(record) || Boolean(record.basvurular?.length); }
function hasPendingFault(record: Device) {
  const faults = [...(record.servis.arizalar || []), ...(record.basvurular || []).flatMap((visit) => visit.data.servis.arizalar || [])];
  return faults.some((fault) => fault.durum !== "Giderildi" && fault.durum !== "Giderilmedi");
}
function status(record: Device) {
  if (record.servis.siparisDurumu === "İptal") return "İptal";
  const faults = [...(record.servis.arizalar || []), ...(record.basvurular || []).flatMap((visit) => visit.data.servis.arizalar || [])];
  if (!faults.length) return record.bildirilenArizalar || record.yapilanIslemler || serviceRecord(record) ? "Servis bilgisi mevcut" : "Servis kaydı yok";
  if (faults.every((fault) => fault.durum === "Giderildi")) return "Giderildi";
  if (faults.some((fault) => fault.durum === "Giderilmedi")) return "Giderilmedi";
  return "Devam ediyor";
}
function companyKey(value: unknown) { return normalized(value).replace(/\s+/g, ""); }
function isUnspecifiedPlatform(value: unknown) {
  const key = companyKey(value);
  return !key || key === companyKey("Belirtilmemi\u015f") || key === companyKey("Platform Belirtilmemi\u015f");
}
function companyGroup(record: Device) {
  const visits = record.basvurular || [];
  return normalized([record.firmaAdi, record.adSoyad, record.telefon, record.adres, record.email, record.seriNo, record.siparisNo, record.platform, record.bildirilenArizalar, record.yapilanIslemler, JSON.stringify(record.servis), JSON.stringify(visits)].join(" "));
}
function hasSearch(record: Device, query: string) {
  return companyGroup(record).includes(normalized(query)) || (digits(query).length >= 5 && digits(record.telefon).includes(digits(query)));
}

function normalizeRecordInput(form: Record<string, unknown>) {
  const record = {
    adSoyad: text(form.adSoyad), telefon: text(form.telefon), adres: text(form.adres), seriNo: text(form.seriNo),
    platform: text(form.platform), firmaAdi: text(form.firmaAdi), siparisNo: text(form.siparisNo), email: text(form.email),
    siparisTarihi: text(form.siparisTarihi), gonderimTarihi: text(form.gonderimTarihi),
    bildirilenArizalar: text(form.bildirilenArizalar), yapilanIslemler: text(form.yapilanIslemler), servis: serviceJson(form.servis),
  };
  if (record.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(record.email)) throw new Error("E-posta adresi geçerli değil.");
  if (record.platform && !PLATFORMS.includes(record.platform)) throw new Error("Geçersiz satış platformu.");
  if (record.adSoyad.length > 200 || record.telefon.length > 50 || record.adres.length > 2000 || record.seriNo.length > 200 || record.siparisNo.length > 200 || record.email.length > 254 || record.bildirilenArizalar.length > 10000 || record.yapilanIslemler.length > 10000) throw new Error("Girilen bilgiler çok uzun.");
  if (!dateValid(record.siparisTarihi) || !dateValid(record.gonderimTarihi)) throw new Error("Tarih YYYY-AA-GG biçiminde olmalıdır.");
  if (record.platform === "Kurumsal" && (!record.firmaAdi || record.firmaAdi.length > 200)) throw new Error("Geçerli firma adı girin.");
  if (record.platform !== "Kurumsal") record.firmaAdi = "";
  return record;
}

async function saveRecord(env: Env, form: Record<string, unknown>) {
  const input = normalizeRecordInput(form);
  if (input.seriNo) {
    const duplicate = await env.DB.prepare("SELECT id FROM loona_devices WHERE serial_number = ? COLLATE NOCASE LIMIT 1").bind(input.seriNo).first<{ id: string }>();
    if (duplicate) throw new Error("Bu seri numarası sistemde zaten kayıtlı!");
  }
  const id = uuid(), now = new Date().toISOString(), version = uuid();
  try { await env.DB.prepare(`INSERT INTO loona_devices
    (id, customer_name, phone, address, serial_number, platform, email, order_date, shipment_date, legacy_faults, legacy_operations, order_number, service_json, company_name, created_at, updated_at, version)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, input.adSoyad, input.telefon, input.adres, input.seriNo, input.platform, input.email, input.siparisTarihi, input.gonderimTarihi, input.bildirilenArizalar, input.yapilanIslemler, input.siparisNo, JSON.stringify(input.servis), input.firmaAdi, now, now, version).run(); }
  catch (error) { if (error instanceof Error && error.message.toLowerCase().includes("unique")) throw new Error("Bu seri numarası sistemde zaten kayıtlı!"); throw error; }
  return { success: true, message: "Müşteri kaydı başarıyla oluşturuldu.", row: id, kayitId: id };
}

function safeDbRow(record: Device) { return record; }

function reportDateKey(date: Date) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(date); }
function dateAtIstanbulParts(value: string) {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match || !dateValid(value)) throw new Error("invalid date");
  return value;
}
function orderReport(list: Device[], requestedYear?: unknown) {
  const now = new Date(), today = reportDateKey(now), todayDate = new Date(`${today}T12:00:00Z`);
  const currentYear = Number(today.slice(0, 4));
  const datedYears = list.flatMap((record) => {
    if (record.servis.siparisDurumu === "\u00c4\u00b0ptal" || isUnspecifiedPlatform(record.platform) || !record.siparisTarihi) return [];
    try {
      const orderDate = dateAtIstanbulParts(record.siparisTarihi);
      const date = dateAtIstanbulParts(record.gonderimTarihi || record.siparisTarihi);
      return date >= orderDate && date <= today ? [Number(date.slice(0, 4))] : [];
    } catch { return []; }
  });
  const latestDataYear = Math.max(0, ...datedYears);
  const selectedYear = requestedYear === "all" ? null : typeof requestedYear === "number" && Number.isInteger(requestedYear) && requestedYear >= 2000 && requestedYear <= currentYear ? requestedYear : latestDataYear || currentYear;
  const availableYears = new Set<number>([currentYear, ...(latestDataYear ? [latestDataYear] : [])]);
  const weekDate = new Date(todayDate); weekDate.setUTCDate(weekDate.getUTCDate() - ((weekDate.getUTCDay() + 6) % 7));
  const week = weekDate.toISOString().slice(0, 10), month = `${today.slice(0, 7)}-01`, year = selectedYear ? `${selectedYear}-01-01` : "", nextYear = selectedYear ? `${selectedYear + 1}-01-01` : "";
  const empty = () => ({ day: 0, week: 0, month: 0, year: 0 });
  const totals = empty();
  const platforms = new Map<string, { name: string; day: number; week: number; month: number; year: number; allTime: number }>();
  const trend = selectedYear === null
    ? [...new Set(datedYears)].sort((a, b) => a - b).map((value) => ({ key: String(value), count: 0 }))
    : Array.from({ length: 12 }, (_, index) => {
      const date = new Date(Date.UTC(selectedYear, index, 1));
      return { key: date.toISOString().slice(0, 7), count: 0 };
    });
  const trendByMonth = new Map<string, (typeof trend)[number]>(trend.map((entry): [string, (typeof trend)[number]] => [entry.key, entry]));
  const service = { devices: 0, visits: 0, faults: 0, pending: 0, resolved: 0, needsAttention: 0, legacy: 0 };
  const externalService = { records: 0, devices: 0, visits: 0, faults: 0, pending: 0, resolved: 0, needsAttention: 0, legacy: 0 };
  let missing = 0, invalid = 0, future = 0, allTime = 0, lifetimeTotal = 0, activeRecords = 0, cancelledRecords = 0;

  for (const record of list) {
    if (record.servis.siparisDurumu === "\u00c4\u00b0ptal") { cancelledRecords++; continue; }
    activeRecords++;
    const visits = record.basvurular || [];
    if (oldServiceRecord(record) || visits.length) service.devices++;
    service.visits += visits.length;
    const serviceSources = [record.servis, ...visits.map((visit) => visit.data.servis)];
    const faults = serviceSources.flatMap((entry) => Array.isArray(entry.arizalar) ? entry.arizalar : []);
    service.faults += faults.length;
    if (!faults.length && (record.bildirilenArizalar || record.yapilanIslemler)) service.legacy++;
    faults.forEach((fault) => {
      if (fault.durum === "Giderildi") service.resolved++;
      else if (fault.durum === "Giderilmedi") service.needsAttention++;
      else service.pending++;
    });

    const external = isUnspecifiedPlatform(record.platform);
    if (external) {
      externalService.records++;
      if (oldServiceRecord(record) || visits.length) externalService.devices++;
      externalService.visits += visits.length;
      externalService.faults += faults.length;
      if (!faults.length && (record.bildirilenArizalar || record.yapilanIslemler)) externalService.legacy++;
      faults.forEach((fault) => {
        if (fault.durum === "Giderildi") externalService.resolved++;
        else if (fault.durum === "Giderilmedi") externalService.needsAttention++;
        else externalService.pending++;
      });
      continue;
    }

    if (!record.siparisTarihi) { missing++; continue; }
    let orderDate: string;
    try { orderDate = dateAtIstanbulParts(record.siparisTarihi); } catch { invalid++; continue; }
    if (orderDate > today) { future++; continue; }
    const shippedDate = record.gonderimTarihi || record.siparisTarihi;
    let date: string;
    try { date = dateAtIstanbulParts(shippedDate); } catch { invalid++; continue; }
    if (date < orderDate) { invalid++; continue; }
    if (date > today) { future++; continue; }

    const recordYear = Number(date.slice(0, 4));
    availableYears.add(recordYear);
    const company = companyKey(record.firmaAdi);
    const name = record.platform === "Kurumsal"
      ? company.replace(/[^a-z0-9]/g, "") === "dr" ? "D&R" : company === "rxdynamic" ? "RXDynamic" : record.firmaAdi || "Kurumsal"
      : record.platform.trim() || "Belirtilmemi\u015f";
    const key = normalized(name);
    let platform = platforms.get(key);
    if (!platform) { platform = { name, ...empty(), allTime: 0 }; platforms.set(key, platform); }
    platform.allTime++;
    lifetimeTotal++;
    if (selectedYear !== null && recordYear !== selectedYear) continue;
    allTime++;
    const trendBucket = trendByMonth.get(selectedYear === null ? String(recordYear) : date.slice(0, 7));
    if (trendBucket) trendBucket.count++;
    const flags = { day: date === today, week: date >= week, month: date >= month, year: selectedYear === null || (date >= year && date < nextYear) };
    (Object.keys(flags) as (keyof typeof flags)[]).forEach((period) => {
      if (flags[period]) { totals[period]++; platform[period]++; }
    });
  }

  const isUnspecified = (name: string) => normalized(name).startsWith(normalized("Belirtilmemi\u015f"));
  const platformRows = [...platforms.values()].sort((a, b) => Number(isUnspecified(a.name)) - Number(isUnspecified(b.name)) || b.year - a.year || a.name.localeCompare(b.name, "tr"));
  return {
    today,
    selectedYear,
    availableYears: [...availableYears].sort((a, b) => b - a),
    updated: new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(now),
    totals,
    platforms: platformRows,
    trend,
    missing,
    invalid,
    future,
    allTime,
    lifetimeTotal,
    records: { total: list.length, active: activeRecords, cancelled: cancelledRecords, excludedByDate: Math.max(0, activeRecords - externalService.records - allTime) },
    service,
    externalService,
  };
}
function faultOutput(record: Device) {
  const service = record.servis || serviceDefaults(), faults = service.arizalar || [];
  return faults.map((fault) => ({ ...fault, customer: record.adSoyad, serial: record.seriNo }));
}
function exportPlatformName(record: Device) {
  if (record.platform !== "Kurumsal") return record.platform || "Belirtilmemi\u015f";
  const company = text(record.firmaAdi);
  const key = companyKey(company).replace(/[^a-z0-9]/g, "");
  if (key === "dr") return "D&R";
  if (key === "rxdynamic") return "RXDynamic";
  return company || "Kurumsal";
}
function serviceExportData(list: Device[], includeAllRecords = false) {
  const customers: unknown[][] = [["Ad Soyad", "Telefon Nu", "Adres", "Seri Nu (S/N)", "Platform", "E-posta Adresi", "Sipariş Nu", "Sipariş Tarihi", "Satış Gönderim Tarihi", "Servis Durumu", "Form Tarihi", "Servise Geliş", "Müşteriye Yeniden Gönderim", "Arıza İşlem Süresi", "Ürün", "Onarım Durumu", "Cihaz Durumu", "Garanti Türü", "Talep Edilen Ücret (TL)", "Teknik Servis Yetkilisi", "Arıza Sayısı", "İşlem Sayısı"]];
  const faults: unknown[][] = [["Ad Soyad", "Seri Nu (S/N)", "Ürün", "Bildirilen Arıza", "Servise Geliş Tarihi", "Yeniden Gönderim Tarihi", "Arıza Türü", "Arıza Sebebi", "Arıza Durumu", "İşlem Sayısı"]];
  const operations: unknown[][] = [["Ad Soyad", "Seri Nu (S/N)", "Ürün", "Bildirilen Arıza", "Yapılan İşlem", "Değiştirilen Parça", "Test ve Sonuç"]];
  const outputs = list.flatMap((record) => {
    const results: Device[] = (record.basvurular || []).map((visit) => ({ ...record, ...visit.data.customer, firmaAdi: "", platform: exportPlatformName(record), gonderimTarihi: "", bildirilenArizalar: "", yapilanIslemler: "", servis: visit.data.servis, basvurular: [] }));
    if (includeAllRecords || oldServiceRecord(record)) {
      const old = { ...record, basvurular: [] };
      if (!includeAllRecords && record.platform === "Kurumsal") Object.assign(old, { firmaAdi: "", siparisNo: "", siparisTarihi: "", gonderimTarihi: "", platform: exportPlatformName(record) });
      results.unshift(old);
    }
    return results;
  });
  outputs.forEach((r) => {
    const s = r.servis || serviceDefaults(), a = s.arizalar || [], ops = a.flatMap((f) => f.islemler || []);
    customers.push([r.adSoyad, r.telefon, r.adres, r.seriNo, exportPlatformName(r), r.email, r.siparisNo, dateLabel(r.siparisTarihi), dateLabel(r.gonderimTarihi), status(r), dateLabel(s.formTarihi), dateLabel(s.serviseGelis), dateLabel(s.tekrarGonderim), s.sure, "Loona Petbot", s.onarim, s.cihaz, s.garanti, s.ucret, s.yetkili, a.length, ops.length]);
    a.forEach((f) => faults.push([r.adSoyad, r.seriNo, "Loona Petbot", f.bildirim, dateLabel(f.serviseGelis), dateLabel(f.tekrarGonderim), f.tur, f.sebep, f.durum, f.islemler?.length || 0]));
    if (ops.length) {
      const numbered = (items: unknown[], key: string) => items.map((item, i) => `${i + 1}. ${text((item as Record<string, unknown>)[key]) || "—"}`).join("\n");
      const opFaults = a.flatMap((f) => (f.islemler || []).map(() => ({ bildirim: f.bildirim })));
      operations.push([r.adSoyad, r.seriNo, "Loona Petbot", numbered(opFaults, "bildirim"), numbered(ops, "islem"), numbered(ops, "parca"), numbered(ops, "test")]);
    }
  });
  return { count: outputs.length, sheets: [{ name: includeAllRecords ? "T\u00fcm Kay\u0131tlar" : "Servis Kay\u0131tlar\u0131", rows: customers }, { name: "Ar\u0131zalar", rows: faults }, { name: "Yap\u0131lan \u0130\u015flemler", rows: operations }] };
}

function technicalServiceSingleSheetData(list: Device[]) {
  const rows: unknown[][] = [["Kaynak", "Ad Soyad", "Telefon", "E-posta", "Adres", "Seri Nu (S/N)", "Platform", "Sipari\u015f Nu", "Sipari\u015f Tarihi", "Sat\u0131\u015f G\u00f6nderim Tarihi", "Servis Durumu", "Form Tarihi", "Servise Geli\u015f", "M\u00fc\u015fteriye Yeniden G\u00f6nderim", "Ar\u0131za \u0130\u015flem S\u00fcresi", "Onar\u0131m Durumu", "Cihaz Durumu", "Garanti T\u00fcr\u00fc", "Talep Edilen \u00dccret (TL)", "Teknik Servis Yetkilisi", "Ar\u0131zalar ve Yap\u0131lan \u0130\u015flemler"]];
  for (const record of list) {
    const entries: { customer: Device; service: Service }[] = [];
    if (oldServiceRecord(record)) entries.push({ customer: record, service: record.servis || serviceDefaults() });
    for (const visit of record.basvurular || []) entries.push({ customer: { ...record, ...visit.data.customer, firmaAdi: record.firmaAdi, platform: record.platform }, service: visit.data.servis || serviceDefaults() });
    for (const entry of entries) {
      const service = entry.service || serviceDefaults();
      const faults = service.arizalar || [];
      const faultDetails = faults.map((fault, index) => {
        const operations = (fault.islemler || []).map((operation) => [operation.islem, operation.parca ? `Par\u00e7a: ${operation.parca}` : "", operation.test ? `Test: ${operation.test}` : ""].filter(Boolean).join(" \u00b7 ")).filter(Boolean).join("\n  ");
        return [`${index + 1}. ${fault.bildirim} \u2014 ${fault.durum}`, fault.tur && `T\u00fcr: ${fault.tur}`, fault.sebep && `Sebep: ${fault.sebep}`, fault.serviseGelis && `Servise geli\u015f: ${dateLabel(fault.serviseGelis)}`, fault.tekrarGonderim && `Yeniden g\u00f6nderim: ${dateLabel(fault.tekrarGonderim)}`, operations && `\u0130\u015flemler:\n  ${operations}`].filter(Boolean).join("\n");
      }).join("\n\n") || [record.bildirilenArizalar, record.yapilanIslemler].filter(Boolean).join("\n");
      const customer = entry.customer;
      rows.push([isUnspecifiedPlatform(record.platform) ? "Harici" : "Bizden", customer.adSoyad, customer.telefon, customer.email, customer.adres, record.seriNo, exportPlatformName(record), customer.siparisNo || record.siparisNo, dateLabel(record.siparisTarihi), dateLabel(record.gonderimTarihi), status({ ...record, servis: service }), dateLabel(service.formTarihi), dateLabel(service.serviseGelis), dateLabel(service.tekrarGonderim), service.sure, service.onarim, service.cihaz, service.garanti, service.ucret, service.yetkili, faultDetails]);
    }
  }
  return { count: rows.length - 1, sheets: [{ name: "Teknik Servis", rows }] };
}

async function handleRpc(env: Env, method: string, args: unknown[]) {
  const list = () => records(env);
  switch (method) {
    case "kayitEkle": return saveRecord(env, (args[0] || {}) as Record<string, unknown>);
    case "kurumsalTopluKayit": {
      const form = (args[0] || {}) as Record<string, unknown>, serials = args[1];
      if (form.platform !== "Kurumsal" || !text(form.firmaAdi)) throw new Error("Firma adı gerekli.");
      if (!Array.isArray(serials) || !serials.length || serials.length > 100) throw new Error("1–100 seri numarası girin.");
      const clean = serials.map(text);
      if (clean.some((x) => !x) || new Set(clean.map(normalized)).size !== clean.length) throw new Error("Boş veya tekrarlanan seri numarası.");
      const saved: string[] = [], failed: string[] = [];
      for (const serial of clean) {
        try { await saveRecord(env, { ...form, seriNo: serial, servis: {} }); saved.push(serial); }
        catch (error) { failed.push(`${serial}: ${error instanceof Error ? error.message : "Kayıt yapılamadı."}`); }
      }
      return { success: !failed.length, saved, failed };
    }
    case "kurumsalFirmalariGetir": {
      const names = (await list()).filter((r) => r.platform === "Kurumsal" && r.firmaAdi).map((r) => r.firmaAdi);
      return [...new Map(names.map((name) => [companyKey(name), name])).values()].sort((a, b) => a.localeCompare(b, "tr"));
    }
    case "kayitSorgula": {
      const filters = (args[0] || {}) as Record<string, unknown>, keys = ["adSoyad", "telefon", "seriNo", "email", "siparisNo"];
      if (!keys.some((key) => text(filters[key]))) throw new Error("En az bir arama alanı girin.");
      return (await list()).filter((r) => keys.every((key) => {
        const query = text(filters[key]); if (!query) return true;
        const direct = key === "telefon" ? digits(r[key as keyof Device]).includes(digits(query)) : normalized(r[key as keyof Device]).includes(normalized(query));
        const company = key === "adSoyad" && normalized(r.firmaAdi).includes(normalized(query));
        const visits = (r.basvurular || []).some((visit) => key === "telefon" ? digits(visit.data.customer[key]).includes(digits(query)) : normalized(visit.data.customer[key]).includes(normalized(query)));
        return direct || company || visits;
      })).slice(0, 200).map(safeDbRow);
    }
    case "tumKayitlariGetir": {
      const offset = Math.max(0, Math.floor(Number(args[0]) || 0)), limit = Math.min(100, Math.max(1, Math.floor(Number(args[1]) || 50)));
      const filters = (args[2] || {}) as Record<string, unknown>, q = text(filters.q);
      const matched = (await list()).filter((r) => (!filters.platform || r.platform === filters.platform) && (!filters.durum || status(r) === filters.durum) && (!filters.servisIslemi || serviceRecord(r)) && (!filters.kaynak || (filters.kaynak === "harici" ? isUnspecifiedPlatform(r.platform) : !isUnspecifiedPlatform(r.platform))) && (!filters.bekleyenAriza || hasPendingFault(r)) && (!q || hasSearch(r, q)));
      const platformCounts = new Map<string, { key: string; label: string; count: number }>();
      matched.forEach((record) => {
        let key: string, label: string;
        if (record.platform === "Kurumsal") {
          const company = text(record.firmaAdi) || "Kurumsal";
          const normalizedCompany = companyKey(company);
          label = normalizedCompany.replace(/[^a-z0-9]/g, "") === "dr" ? "D&R" : normalizedCompany === "rxdynamic" ? "RXDynamic" : company;
          key = `company:${normalizedCompany || "kurumsal"}`;
        } else {
          label = text(record.platform) || "Belirtilmemiş";
          key = `platform:${normalized(record.platform) || "belirtilmemiş"}`;
        }
        const entry = platformCounts.get(key);
        if (entry) entry.count++;
        else platformCounts.set(key, { key, label, count: 1 });
      });
      const sortedPlatformCounts = [...platformCounts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "tr"));
      const rows: (Device | { firmaGrubu: true; firmaKey: string; adSoyad: string; adet: number; servisAdet: number; iptalAdet: number })[] = [], groups = new Map<string, { firmaGrubu: true; firmaKey: string; adSoyad: string; adet: number; servisAdet: number; iptalAdet: number }>();
      matched.forEach((r) => {
        if (r.platform === "Kurumsal" && normalized(r.firmaAdi)) {
          const key = companyKey(r.firmaAdi); let group = groups.get(key);
          if (!group) { group = { firmaGrubu: true, firmaKey: key, adSoyad: r.firmaAdi, adet: 0, servisAdet: 0, iptalAdet: 0 }; groups.set(key, group); rows.push(group); }
          group.adet++; if (serviceRecord(r)) group.servisAdet++; if (r.servis.siparisDurumu === "İptal") group.iptalAdet++;
        } else rows.push(r);
      });
      return { total: matched.length, cardTotal: rows.length, platformCounts: sortedPlatformCounts, rows: rows.slice(offset, offset + limit), nextOffset: offset + limit < rows.length ? offset + limit : null };
    }
    case "kurumsalFirmaCihazlari": {
      const key = companyKey(args[0]), offset = Math.max(0, Math.floor(Number(args[1]) || 0)), filters = (args[2] || {}) as Record<string, unknown>, q = text(filters.q);
      if (!key) throw new Error("Firma seçin.");
      const matched = (await list()).filter((r) => r.platform === "Kurumsal" && companyKey(r.firmaAdi) === key && (!filters.durum || status(r) === filters.durum) && (!filters.servisIslemi || serviceRecord(r)) && (!filters.kaynak || (filters.kaynak === "harici" ? isUnspecifiedPlatform(r.platform) : !isUnspecifiedPlatform(r.platform))) && (!filters.bekleyenAriza || hasPendingFault(r)) && (!q || hasSearch(r, q)));
      return { total: matched.length, rows: matched.slice(offset, offset + 50), nextOffset: offset + 50 < matched.length ? offset + 50 : null };
    }
    case "kayitGuncelle": {
      const form = (args[0] || {}) as Record<string, unknown>, input = normalizeRecordInput(form);
      const current = await env.DB.prepare("SELECT * FROM loona_devices WHERE id = ?").bind(text(form.kayitId)).first<DeviceRow>();
      if (!current) throw new Error("Kayıt bulunamadı.");
      if (text(form.orijinalSurum) !== current.version) throw new Error("Kayıt değişti; yeniden açın.");
      if (current.platform === "Kurumsal" && !current.company_name) throw new Error("Önce firma alanlarını güncelleyin.");
      if (current.serial_number !== text(form.orijinalSeriNo) || current.customer_name !== text(form.orijinalAdSoyad)) throw new Error("Kayıt siz açtıktan sonra değişmiş olabilir. Yeniden sorgulayın.");
      const currentService = parseJson<Service>(current.service_json, serviceDefaults());
      const serviceHasData = input.servis.arizalar.length > 0 || SERVICE_FIELDS.some((key) => text(input.servis[key]));
      if (currentService.siparisDurumu === "İptal" && (input.gonderimTarihi || serviceHasData)) throw new Error("Önce iptali geri alın.");
      if (input.seriNo && input.seriNo.toLocaleLowerCase("tr-TR") !== current.serial_number.toLocaleLowerCase("tr-TR")) {
        const duplicate = await env.DB.prepare("SELECT id FROM loona_devices WHERE serial_number = ? COLLATE NOCASE AND id <> ? LIMIT 1").bind(input.seriNo, current.id).first();
        if (duplicate) throw new Error("Bu seri numarası başka bir kayıtta bulunuyor.");
      }
      const version = uuid(), now = new Date().toISOString();
      const updated = await env.DB.prepare(`UPDATE loona_devices SET customer_name=?, phone=?, address=?, serial_number=?, platform=?, email=?, order_date=?, shipment_date=?, legacy_faults=?, legacy_operations=?, order_number=?, service_json=?, company_name=?, updated_at=?, version=? WHERE id=? AND version=?`)
        .bind(input.adSoyad, input.telefon, input.adres, input.seriNo, input.platform, input.email, input.siparisTarihi, input.gonderimTarihi, input.bildirilenArizalar, input.yapilanIslemler, input.siparisNo, JSON.stringify({ ...input.servis, siparisDurumu: currentService.siparisDurumu === "İptal" ? "İptal" : input.servis.siparisDurumu }), input.firmaAdi, now, version, current.id, current.version).run();
      if (!updated.meta.changes) throw new Error("Kayıt değişti; yeniden açın.");
      return { success: true, message: "Kayıt güncellendi.", satir: current.id };
    }
    case "basvuruKaydet": {
      const ref = (args[0] || {}) as Record<string, unknown>, payload = (args[1] || {}) as Record<string, unknown>;
      const id = text(ref.kayitId), row = await env.DB.prepare("SELECT * FROM loona_devices WHERE id = ?").bind(id).first<DeviceRow>();
      if (!row || row.version !== text(ref.surum)) throw new Error("Cihaz kaydı değişti; yeniden açın.");
      if (!row.serial_number) throw new Error("Önce cihazın seri numarasını kaydedin.");
      const existingService = parseJson<Service>(row.service_json, serviceDefaults());
      if (existingService.siparisDurumu === "İptal") throw new Error("İptal edilmiş cihaz için önce siparişi etkinleştirin.");
      const sourceCustomer = (payload.customer || {}) as Record<string, unknown>, customer: Record<string, string> = {};
      for (const key of ["adSoyad", "telefon", "email", "adres", "siparisNo", "siparisTarihi"]) customer[key] = text(sourceCustomer[key]).slice(0, 2000);
      if (!customer.adSoyad) throw new Error("Servise gönderen kişinin adı gerekli.");
      if (customer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email)) throw new Error("E-posta geçersiz.");
      if (!dateValid(customer.siparisTarihi)) throw new Error("Tarih YYYY-AA-GG biçiminde olmalıdır.");
      const service = serviceJson(payload.servis);
      if (!service.formTarihi) service.formTarihi = todayIstanbul();
      if (!service.arizalar.length) throw new Error("En az bir arıza bildirimi gerekli.");
      const visitId = text(payload.id) || uuid(), old = await env.DB.prepare("SELECT * FROM loona_service_visits WHERE id = ? AND device_id = ?").bind(visitId, id).first<VisitRow>();
      if (text(payload.id) && (!old || old.version !== text(payload.version))) throw new Error("Başvuru değişti; yeniden açın.");
      const now = new Date().toISOString(), version = uuid(), customerJson = JSON.stringify(customer), serviceValue = JSON.stringify(service);
      if ((customerJson + serviceValue).length > 45000) throw new Error("Başvuru çok uzun.");
      if (old) {
        const updated = await env.DB.prepare("UPDATE loona_service_visits SET serial_number=?, customer_json=?, service_json=?, updated_at=?, version=? WHERE id=? AND version=?").bind(row.serial_number, customerJson, serviceValue, now, version, visitId, old.version).run();
        if (!updated.meta.changes) throw new Error("Başvuru değişti; yeniden açın.");
      }
      else await env.DB.prepare("INSERT INTO loona_service_visits (id, device_id, serial_number, customer_json, service_json, created_at, updated_at, version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(visitId, id, row.serial_number, customerJson, serviceValue, now, now, version).run();
      return { success: true };
    }
    case "servisPdfOlustur": {
      const ref = (args[0] || {}) as Record<string, unknown>, r = (await list()).find((device) => ref.kayitId ? device.kayitId === ref.kayitId : device.satir === Number(ref.satir) && device.surum === ref.surum);
      if (!r) throw new Error("Kayıt bulunamadı; yeniden açın.");
      let output: Device & { servisBelgesi?: boolean } = { ...r, basvurular: [] };
      if (ref.basvuruId) {
        const v = (r.basvurular || []).find((visit) => visit.id === ref.basvuruId);
        if (!v) throw new Error("Başvuru bulunamadı.");
        output = { ...r, ...v.data.customer, firmaAdi: "", platform: "", gonderimTarihi: "", bildirilenArizalar: "", yapilanIslemler: "", servis: v.data.servis, basvurular: [], servisBelgesi: true };
      } else if (ref.sadeceKayit) output = { ...output, servis: { ...serviceDefaults(), siparisDurumu: r.servis.siparisDurumu }, bildirilenArizalar: "", yapilanIslemler: "" };
      else if (r.platform === "Kurumsal" && oldServiceRecord(r)) output = { ...output, firmaAdi: "", platform: "", siparisNo: "", siparisTarihi: "", gonderimTarihi: "", servisBelgesi: true };
      if (output.servisBelgesi) delete (output as Partial<Device>).firmaAdi;
      const today = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", day: "2-digit", month: "2-digit", year: "numeric" }).format(new Date());
      return { record: output, today, filename: `${serviceRecord(output) ? "LOONA_Teknik_Servis_" : "LOONA_Kayit_Bilgisi_"}${String(r.seriNo || r.satir).replace(/[^a-zA-Z0-9_-]/g, "_")}.pdf` };
    }
    case "siparisRaporu": return orderReport(await list(), args[0]);
    case "loonaHareketleriGetir": {
      const limit = Math.min(100, Math.max(1, Math.floor(Number(args[0]) || 50)));
      const result = await env.DB.prepare("SELECT id, activity_type, customer_name, serial_number, platform_label, changed_fields, occurred_at FROM loona_activity ORDER BY occurred_at DESC, id DESC LIMIT ?").bind(limit).all<ActivityRow>();
      return result.results;
    }
    case "servisExcelOlustur": return serviceExportData(await list());
    case "teknikServisTekSayfaExcel": return technicalServiceSingleSheetData(await list());
    case "tumKayitExcelOlustur": return serviceExportData(await list(), true);
    default: throw new Error("İstenen işlem bulunamadı.");
  }
}

export async function handleLoonaRequest(request: Request, env: Env) {
  if (request.method !== "POST") return Response.json({ error: "Yalnızca POST desteklenir." }, { status: 405 });
  const input = await request.json().catch(() => null) as { method?: unknown; args?: unknown } | null;
  if (!input || typeof input.method !== "string" || !Array.isArray(input.args)) return Response.json({ error: "İstek gövdesi geçerli değil." }, { status: 400 });
  try {
    const result = await handleRpc(env, input.method, input.args);
    return Response.json({ result }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "İşlem tamamlanamadı.";
    return Response.json({ error: message }, { status: 400, headers: { "Cache-Control": "no-store" } });
  }
}
