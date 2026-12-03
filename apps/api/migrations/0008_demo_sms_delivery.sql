CREATE TABLE demo_sms_destination_allowlist (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  destination_hash TEXT NOT NULL CHECK(length(destination_hash) = 64),
  destination_last_digits TEXT NOT NULL CHECK(length(destination_last_digits) BETWEEN 2 AND 4),
  status TEXT NOT NULL CHECK(status IN ('approved', 'revoked')),
  created_by TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  created_at INTEGER NOT NULL,
  revoked_at INTEGER,
  PRIMARY KEY(organization_id, destination_hash),
  CHECK((status = 'approved' AND revoked_at IS NULL) OR (status = 'revoked' AND revoked_at IS NOT NULL))
);

CREATE INDEX demo_sms_destination_allowlist_status_idx
  ON demo_sms_destination_allowlist(organization_id, status, created_at);

CREATE TABLE demo_sms_destination_audit (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  destination_hash TEXT NOT NULL CHECK(length(destination_hash) = 64),
  action TEXT NOT NULL CHECK(action IN ('destination.approved', 'destination.revoked')),
  created_at INTEGER NOT NULL
);

CREATE INDEX demo_sms_destination_audit_created_idx
  ON demo_sms_destination_audit(organization_id, created_at, id);

CREATE TABLE demo_sms_outbox (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  destination_hash TEXT NOT NULL CHECK(length(destination_hash) = 64),
  request_fingerprint TEXT NOT NULL CHECK(length(request_fingerprint) = 64),
  encrypted_payload TEXT CHECK(encrypted_payload IS NULL OR length(encrypted_payload) BETWEEN 1 AND 4096),
  idempotency_key TEXT NOT NULL UNIQUE CHECK(length(idempotency_key) BETWEEN 1 AND 128),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'claimed', 'sent', 'failed', 'ambiguous', 'expired')),
  reserved_minor INTEGER NOT NULL CHECK(reserved_minor = 500),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  last_enqueued_at INTEGER,
  claimed_at INTEGER,
  completed_at INTEGER,
  result_code TEXT CHECK(result_code IS NULL OR result_code IN ('sent', 'failed', 'ambiguous', 'expired')),
  CHECK(expires_at > created_at),
  CHECK((status = 'pending' AND claimed_at IS NULL AND completed_at IS NULL AND result_code IS NULL)
     OR (status = 'claimed' AND claimed_at IS NOT NULL AND completed_at IS NULL AND result_code IS NULL)
     OR (status IN ('sent', 'failed', 'ambiguous', 'expired') AND completed_at IS NOT NULL AND result_code = status)),
  FOREIGN KEY(organization_id, device_id) REFERENCES device(organization_id, id) ON DELETE RESTRICT
);

CREATE TABLE demo_sms_delivery_audit (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  job_id TEXT NOT NULL REFERENCES demo_sms_outbox(id) ON DELETE RESTRICT,
  outcome TEXT NOT NULL CHECK(outcome IN ('sent', 'failed')),
  created_at INTEGER NOT NULL
);

CREATE INDEX demo_sms_delivery_audit_created_idx
  ON demo_sms_delivery_audit(organization_id, created_at, id);

CREATE UNIQUE INDEX demo_sms_delivery_audit_job_idx
  ON demo_sms_delivery_audit(job_id);

CREATE INDEX demo_sms_outbox_device_pending_idx
  ON demo_sms_outbox(organization_id, device_id, status, expires_at, created_at);

CREATE UNIQUE INDEX demo_sms_outbox_one_active_per_device_idx
  ON demo_sms_outbox(organization_id, device_id) WHERE status IN ('pending', 'claimed', 'ambiguous');

CREATE TRIGGER demo_sms_outbox_reserve_budget
BEFORE INSERT ON demo_sms_outbox
WHEN NOT EXISTS (
  SELECT 1 FROM call_global_budget
  WHERE id = 'global' AND spent_minor + reserved_minor + NEW.reserved_minor <= cap_minor
)
BEGIN
  SELECT RAISE(ABORT, 'DEMO_SMS_BUDGET_EXHAUSTED');
END;

CREATE TRIGGER demo_sms_outbox_reserve_budget_after_insert
AFTER INSERT ON demo_sms_outbox
BEGIN
  UPDATE call_global_budget
  SET reserved_minor = reserved_minor + NEW.reserved_minor, updated_at = NEW.created_at
  WHERE id = 'global';
END;

CREATE TRIGGER demo_sms_outbox_claim_once
BEFORE UPDATE OF status ON demo_sms_outbox
WHEN OLD.status <> NEW.status AND NOT (
  (OLD.status = 'pending' AND NEW.status IN ('claimed', 'expired'))
  OR (OLD.status = 'claimed' AND NEW.status IN ('sent', 'failed', 'ambiguous'))
  OR (OLD.status = 'ambiguous' AND NEW.status IN ('sent', 'failed'))
)
BEGIN
  SELECT RAISE(ABORT, 'DEMO_SMS_TRANSITION_INVALID');
END;

CREATE TRIGGER demo_sms_outbox_settlement
AFTER UPDATE OF status ON demo_sms_outbox
WHEN OLD.status IN ('claimed', 'ambiguous') AND NEW.status IN ('sent', 'failed')
BEGIN
  UPDATE call_global_budget
  SET reserved_minor = reserved_minor - OLD.reserved_minor,
      spent_minor = spent_minor + CASE WHEN NEW.status = 'sent' THEN OLD.reserved_minor ELSE 0 END,
      updated_at = NEW.completed_at
  WHERE id = 'global';
END;

CREATE TRIGGER demo_sms_outbox_release_unclaimed
AFTER UPDATE OF status ON demo_sms_outbox
WHEN OLD.status = 'pending' AND NEW.status = 'expired'
BEGIN
  UPDATE demo_sms_outbox SET encrypted_payload = NULL WHERE id = NEW.id;
  UPDATE call_global_budget
  SET reserved_minor = reserved_minor - OLD.reserved_minor
      , updated_at = NEW.completed_at
  WHERE id = 'global';
END;

CREATE TRIGGER demo_sms_outbox_clear_terminal_payload
AFTER UPDATE OF status ON demo_sms_outbox
WHEN NEW.status IN ('sent', 'failed', 'ambiguous', 'expired')
BEGIN
  UPDATE demo_sms_outbox SET encrypted_payload = NULL WHERE id = NEW.id;
END;
