CREATE TABLE IF NOT EXISTS marketplace_poll (
  marketplace TEXT PRIMARY KEY,
  fingerprint TEXT NOT NULL,
  checked_full_at INTEGER NOT NULL,
  catalog_at INTEGER NOT NULL
);
