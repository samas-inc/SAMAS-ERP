export const LOONA_MARKETPLACE_PREFILL_KEY = "samas-loona-marketplace-prefill";

export type LoonaMarketplacePrefill = {
  platform: "Trendyol" | "Hepsiburada" | "Shopify";
  adSoyad: string;
  adres: string;
  siparisNo: string;
  siparisTarihi: string;
  gonderimTarihi: string;
};
