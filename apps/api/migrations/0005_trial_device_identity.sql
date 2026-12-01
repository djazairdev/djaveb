PRAGMA foreign_keys = ON;

CREATE TABLE trial_enrollment (
  organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  enrolled_by TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'enrolled' CHECK(status = 'enrolled'),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE device_pairing_token (
  token_hash TEXT PRIMARY KEY NOT NULL CHECK(length(token_hash) = 64),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  issued_by TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at),
  consumed_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE INDEX device_pairing_token_organization_expiry_idx
  ON device_pairing_token(organization_id, expires_at);

CREATE TABLE device (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  credential_hash TEXT NOT NULL UNIQUE CHECK(length(credential_hash) = 64),
  display_name TEXT NOT NULL CHECK(length(display_name) BETWEEN 1 AND 64),
  model TEXT CHECK(model IS NULL OR length(model) <= 128),
  os_build TEXT CHECK(os_build IS NULL OR length(os_build) <= 64),
  app_version TEXT CHECK(app_version IS NULL OR length(app_version) <= 64),
  state TEXT NOT NULL DEFAULT 'paired' CHECK(state IN ('paired', 'checking', 'ready', 'busy', 'paused', 'blocked', 'offline', 'revoked')),
  capability_status TEXT NOT NULL DEFAULT 'unknown' CHECK(capability_status = 'unknown'),
  paired_at INTEGER NOT NULL,
  last_seen_at INTEGER,
  revoked_at INTEGER,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, id),
  CHECK((state = 'revoked' AND revoked_at IS NOT NULL) OR (state <> 'revoked' AND revoked_at IS NULL))
);

CREATE INDEX device_organization_paired_idx ON device(organization_id, paired_at, id);

CREATE TABLE audit_event (
  id TEXT PRIMARY KEY NOT NULL,
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK(action IN ('trial.enrolled', 'device.pairing_token_issued', 'device.enrolled', 'device.token_rotated', 'device.revoked')),
  target_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json) AND length(metadata_json) <= 2048),
  created_at INTEGER NOT NULL
);

CREATE INDEX audit_event_organization_created_idx ON audit_event(organization_id, created_at, id);
