CREATE TRIGGER IF NOT EXISTS ikas_fulfilled_insert
AFTER INSERT ON ikas_orders
BEGIN
  INSERT INTO ikas_dispatch(id,order_id,product_id,quantity,shipped_at,order_number)
  SELECT l.value->>'id', NEW.id, m.product_id, l.value->>'quantity',
         l.value->>'prepared_at', NEW.snapshot->>'number'
  FROM json_each(NEW.snapshot,'$.lines') l
  JOIN ikas_mappings m ON m.variant=l.value->>'marketplace_sku'
  JOIN products p ON p.id=m.product_id AND p.is_active=1
  WHERE l.value->>'status'='processing' AND l.value->>'package_status'='FULFILLED'
    AND julianday(l.value->>'prepared_at') >= julianday(m.since)
    AND julianday(l.value->>'prepared_at') >= julianday('2026-12-30T13:37:00Z')
  ON CONFLICT(id) DO NOTHING;
END;

CREATE TRIGGER IF NOT EXISTS ikas_fulfilled_update
AFTER UPDATE OF snapshot ON ikas_orders
BEGIN
  INSERT INTO ikas_dispatch(id,order_id,product_id,quantity,shipped_at,order_number)
  SELECT l.value->>'id', NEW.id, m.product_id, l.value->>'quantity',
         l.value->>'prepared_at', NEW.snapshot->>'number'
  FROM json_each(NEW.snapshot,'$.lines') l
  JOIN ikas_mappings m ON m.variant=l.value->>'marketplace_sku'
  JOIN products p ON p.id=m.product_id AND p.is_active=1
  WHERE l.value->>'status'='processing' AND l.value->>'package_status'='FULFILLED'
    AND julianday(l.value->>'prepared_at') >= julianday(m.since)
    AND NOT EXISTS (
      SELECT 1 FROM json_each(OLD.snapshot,'$.lines') prev
      WHERE prev.value->>'id'=l.value->>'id' AND prev.value->>'status' IN ('processing','delivered','cancelled','refund')
    )
  ON CONFLICT(id) DO NOTHING;
END;
