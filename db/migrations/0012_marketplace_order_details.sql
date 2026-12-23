ALTER TABLE marketplace_shipment_lines ADD COLUMN order_date TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN customer_name TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN cargo_company TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN tracking_number TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN tracking_url TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN barcode TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN marketplace_product_name TEXT;
ALTER TABLE marketplace_shipment_lines ADD COLUMN unit_price_cents INTEGER;
