ALTER TABLE loona_activity
ADD COLUMN changed_fields TEXT NOT NULL DEFAULT '[]';

DROP TRIGGER IF EXISTS loona_activity_device_updated;
CREATE TRIGGER loona_activity_device_updated
AFTER UPDATE ON loona_devices
BEGIN
  INSERT INTO loona_activity (
    id, activity_type, customer_name, serial_number, platform_label, changed_fields, occurred_at
  )
  VALUES (
    lower(hex(randomblob(16))),
    'record_updated',
    CASE WHEN NEW.platform = 'Kurumsal' THEN COALESCE(NULLIF(NEW.company_name, ''), 'Kurumsal') ELSE NEW.customer_name END,
    NEW.serial_number,
    CASE WHEN NEW.platform = 'Kurumsal' THEN COALESCE(NULLIF(NEW.company_name, ''), 'Kurumsal') ELSE COALESCE(NULLIF(NEW.platform, ''), 'Belirtilmemiş') END,
    json_array(
      CASE WHEN OLD.customer_name IS NOT NEW.customer_name THEN 'Ad Soyad' END,
      CASE WHEN OLD.phone IS NOT NEW.phone THEN 'Telefon' END,
      CASE WHEN OLD.address IS NOT NEW.address THEN 'Adres' END,
      CASE WHEN OLD.serial_number IS NOT NEW.serial_number THEN 'Seri numarası' END,
      CASE WHEN OLD.platform IS NOT NEW.platform OR OLD.company_name IS NOT NEW.company_name THEN 'Platform / Firma' END,
      CASE WHEN OLD.email IS NOT NEW.email THEN 'E-posta' END,
      CASE WHEN OLD.order_date IS NOT NEW.order_date THEN 'Sipariş tarihi' END,
      CASE WHEN OLD.shipment_date IS NOT NEW.shipment_date THEN 'Gönderim tarihi' END,
      CASE WHEN OLD.legacy_faults IS NOT NEW.legacy_faults THEN 'Arıza bildirimi' END,
      CASE WHEN OLD.legacy_operations IS NOT NEW.legacy_operations THEN 'Yapılan işlemler' END,
      CASE WHEN OLD.order_number IS NOT NEW.order_number THEN 'Sipariş numarası' END,
      CASE WHEN OLD.service_json IS NOT NEW.service_json THEN 'Teknik servis bilgileri' END
    ),
    NEW.updated_at
  );
END;

DROP TRIGGER IF EXISTS loona_activity_service_updated;
CREATE TRIGGER loona_activity_service_updated
AFTER UPDATE ON loona_service_visits
BEGIN
  INSERT INTO loona_activity (
    id, activity_type, customer_name, serial_number, platform_label, changed_fields, occurred_at
  )
  VALUES (
    lower(hex(randomblob(16))),
    'service_updated',
    COALESCE(json_extract(NEW.customer_json, '$.adSoyad'), ''),
    NEW.serial_number,
    COALESCE((SELECT CASE WHEN platform = 'Kurumsal' THEN COALESCE(NULLIF(company_name, ''), 'Kurumsal') ELSE COALESCE(NULLIF(platform, ''), 'Belirtilmemiş') END FROM loona_devices WHERE id = NEW.device_id), 'Belirtilmemiş'),
    json_array(
      CASE WHEN json_extract(OLD.customer_json, '$.adSoyad') IS NOT json_extract(NEW.customer_json, '$.adSoyad') THEN 'Servise gönderen kişi' END,
      CASE WHEN json_extract(OLD.customer_json, '$.telefon') IS NOT json_extract(NEW.customer_json, '$.telefon') THEN 'Telefon' END,
      CASE WHEN json_extract(OLD.customer_json, '$.email') IS NOT json_extract(NEW.customer_json, '$.email') THEN 'E-posta' END,
      CASE WHEN json_extract(OLD.customer_json, '$.adres') IS NOT json_extract(NEW.customer_json, '$.adres') THEN 'Adres' END,
      CASE WHEN json_extract(OLD.customer_json, '$.siparisNo') IS NOT json_extract(NEW.customer_json, '$.siparisNo') THEN 'Sipariş numarası' END,
      CASE WHEN json_extract(OLD.customer_json, '$.siparisTarihi') IS NOT json_extract(NEW.customer_json, '$.siparisTarihi') THEN 'Sipariş tarihi' END,
      CASE WHEN OLD.serial_number IS NOT NEW.serial_number THEN 'Seri numarası' END,
      CASE WHEN OLD.service_json IS NOT NEW.service_json THEN 'Teknik servis bilgileri' END
    ),
    NEW.updated_at
  );
END;
