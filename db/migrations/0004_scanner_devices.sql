CREATE TABLE IF NOT EXISTS scanner_pairings (
  code_hash TEXT PRIMARY KEY NOT NULL,
  created_by TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE INDEX IF NOT EXISTS scanner_pairings_expires_at
  ON scanner_pairings (expires_at);

CREATE TABLE IF NOT EXISTS scanner_devices (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  revoked_at TEXT
);
