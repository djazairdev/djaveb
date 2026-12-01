CREATE TABLE workflow_outbox (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK(event_type = 'run.dispatch'),
  deduplication_key TEXT NOT NULL UNIQUE CHECK(length(deduplication_key) BETWEEN 1 AND 128),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'published', 'blocked', 'cancelled', 'dead_lettered')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK(attempt_count >= 0),
  available_at INTEGER NOT NULL,
  published_at INTEGER,
  processed_at INTEGER,
  last_error_code TEXT CHECK(last_error_code IS NULL OR length(last_error_code) <= 64),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(organization_id, run_id) REFERENCES workflow_run(organization_id, id) ON DELETE CASCADE
);

CREATE INDEX workflow_outbox_pending_idx ON workflow_outbox(status, available_at, created_at);
CREATE INDEX workflow_outbox_run_idx ON workflow_outbox(organization_id, run_id, created_at);

CREATE TABLE workflow_queue_receipt (
  queue_name TEXT NOT NULL CHECK(length(queue_name) BETWEEN 1 AND 128),
  outbox_id TEXT NOT NULL REFERENCES workflow_outbox(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL CHECK(length(message_id) BETWEEN 1 AND 128),
  result TEXT NOT NULL CHECK(result IN ('blocked', 'dead_lettered')),
  reason_code TEXT NOT NULL CHECK(length(reason_code) BETWEEN 1 AND 64),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(queue_name, outbox_id)
);

CREATE INDEX workflow_queue_receipt_created_idx ON workflow_queue_receipt(created_at);
