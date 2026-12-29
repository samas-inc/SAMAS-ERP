CREATE TABLE IF NOT EXISTS shopify_orders (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
);
CREATE TABLE IF NOT EXISTS shopify_mappings (
  id TEXT PRIMARY KEY,
  variant TEXT UNIQUE NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  since TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shopify_catalog (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  variants TEXT NOT NULL CHECK(json_valid(variants))
);
CREATE TABLE IF NOT EXISTS shopify_dispatch (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  shipped_at TEXT NOT NULL,
  order_number TEXT NOT NULL,
  reversed_at TEXT
);
CREATE INDEX IF NOT EXISTS shopify_dispatch_order ON shopify_dispatch(order_id);
CREATE TRIGGER IF NOT EXISTS shopify_stock_out AFTER INSERT ON shopify_dispatch
BEGIN
  INSERT INTO stock_movements (id,product_id,type,quantity,occurred_at,note,created_at,updated_at)
  VALUES (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-a' || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))),NEW.product_id,'out',NEW.quantity,NEW.shipped_at,
    'Shopify ' || NEW.order_number || ' kargoya teslim edildi',datetime('now'),datetime('now'));
END;
CREATE TRIGGER IF NOT EXISTS shopify_stock_cancel AFTER UPDATE OF reversed_at ON shopify_dispatch
WHEN OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL
BEGIN
  INSERT INTO stock_movements (id,product_id,type,quantity,occurred_at,note,created_at,updated_at)
  VALUES (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-a' || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))),NEW.product_id,'in',NEW.quantity,NEW.reversed_at,
    'Shopify ' || NEW.order_number || ' iptal edildi',datetime('now'),datetime('now'));
END;
