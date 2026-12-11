CREATE TABLE IF NOT EXISTS loona_activity (
  id TEXT PRIMARY KEY NOT NULL,
  activity_type TEXT NOT NULL CHECK (activity_type IN ('record_created', 'record_updated', 'service_opened', 'service_updated')),
  customer_name TEXT NOT NULL DEFAULT '',
  serial_number TEXT NOT NULL DEFAULT '',
  platform_label TEXT NOT NULL DEFAULT '',
  occurred_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_loona_activity_occurred_at
  ON loona_activity(occurred_at DESC, id DESC);

CREATE TRIGGER IF NOT EXISTS loona_activity_device_created
AFTER INSERT ON loona_devices
BEGIN
  INSERT INTO loona_activity (id, activity_type, customer_name, serial_number, platform_label, occurred_at)
  VALUES (
    lower(hex(randomblob(16))),
    'record_created',
    CASE WHEN NEW.platform = 'Kurumsal' THEN COALESCE(NULLIF(NEW.company_name, ''), 'Kurumsal') ELSE NEW.customer_name END,
    NEW.serial_number,
    CASE WHEN NEW.platform = 'Kurumsal' THEN COALESCE(NULLIF(NEW.company_name, ''), 'Kurumsal') ELSE COALESCE(NULLIF(NEW.platform, ''), 'Belirtilmemiş') END,
    NEW.created_at
  );
END;

CREATE TRIGGER IF NOT EXISTS loona_activity_device_updated
AFTER UPDATE ON loona_devices
BEGIN
  INSERT INTO loona_activity (id, activity_type, customer_name, serial_number, platform_label, occurred_at)
  VALUES (
    lower(hex(randomblob(16))),
    'record_updated',
    CASE WHEN NEW.platform = 'Kurumsal' THEN COALESCE(NULLIF(NEW.company_name, ''), 'Kurumsal') ELSE NEW.customer_name END,
    NEW.serial_number,
    CASE WHEN NEW.platform = 'Kurumsal' THEN COALESCE(NULLIF(NEW.company_name, ''), 'Kurumsal') ELSE COALESCE(NULLIF(NEW.platform, ''), 'Belirtilmemiş') END,
    NEW.updated_at
  );
END;

CREATE TRIGGER IF NOT EXISTS loona_activity_service_created
AFTER INSERT ON loona_service_visits
BEGIN
  INSERT INTO loona_activity (id, activity_type, customer_name, serial_number, platform_label, occurred_at)
  VALUES (
    lower(hex(randomblob(16))),
    'service_opened',
    COALESCE(json_extract(NEW.customer_json, '$.adSoyad'), ''),
    NEW.serial_number,
    COALESCE((SELECT CASE WHEN platform = 'Kurumsal' THEN COALESCE(NULLIF(company_name, ''), 'Kurumsal') ELSE COALESCE(NULLIF(platform, ''), 'Belirtilmemiş') END FROM loona_devices WHERE id = NEW.device_id), 'Belirtilmemiş'),
    NEW.created_at
  );
END;

CREATE TRIGGER IF NOT EXISTS loona_activity_service_updated
AFTER UPDATE ON loona_service_visits
BEGIN
  INSERT INTO loona_activity (id, activity_type, customer_name, serial_number, platform_label, occurred_at)
  VALUES (
    lower(hex(randomblob(16))),
    'service_updated',
    COALESCE(json_extract(NEW.customer_json, '$.adSoyad'), ''),
    NEW.serial_number,
    COALESCE((SELECT CASE WHEN platform = 'Kurumsal' THEN COALESCE(NULLIF(company_name, ''), 'Kurumsal') ELSE COALESCE(NULLIF(platform, ''), 'Belirtilmemiş') END FROM loona_devices WHERE id = NEW.device_id), 'Belirtilmemiş'),
    NEW.updated_at
  );
END;
