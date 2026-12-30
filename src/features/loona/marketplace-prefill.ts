export const LOONA_MARKETPLACE_PREFILL_KEY = "samas-loona-marketplace-prefill";

export type LoonaMarketplacePrefill = {
  platform: "Trendyol" | "Hepsiburada" | "Shopify" | "ikas";
  adSoyad: string;
  telefon?: string;
  email?: string;
  adres: string;
  siparisNo: string;
  siparisTarihi: string;
  gonderimTarihi: string;
};
