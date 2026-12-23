ALTER TABLE marketplace_catalog_products ADD COLUMN seller_stock_code TEXT;
CREATE INDEX IF NOT EXISTS idx_marketplace_catalog_stock_code
  ON marketplace_catalog_products(marketplace, seller_stock_code);
