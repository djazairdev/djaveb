CREATE TABLE demo_verification (
  id TEXT PRIMARY KEY NOT NULL CHECK(length(id) BETWEEN 1 AND 128),
  organization_id TEXT NOT NULL REFERENCES organization(id) ON DELETE CASCADE,
  device_id TEXT NOT NULL,
  destination_hash TEXT NOT NULL CHECK(length(destination_hash) = 64),
  destination_ciphertext TEXT CHECK(destination_ciphertext IS NULL OR length(destination_ciphertext) BETWEEN 1 AND 1024),
  request_fingerprint TEXT NOT NULL CHECK(length(request_fingerprint) = 64),
  grant_hash TEXT NOT NULL UNIQUE CHECK(length(grant_hash) = 64),
  call_type TEXT NOT NULL CHECK(call_type = 'order-confirmation'),
  call_language TEXT NOT NULL CHECK(call_language IN ('darija', 'arabic', 'french')),
  consent INTEGER NOT NULL CHECK(consent = 1),
  consent_version TEXT NOT NULL CHECK(consent_version = 'demo-call-consent-v1'),
  consent_at INTEGER NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('pending_delivery', 'awaiting_code', 'verified', 'expired', 'exhausted', 'invalidated')),
  challenge_version INTEGER NOT NULL CHECK(challenge_version >= 1),
  latest_sms_job_id TEXT NOT NULL REFERENCES demo_sms_outbox(id) ON DELETE RESTRICT,
  code_verifier_hash TEXT NOT NULL CHECK(length(code_verifier_hash) = 64),
  code_expires_at INTEGER NOT NULL,
  resend_available_at INTEGER NOT NULL,
  attempts_remaining INTEGER NOT NULL CHECK(attempts_remaining BETWEEN 0 AND 5),
  grant_expires_at INTEGER NOT NULL,
  invalidated_at INTEGER,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  CHECK(grant_expires_at > created_at),
  CHECK(code_expires_at > created_at),
  CHECK((status = 'invalidated' AND invalidated_at IS NOT NULL) OR (status <> 'invalidated' AND invalidated_at IS NULL)),
  FOREIGN KEY(organization_id, device_id) REFERENCES device(organization_id, id) ON DELETE RESTRICT
);

CREATE UNIQUE INDEX demo_verification_one_active_destination_idx
  ON demo_verification(destination_hash)
  WHERE status IN ('pending_delivery', 'awaiting_code');

CREATE INDEX demo_verification_sms_job_idx
  ON demo_verification(latest_sms_job_id, challenge_version);

CREATE TABLE demo_verification_operation (
  idempotency_hash TEXT PRIMARY KEY NOT NULL CHECK(length(idempotency_hash) = 64),
  verification_id TEXT NOT NULL REFERENCES demo_verification(id) ON DELETE CASCADE,
  action TEXT NOT NULL CHECK(action IN ('create', 'resend', 'invalidate')),
  request_fingerprint TEXT NOT NULL CHECK(length(request_fingerprint) = 64),
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK(expires_at > created_at)
);

CREATE INDEX demo_verification_operation_expiry_idx
  ON demo_verification_operation(expires_at);

CREATE TABLE demo_verification_phone_limit (
  destination_hash TEXT PRIMARY KEY NOT NULL CHECK(length(destination_hash) = 64),
  short_window_started_at INTEGER NOT NULL,
  short_window_count INTEGER NOT NULL CHECK(short_window_count BETWEEN 1 AND 3),
  day_window_started_at INTEGER NOT NULL,
  day_window_count INTEGER NOT NULL CHECK(day_window_count BETWEEN 1 AND 10),
  updated_at INTEGER NOT NULL
);
