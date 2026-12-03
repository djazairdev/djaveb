ALTER TABLE demo_verification ADD COLUMN verified_at INTEGER;
ALTER TABLE demo_verification ADD COLUMN call_handoff_status TEXT;
ALTER TABLE demo_verification ADD COLUMN call_handoff_reason_code TEXT;

CREATE TRIGGER demo_verification_confirmation_insert
BEFORE INSERT ON demo_verification
WHEN NOT (
  (NEW.status = 'verified' AND NEW.verified_at IS NOT NULL
    AND NEW.call_handoff_status = 'call_unavailable'
    AND NEW.call_handoff_reason_code = 'CALL_DISPATCH_DISABLED')
  OR (NEW.status <> 'verified' AND NEW.verified_at IS NULL
    AND NEW.call_handoff_status IS NULL AND NEW.call_handoff_reason_code IS NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'DEMO_VERIFICATION_CONFIRMATION_INVALID');
END;

CREATE TRIGGER demo_verification_confirmation_update
BEFORE UPDATE ON demo_verification
WHEN NOT (
  (NEW.status = 'verified' AND NEW.verified_at IS NOT NULL
    AND NEW.call_handoff_status = 'call_unavailable'
    AND NEW.call_handoff_reason_code = 'CALL_DISPATCH_DISABLED')
  OR (NEW.status <> 'verified' AND NEW.verified_at IS NULL
    AND NEW.call_handoff_status IS NULL AND NEW.call_handoff_reason_code IS NULL)
)
BEGIN
  SELECT RAISE(ABORT, 'DEMO_VERIFICATION_CONFIRMATION_INVALID');
END;

ALTER TABLE demo_verification_operation RENAME TO demo_verification_operation_legacy;

CREATE TABLE demo_verification_operation (
  idempotency_hash TEXT PRIMARY KEY NOT NULL CHECK(length(idempotency_hash) = 64),
  verification_id TEXT NOT NULL REFERENCES demo_verification(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK(action IN ('create', 'resend', 'confirm', 'invalidate')),
  request_fingerprint TEXT NOT NULL CHECK(length(request_fingerprint) = 64),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at)
);

INSERT INTO demo_verification_operation
  (idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at)
SELECT idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at
FROM demo_verification_operation_legacy;

DROP TABLE demo_verification_operation_legacy;

CREATE INDEX demo_verification_operation_expiry_idx
  ON demo_verification_operation(expires_at);
