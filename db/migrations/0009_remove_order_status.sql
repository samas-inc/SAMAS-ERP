UPDATE loona_devices
SET service_json = json_remove(service_json, '$.siparisDurumu')
WHERE json_valid(service_json)
  AND json_type(service_json, '$.siparisDurumu') IS NOT NULL;

UPDATE loona_service_visits
SET service_json = json_remove(service_json, '$.siparisDurumu')
WHERE json_valid(service_json)
  AND json_type(service_json, '$.siparisDurumu') IS NOT NULL;
