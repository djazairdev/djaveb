PRAGMA foreign_keys = ON;

CREATE TABLE call_global_budget (
  id TEXT PRIMARY KEY NOT NULL CHECK(id = 'global'),
  currency TEXT NOT NULL CHECK(currency = 'DZD'),
  cap_minor INTEGER NOT NULL CHECK(cap_minor = 100000),
  reserved_minor INTEGER NOT NULL DEFAULT 0 CHECK(reserved_minor >= 0),
  spent_minor INTEGER NOT NULL DEFAULT 0 CHECK(spent_minor >= 0),
  updated_at INTEGER NOT NULL
);

INSERT INTO call_global_budget (id, currency, cap_minor, reserved_minor, spent_minor, updated_at)
VALUES ('global', 'DZD', 100000, 0, 0, unixepoch() * 1000);

CREATE TABLE organization_call_quota (
  organization_id TEXT PRIMARY KEY NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  attempt_limit INTEGER NOT NULL DEFAULT 1 CHECK(attempt_limit = 1),
  attempts_used INTEGER NOT NULL DEFAULT 0 CHECK(attempts_used >= 0),
  reset_count INTEGER NOT NULL DEFAULT 0 CHECK(reset_count >= 0),
  max_duration_seconds INTEGER NOT NULL DEFAULT 120 CHECK(max_duration_seconds = 120),
  window_start TEXT NOT NULL DEFAULT '07:00' CHECK(window_start = '07:00'),
  window_end TEXT NOT NULL DEFAULT '18:00' CHECK(window_end = '18:00'),
  timezone TEXT NOT NULL DEFAULT 'Africa/Algiers' CHECK(timezone = 'Africa/Algiers'),
  updated_at INTEGER NOT NULL
);

INSERT INTO organization_call_quota (organization_id, updated_at)
SELECT organization_id, updated_at FROM trial_enrollment;

CREATE TABLE call_attempt_reservation (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE RESTRICT,
  device_id TEXT NOT NULL CHECK(length(device_id) BETWEEN 1 AND 128),
  run_id TEXT NOT NULL CHECK(length(run_id) BETWEEN 1 AND 128),
  idempotency_key TEXT NOT NULL UNIQUE CHECK(length(idempotency_key) BETWEEN 1 AND 128),
  destination_hash TEXT NOT NULL CHECK(length(destination_hash) = 64),
  status TEXT NOT NULL CHECK(status IN ('reserved', 'dispatched', 'connected', 'unknown', 'settled', 'overrun', 'released')),
  reserved_minor INTEGER NOT NULL CHECK(reserved_minor > 0),
  actual_minor INTEGER CHECK(actual_minor IS NULL OR actual_minor >= 0),
  currency TEXT NOT NULL DEFAULT 'DZD' CHECK(currency = 'DZD'),
  reset_epoch INTEGER NOT NULL DEFAULT 0 CHECK(reset_epoch >= 0),
  created_at INTEGER NOT NULL,
  dispatched_at INTEGER,
  settled_at INTEGER,
  updated_at INTEGER NOT NULL,
  FOREIGN KEY(organization_id, device_id) REFERENCES device(organization_id, id) ON DELETE RESTRICT,
  FOREIGN KEY(organization_id, run_id) REFERENCES workflow_run(organization_id, id) ON DELETE RESTRICT,
  CHECK((status IN ('settled', 'overrun') AND actual_minor IS NOT NULL AND settled_at IS NOT NULL)
    OR (status NOT IN ('settled', 'overrun') AND actual_minor IS NULL AND settled_at IS NULL))
);

CREATE UNIQUE INDEX call_attempt_single_active_global_idx
  ON call_attempt_reservation((1))
  WHERE status IN ('reserved', 'dispatched', 'connected', 'unknown');

CREATE INDEX call_attempt_organization_created_idx
  ON call_attempt_reservation(organization_id, created_at, id);

CREATE TABLE call_destination_allowlist (
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  id TEXT NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  destination_hash TEXT NOT NULL CHECK(length(destination_hash) = 64),
  destination_last_digits TEXT NOT NULL CHECK(length(destination_last_digits) BETWEEN 2 AND 4),
  status TEXT NOT NULL DEFAULT 'pending_review' CHECK(status IN ('pending_review', 'eligible', 'revoked')),
  created_by TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(organization_id, id),
  UNIQUE(organization_id, destination_hash)
);

CREATE INDEX call_destination_allowlist_created_idx
  ON call_destination_allowlist(organization_id, created_at, id);

