ALTER TABLE marketplace_shipment_lines ADD COLUMN discount_cents INTEGER;
ALTER TABLE marketplace_shipment_lines ADD COLUMN package_total_cents INTEGER;
ALTER TABLE marketplace_shipment_lines ADD COLUMN delivery_address TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN shipment_number TEXT;

CREATE TABLE IF NOT EXISTS marketplace_catalog_products (
  id TEXT PRIMARY KEY NOT NULL,
  marketplace TEXT NOT NULL CHECK (marketplace IN ('trendyol', 'hepsiburada')),
  content_id TEXT NOT NULL,
  product_main_id TEXT,
  marketplace_sku TEXT NOT NULL COLLATE NOCASE,
  barcode TEXT,
  title TEXT NOT NULL,
  image_url TEXT,
  is_active INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  quantity REAL,
  sale_price_cents INTEGER,
  updated_at TEXT NOT NULL,
  UNIQUE (marketplace, marketplace_sku)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_catalog_status
  ON marketplace_catalog_products(marketplace, is_active, title);

CREATE TABLE IF NOT EXISTS marketplace_returns (
  id TEXT PRIMARY KEY NOT NULL,
  marketplace TEXT NOT NULL CHECK (marketplace IN ('trendyol', 'hepsiburada')),
  claim_id TEXT NOT NULL,
  claim_item_id TEXT NOT NULL,
  order_package_id TEXT,
  order_number TEXT NOT NULL,
  marketplace_sku TEXT,
  product_name TEXT,
  quantity REAL NOT NULL DEFAULT 1,
  unit_price_cents INTEGER,
  status TEXT NOT NULL,
  order_date TEXT,
  claim_date TEXT,
  customer_name TEXT,
  cargo_company TEXT,
  tracking_number TEXT,
  tracking_url TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (marketplace, claim_id, claim_item_id)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_returns_status
  ON marketplace_returns(marketplace, status, claim_date DESC);
