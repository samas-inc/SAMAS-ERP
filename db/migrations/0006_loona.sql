CREATE TABLE IF NOT EXISTS loona_devices (
  id TEXT PRIMARY KEY NOT NULL,
  customer_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  platform TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  order_date TEXT NOT NULL DEFAULT '',
  shipment_date TEXT NOT NULL DEFAULT '',
  legacy_faults TEXT NOT NULL DEFAULT '',
  legacy_operations TEXT NOT NULL DEFAULT '',
  order_number TEXT NOT NULL DEFAULT '',
  service_json TEXT NOT NULL DEFAULT '{}',
  company_name TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_loona_devices_created_at
  ON loona_devices(created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS idx_loona_devices_serial_unique
  ON loona_devices(serial_number COLLATE NOCASE)
  WHERE TRIM(serial_number) <> '';

CREATE INDEX IF NOT EXISTS idx_loona_devices_company
  ON loona_devices(company_name COLLATE NOCASE);

CREATE TABLE IF NOT EXISTS loona_service_visits (
  id TEXT PRIMARY KEY NOT NULL,
  device_id TEXT NOT NULL,
  serial_number TEXT NOT NULL DEFAULT '',
  customer_json TEXT NOT NULL DEFAULT '{}',
  service_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  version TEXT NOT NULL,
  FOREIGN KEY(device_id) REFERENCES loona_devices(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_loona_service_visits_device
  ON loona_service_visits(device_id, created_at DESC);