CREATE TABLE call_quota_audit (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES user(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK(action IN (
    'destination.added', 'destination.removed', 'quota.reset',
    'attempt.reserved', 'attempt.dispatched', 'attempt.connected',
    'attempt.unknown', 'attempt.reconciled', 'attempt.overrun', 'attempt.released'
  )),
  target_id TEXT NOT NULL CHECK(length(target_id) BETWEEN 1 AND 128),
  metadata_json TEXT NOT NULL DEFAULT '{}' CHECK(json_valid(metadata_json) AND length(metadata_json) <= 2048),
  created_at INTEGER NOT NULL
);

CREATE INDEX call_quota_audit_organization_created_idx
  ON call_quota_audit(organization_id, created_at, id);

CREATE TRIGGER call_attempt_reservation_guard
BEFORE INSERT ON call_attempt_reservation
WHEN NOT EXISTS (
  SELECT 1 FROM call_attempt_reservation WHERE idempotency_key = NEW.idempotency_key
)
BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM organization_call_quota
    WHERE organization_id = NEW.organization_id AND attempts_used < attempt_limit
  ) THEN RAISE(ABORT, 'CALL_ATTEMPT_LIMIT_REACHED') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM organization_call_quota
    WHERE organization_id = NEW.organization_id AND reset_count = NEW.reset_epoch
  ) THEN RAISE(ABORT, 'CALL_RESET_EPOCH_CHANGED') END;
  SELECT CASE WHEN EXISTS (
    SELECT 1 FROM call_attempt_reservation
    WHERE status IN ('reserved', 'dispatched', 'connected', 'unknown')
  ) THEN RAISE(ABORT, 'GLOBAL_ACTIVE_CALL_EXISTS') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM call_global_budget
    WHERE id = 'global' AND spent_minor + reserved_minor + NEW.reserved_minor <= cap_minor
  ) THEN RAISE(ABORT, 'GLOBAL_CALL_BUDGET_EXCEEDED') END;
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM call_destination_allowlist
    WHERE organization_id = NEW.organization_id
      AND destination_hash = NEW.destination_hash
      AND status = 'eligible'
  ) THEN RAISE(ABORT, 'DESTINATION_NOT_ALLOWLISTED') END;
END;

CREATE TRIGGER call_attempt_reservation_accounting
AFTER INSERT ON call_attempt_reservation
BEGIN
  UPDATE organization_call_quota
    SET attempts_used = attempts_used + 1, updated_at = NEW.created_at
    WHERE organization_id = NEW.organization_id;
  UPDATE call_global_budget
    SET reserved_minor = reserved_minor + NEW.reserved_minor, updated_at = NEW.created_at
    WHERE id = 'global';
END;

CREATE TRIGGER call_attempt_terminal_accounting
AFTER UPDATE OF status ON call_attempt_reservation
WHEN OLD.status IN ('reserved', 'dispatched', 'connected', 'unknown')
  AND NEW.status IN ('settled', 'overrun', 'released')
BEGIN
  UPDATE call_global_budget
    SET reserved_minor = reserved_minor - OLD.reserved_minor,
        spent_minor = spent_minor + CASE WHEN NEW.status IN ('settled', 'overrun') THEN NEW.actual_minor ELSE 0 END,
        updated_at = NEW.updated_at
    WHERE id = 'global';
  UPDATE organization_call_quota
    SET attempts_used = CASE WHEN NEW.status = 'released' THEN attempts_used - 1 ELSE attempts_used END,
        updated_at = NEW.updated_at
    WHERE organization_id = NEW.organization_id;
END;

CREATE TRIGGER call_attempt_settlement_guard
BEFORE UPDATE OF status ON call_attempt_reservation
WHEN NEW.status IN ('settled', 'overrun') AND (
  OLD.status NOT IN ('dispatched', 'connected', 'unknown')
  OR NEW.actual_minor IS NULL
  OR (NEW.status = 'settled' AND NEW.actual_minor > OLD.reserved_minor)
  OR (NEW.status = 'overrun' AND NEW.actual_minor <= OLD.reserved_minor)
)
BEGIN
  SELECT RAISE(ABORT, 'CALL_ATTEMPT_SETTLEMENT_INVALID');
END;

CREATE TRIGGER call_attempt_release_guard
BEFORE UPDATE OF status ON call_attempt_reservation
WHEN NEW.status = 'released' AND NOT (
  (OLD.status = 'reserved' AND OLD.dispatched_at IS NULL)
  OR (OLD.status = 'unknown' AND OLD.dispatched_at IS NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'CALL_ATTEMPT_RELEASE_INVALID');
END;

CREATE TRIGGER call_attempt_transition_guard
BEFORE UPDATE OF status ON call_attempt_reservation
WHEN NEW.status <> OLD.status AND NOT (
  (OLD.status = 'reserved' AND NEW.status IN ('dispatched', 'unknown', 'released'))
  OR (OLD.status = 'dispatched' AND NEW.status IN ('connected', 'unknown', 'settled', 'overrun'))
  OR (OLD.status = 'connected' AND NEW.status IN ('unknown', 'settled', 'overrun'))
  OR (OLD.status = 'unknown' AND NEW.status IN ('settled', 'overrun', 'released'))
)
BEGIN
  SELECT RAISE(ABORT, 'CALL_ATTEMPT_TRANSITION_INVALID');
END;

CREATE TRIGGER call_quota_reset_guard
BEFORE UPDATE OF attempts_used, reset_count ON organization_call_quota
WHEN NEW.attempts_used = 0 AND NEW.reset_count = OLD.reset_count + 1 AND (
  EXISTS (
    SELECT 1 FROM call_attempt_reservation
    WHERE organization_id = OLD.organization_id
      AND status NOT IN ('settled', 'overrun', 'released')
  )
)
BEGIN
  SELECT RAISE(ABORT, 'CALL_QUOTA_RESET_UNRECONCILED');
END;
