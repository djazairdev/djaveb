CREATE TABLE workflow_run (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  version INTEGER NOT NULL CHECK(version >= 1),
  status TEXT NOT NULL CHECK(status IN ('created', 'validated', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'uncertain')),
  snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND length(snapshot_json) <= 65536),
  last_event_id TEXT NOT NULL CHECK(length(last_event_id) BETWEEN 1 AND 128),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, id)
);

CREATE INDEX workflow_run_status_idx ON workflow_run(organization_id, status, updated_at);

CREATE TABLE workflow_run_step (
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  node_id TEXT NOT NULL CHECK(length(node_id) BETWEEN 1 AND 128),
  node_type TEXT NOT NULL CHECK(length(node_type) BETWEEN 1 AND 128),
  status TEXT NOT NULL CHECK(status IN ('started', 'succeeded', 'failed', 'uncertain')),
  side_effecting INTEGER NOT NULL CHECK(side_effecting IN (0, 1)),
  idempotency_key TEXT NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
  payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND length(payload_json) <= 16384),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, run_id, node_id),
  FOREIGN KEY(organization_id, run_id)
    REFERENCES workflow_run(organization_id, id) ON DELETE CASCADE
);

CREATE INDEX workflow_run_step_status_idx ON workflow_run_step(organization_id, run_id, status);
CREATE UNIQUE INDEX workflow_run_step_idempotency_unique
  ON workflow_run_step(organization_id, run_id, idempotency_key);

CREATE TABLE workflow_run_event (
  organization_id TEXT NOT NULL,
  run_id TEXT NOT NULL,
  event_id TEXT NOT NULL CHECK(length(event_id) BETWEEN 1 AND 128),
  request_json TEXT NOT NULL CHECK(json_valid(request_json) AND length(request_json) <= 80000),
  resulting_version INTEGER NOT NULL CHECK(resulting_version >= 2),
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, run_id, event_id),
  FOREIGN KEY(organization_id, run_id)
    REFERENCES workflow_run(organization_id, id) ON DELETE CASCADE
);
