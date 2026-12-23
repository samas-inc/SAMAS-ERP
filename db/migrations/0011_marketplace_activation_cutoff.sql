ALTER TABLE marketplace_shipment_lines ADD COLUMN stock_deducted INTEGER NOT NULL DEFAULT 0 CHECK (stock_deducted IN (0, 1));
ALTER TABLE marketplace_sync_state ADD COLUMN activated_at TEXT;
