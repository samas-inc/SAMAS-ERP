CREATE TABLE IF NOT EXISTS ikas_orders (
  id TEXT PRIMARY KEY,
  updated_at TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
);
CREATE TABLE IF NOT EXISTS ikas_mappings (
  id TEXT PRIMARY KEY,
  variant TEXT UNIQUE NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  since TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS ikas_catalog (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  variants TEXT NOT NULL CHECK(json_valid(variants))
);
CREATE TABLE IF NOT EXISTS ikas_dispatch (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id),
  quantity INTEGER NOT NULL CHECK(quantity > 0),
  shipped_at TEXT NOT NULL,
  order_number TEXT NOT NULL,
  reversed_at TEXT
);
CREATE INDEX IF NOT EXISTS ikas_dispatch_order ON ikas_dispatch(order_id);
CREATE TRIGGER IF NOT EXISTS ikas_stock_out AFTER INSERT ON ikas_dispatch
BEGIN
  INSERT INTO stock_movements (id,product_id,type,quantity,occurred_at,note,created_at,updated_at)
  VALUES (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-a' || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))),NEW.product_id,'out',NEW.quantity,NEW.shipped_at,
    'ikas ' || NEW.order_number || ' kargoya teslim edildi',datetime('now'),datetime('now'));
END;
CREATE TRIGGER IF NOT EXISTS ikas_stock_cancel AFTER UPDATE OF reversed_at ON ikas_dispatch
WHEN OLD.reversed_at IS NULL AND NEW.reversed_at IS NOT NULL
BEGIN
  INSERT INTO stock_movements (id,product_id,type,quantity,occurred_at,note,created_at,updated_at)
  VALUES (lower(hex(randomblob(4)) || '-' || hex(randomblob(2)) || '-4' || substr(hex(randomblob(2)),2) || '-a' || substr(hex(randomblob(2)),2) || '-' || hex(randomblob(6))),NEW.product_id,'in',NEW.quantity,NEW.reversed_at,
    'ikas ' || NEW.order_number || ' iptal edildi',datetime('now'),datetime('now'));
END;

CREATE TRIGGER IF NOT EXISTS ikas_delivery_insert AFTER INSERT ON ikas_orders
BEGIN
  INSERT INTO ikas_dispatch(id, order_id, product_id, quantity, shipped_at, order_number)
  SELECT l.value->>'id', NEW.id, m.product_id, l.value->>'quantity',
         l.value->>'delivered_at', NEW.snapshot->>'number'
  FROM json_each(NEW.snapshot,'$.lines') l
  JOIN ikas_mappings m ON m.variant=l.value->>'marketplace_sku'
  JOIN products p ON p.id=m.product_id AND p.is_active=1
  WHERE l.value->>'status'='delivered'
    AND l.value->>'prepared_at' >= m.since
  ON CONFLICT(id) DO NOTHING;
END;
CREATE TRIGGER IF NOT EXISTS ikas_delivery_update AFTER UPDATE OF snapshot ON ikas_orders
BEGIN
  INSERT INTO ikas_dispatch(id, order_id, product_id, quantity, shipped_at, order_number)
  SELECT l.value->>'id', NEW.id, m.product_id, l.value->>'quantity',
         l.value->>'delivered_at', NEW.snapshot->>'number'
  FROM json_each(NEW.snapshot,'$.lines') l
  JOIN ikas_mappings m ON m.variant=l.value->>'marketplace_sku'
  JOIN products p ON p.id=m.product_id AND p.is_active=1
  WHERE l.value->>'status'='delivered'
    AND l.value->>'prepared_at' >= m.since
  ON CONFLICT(id) DO NOTHING;
  UPDATE ikas_dispatch SET reversed_at=NEW.updated_at
  WHERE order_id=NEW.id AND reversed_at IS NULL AND id IN (
    SELECT value->>'id' FROM json_each(NEW.snapshot,'$.lines') WHERE value->>'status'='cancelled'
  );
END;
