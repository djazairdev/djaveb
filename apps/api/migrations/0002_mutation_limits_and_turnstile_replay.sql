CREATE TABLE IF NOT EXISTS order_mutation_limit (
  key_hash TEXT PRIMARY KEY NOT NULL,
  window_started_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK(attempts > 0),
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS order_mutation_limit_expiry_idx ON order_mutation_limit(expires_at);

CREATE TABLE IF NOT EXISTS turnstile_replay (
  token_hash TEXT PRIMARY KEY NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS turnstile_replay_expiry_idx ON turnstile_replay(expires_at);
