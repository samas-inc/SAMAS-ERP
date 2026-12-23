CREATE TABLE IF NOT EXISTS marketplace_product_mappings (
  id TEXT PRIMARY KEY NOT NULL,
  marketplace TEXT NOT NULL CHECK (marketplace IN ('trendyol', 'hepsiburada')),
  marketplace_sku TEXT NOT NULL COLLATE NOCASE,
  product_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (marketplace, marketplace_sku),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE INDEX IF NOT EXISTS idx_marketplace_mappings_product ON marketplace_product_mappings(product_id);

CREATE TABLE IF NOT EXISTS marketplace_shipment_lines (
  id TEXT PRIMARY KEY NOT NULL,
  marketplace TEXT NOT NULL CHECK (marketplace IN ('trendyol', 'hepsiburada')),
  package_id TEXT NOT NULL,
  line_id TEXT NOT NULL,
  order_number TEXT NOT NULL,
  marketplace_sku TEXT NOT NULL,
  quantity REAL NOT NULL CHECK (quantity > 0),
  product_id TEXT,
  status TEXT NOT NULL,
  shipped_at TEXT,
  cancelled_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (marketplace, package_id, line_id),
  FOREIGN KEY (product_id) REFERENCES products(id)
);

CREATE TABLE IF NOT EXISTS marketplace_sync_state (
  marketplace TEXT PRIMARY KEY NOT NULL,
  last_sync_at TEXT,
  last_error TEXT
);

CREATE INDEX IF NOT EXISTS idx_marketplace_shipment_status ON marketplace_shipment_lines(marketplace, status, updated_at DESC);
