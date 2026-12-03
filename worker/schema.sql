CREATE TABLE IF NOT EXISTS trees (
  id TEXT PRIMARY KEY,
  data TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  ip TEXT,
  sig TEXT
);

CREATE INDEX IF NOT EXISTS idx_trees_created_at ON trees (created_at);
CREATE INDEX IF NOT EXISTS idx_trees_ip_time ON trees (ip, created_at);
CREATE INDEX IF NOT EXISTS idx_trees_sig ON trees (sig, created_at);
