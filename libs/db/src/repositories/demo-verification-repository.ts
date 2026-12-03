export interface DemoVerificationRow {
  id: string;
  organization_id: string;
  device_id: string;
  destination_hash: string;
  destination_ciphertext: string | null;
  request_fingerprint: string;
  grant_hash: string;
  call_type: string;
  call_language: string;
  consent: number;
  consent_version: string;
  consent_at: number;
  status: string;
  challenge_version: number;
  latest_sms_job_id: string;
  code_verifier_hash: string;
  code_expires_at: number;
  resend_available_at: number;
  attempts_remaining: number;
  grant_expires_at: number;
  invalidated_at: number | null;
  verified_at: number | null;
  call_handoff_status: string | null;
  call_handoff_reason_code: string | null;
  created_at: number;
  updated_at: number;
  sms_status: string;
  sms_completed_at: number | null;
}

export interface DemoVerificationWriteInput {
  id: string;
  organizationId: string;
  deviceId: string;
  destinationHash: string;
  destinationCiphertext: string;
  requestFingerprint: string;
  grantHash: string;
  callType: string;
  callLanguage: string;
  consentVersion: string;
  codeVerifierHash: string;
  smsJobId: string;
  smsRequestFingerprint: string;
  smsPayload: string;
  smsIdempotencyHash: string;
  operationIdempotencyHash: string;
  operationFingerprint: string;
  now: number;
  codeExpiresAt: number;
  resendAvailableAt: number;
  grantExpiresAt: number;
}

export type DemoVerificationWriteResult = 'created' | 'rate_limited' | 'destination_active' | 'failed';

const readVerification = (database: D1Database, query: string, ...values: string[]) =>
  database.prepare(query).bind(...values).first<DemoVerificationRow>();

export const createDemoVerificationRepository = (database: D1Database) => ({
  findApprovedDevice: (organizationId: string, deviceId: string, destinationHash: string) =>
    database.prepare(`SELECT d.id FROM device d
      INNER JOIN demo_sms_destination_allowlist a ON a.organization_id = d.organization_id
      WHERE d.organization_id = ? AND d.id = ? AND d.state = 'paired' AND d.revoked_at IS NULL
        AND a.destination_hash = ? AND a.status = 'approved'`)
      .bind(organizationId, deviceId, destinationHash).first<{ id: string }>(),

  getById: (id: string, grantHash: string) => readVerification(database, `SELECT v.*, s.status AS sms_status,
      s.completed_at AS sms_completed_at FROM demo_verification v
      INNER JOIN demo_sms_outbox s ON s.id = v.latest_sms_job_id
      WHERE v.id = ? AND v.grant_hash = ?`, id, grantHash),

  getOperation: (idempotencyHash: string, now = Date.now()) => database.prepare(`SELECT o.action, o.request_fingerprint,
      v.id, v.grant_hash FROM demo_verification_operation o
      INNER JOIN demo_verification v ON v.id = o.verification_id
      WHERE o.idempotency_hash = ? AND o.expires_at > ?`).bind(idempotencyHash, now).first<{
        action: string;
        request_fingerprint: string;
        id: string;
        grant_hash: string;
      }>(),

  hasActiveDestination: (destinationHash: string) => database.prepare(`SELECT 1 AS present
      FROM demo_verification WHERE destination_hash = ? AND status IN ('pending_delivery', 'awaiting_code') LIMIT 1`)
    .bind(destinationHash).first().then((row) => row !== null),

  cleanupExpired: async (now: number) => {
    await database.batch([
      database.prepare(`UPDATE demo_verification SET status = 'expired', updated_at = ?
        WHERE status IN ('pending_delivery', 'awaiting_code') AND code_expires_at <= ?
          AND EXISTS (SELECT 1 FROM demo_sms_outbox WHERE id = demo_verification.latest_sms_job_id
            AND status IN ('sent', 'failed', 'expired'))`).bind(now, now),
      database.prepare(`UPDATE demo_verification SET destination_ciphertext = NULL
        WHERE destination_ciphertext IS NOT NULL AND grant_expires_at <= ?`).bind(now),
      database.prepare('DELETE FROM demo_verification_operation WHERE expires_at <= ?').bind(now),
    ]);
  },

  create: async (input: DemoVerificationWriteInput): Promise<DemoVerificationWriteResult> => {
    const shortWindowMs = 15 * 60_000;
    const dayWindowMs = 24 * 60 * 60_000;
    const operationExpiresAt = input.now + dayWindowMs;
    await database.batch([
      database.prepare('DELETE FROM demo_verification_operation WHERE expires_at <= ?').bind(input.now),
      database.prepare(`UPDATE demo_verification SET status = 'expired', updated_at = ?
        WHERE destination_hash = ? AND status IN ('pending_delivery', 'awaiting_code')
          AND grant_expires_at <= ? AND EXISTS (SELECT 1 FROM demo_sms_outbox
            WHERE id = demo_verification.latest_sms_job_id AND status IN ('sent', 'failed', 'expired'))`)
        .bind(input.now, input.destinationHash, input.now),
      database.prepare(`INSERT INTO demo_verification_phone_limit
        (destination_hash, short_window_started_at, short_window_count,
          day_window_started_at, day_window_count, updated_at)
        SELECT ?, ?, 1, ?, 1, ? WHERE NOT EXISTS (SELECT 1 FROM demo_verification
          WHERE destination_hash = ? AND status IN ('pending_delivery', 'awaiting_code'))
        ON CONFLICT(destination_hash) DO UPDATE SET
          short_window_started_at = CASE WHEN demo_verification_phone_limit.short_window_started_at + ? <= ? THEN ?
            ELSE demo_verification_phone_limit.short_window_started_at END,
          short_window_count = CASE WHEN demo_verification_phone_limit.short_window_started_at + ? <= ? THEN 1
            ELSE demo_verification_phone_limit.short_window_count + 1 END,
          day_window_started_at = CASE WHEN demo_verification_phone_limit.day_window_started_at + ? <= ? THEN ?
            ELSE demo_verification_phone_limit.day_window_started_at END,
          day_window_count = CASE WHEN demo_verification_phone_limit.day_window_started_at + ? <= ? THEN 1
            ELSE demo_verification_phone_limit.day_window_count + 1 END,
          updated_at = excluded.updated_at
        WHERE (demo_verification_phone_limit.short_window_started_at + ? <= ?
          OR demo_verification_phone_limit.short_window_count < 3)
          AND (demo_verification_phone_limit.day_window_started_at + ? <= ?
            OR demo_verification_phone_limit.day_window_count < 10)`)
        .bind(input.destinationHash, input.now, input.now, input.now, input.destinationHash,
          shortWindowMs, input.now, input.now, shortWindowMs, input.now, dayWindowMs, input.now, input.now,
          dayWindowMs, input.now, shortWindowMs, input.now, dayWindowMs, input.now),
      database.prepare(`INSERT INTO demo_sms_outbox
        (id, organization_id, device_id, destination_hash, request_fingerprint, encrypted_payload,
          idempotency_key, reserved_minor, created_at, expires_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, 500, ?, ? WHERE changes() = 1
          AND NOT EXISTS (SELECT 1 FROM demo_verification
            WHERE destination_hash = ? AND status IN ('pending_delivery', 'awaiting_code'))`)
        .bind(input.smsJobId, input.organizationId, input.deviceId, input.destinationHash,
          input.smsRequestFingerprint, input.smsPayload, input.smsIdempotencyHash, input.now,
          input.codeExpiresAt, input.destinationHash),
      database.prepare(`INSERT INTO demo_verification
        (id, organization_id, device_id, destination_hash, destination_ciphertext, request_fingerprint, grant_hash,
          call_type, call_language, consent, consent_version, consent_at, status, challenge_version, latest_sms_job_id,
          code_verifier_hash, code_expires_at, resend_available_at, attempts_remaining,
          grant_expires_at, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'pending_delivery', 1, ?, ?, ?, ?, 5, ?, ?, ?
        WHERE changes() = 1 AND NOT EXISTS (SELECT 1 FROM demo_verification
          WHERE destination_hash = ? AND status IN ('pending_delivery', 'awaiting_code'))`)
        .bind(input.id, input.organizationId, input.deviceId, input.destinationHash, input.destinationCiphertext,
          input.requestFingerprint, input.grantHash, input.callType, input.callLanguage, input.consentVersion,
          input.now, input.smsJobId, input.codeVerifierHash, input.codeExpiresAt, input.resendAvailableAt,
          input.grantExpiresAt, input.now, input.now, input.destinationHash),
      database.prepare(`INSERT INTO demo_verification_operation
        (idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at)
        SELECT ?, ?, 'create', ?, ?, ? WHERE changes() = 1`)
        .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint, input.now, operationExpiresAt),
    ]);
    const admitted = await database.prepare(`SELECT 1 AS present FROM demo_verification_operation
      WHERE idempotency_hash = ? AND verification_id = ? AND action = 'create' AND request_fingerprint = ?`)
      .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint).first();
    if (admitted !== null) return 'created';
    const active = await database.prepare(`SELECT 1 AS present FROM demo_verification
      WHERE destination_hash = ? AND status IN ('pending_delivery', 'awaiting_code') LIMIT 1`)
      .bind(input.destinationHash).first();
    return active === null ? 'rate_limited' : 'destination_active';
  },

  resend: async (input: DemoVerificationWriteInput & { expectedChallengeVersion: number }): Promise<boolean> => {
    const operationExpiresAt = input.now + 24 * 60 * 60_000;
    const shortWindowMs = 15 * 60_000;
    const dayWindowMs = 24 * 60 * 60_000;
    await database.batch([
      database.prepare(`INSERT INTO demo_verification_phone_limit
        (destination_hash, short_window_started_at, short_window_count,
          day_window_started_at, day_window_count, updated_at)
        SELECT ?, ?, 1, ?, 1, ? WHERE EXISTS (SELECT 1 FROM demo_verification v
          INNER JOIN demo_sms_outbox s ON s.id = v.latest_sms_job_id
          WHERE v.id = ? AND v.grant_hash = ? AND v.challenge_version = ?
            AND v.status IN ('pending_delivery', 'awaiting_code', 'expired', 'exhausted')
            AND v.resend_available_at <= ? AND s.status IN ('sent', 'failed', 'expired'))
        ON CONFLICT(destination_hash) DO UPDATE SET
          short_window_started_at = CASE WHEN demo_verification_phone_limit.short_window_started_at + ? <= ? THEN ?
            ELSE demo_verification_phone_limit.short_window_started_at END,
          short_window_count = CASE WHEN demo_verification_phone_limit.short_window_started_at + ? <= ? THEN 1
            ELSE demo_verification_phone_limit.short_window_count + 1 END,
          day_window_started_at = CASE WHEN demo_verification_phone_limit.day_window_started_at + ? <= ? THEN ?
            ELSE demo_verification_phone_limit.day_window_started_at END,
          day_window_count = CASE WHEN demo_verification_phone_limit.day_window_started_at + ? <= ? THEN 1
            ELSE demo_verification_phone_limit.day_window_count + 1 END,
          updated_at = excluded.updated_at
        WHERE (demo_verification_phone_limit.short_window_started_at + ? <= ?
          OR demo_verification_phone_limit.short_window_count < 3)
          AND (demo_verification_phone_limit.day_window_started_at + ? <= ?
            OR demo_verification_phone_limit.day_window_count < 10)`)
        .bind(input.destinationHash, input.now, input.now, input.now, input.id, input.grantHash,
          input.expectedChallengeVersion, input.now, shortWindowMs, input.now, input.now, shortWindowMs,
          input.now, dayWindowMs, input.now, input.now, dayWindowMs, input.now, shortWindowMs,
          input.now, dayWindowMs, input.now),
      database.prepare(`UPDATE demo_verification SET status = 'pending_delivery', challenge_version = challenge_version + 1,
          code_verifier_hash = ?, code_expires_at = ?, resend_available_at = ?, attempts_remaining = 5,
          updated_at = ?
        WHERE id = ? AND grant_hash = ? AND challenge_version = ?
          AND status IN ('pending_delivery', 'awaiting_code', 'expired', 'exhausted')
          AND resend_available_at <= ? AND changes() = 1`)
        .bind(input.codeVerifierHash, input.codeExpiresAt, input.resendAvailableAt, input.now,
          input.id, input.grantHash, input.expectedChallengeVersion, input.now),
      database.prepare(`INSERT INTO demo_sms_outbox
        (id, organization_id, device_id, destination_hash, request_fingerprint, encrypted_payload,
          idempotency_key, reserved_minor, created_at, expires_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, 500, ?, ? WHERE changes() = 1`)
        .bind(input.smsJobId, input.organizationId, input.deviceId, input.destinationHash,
          input.smsRequestFingerprint, input.smsPayload, input.smsIdempotencyHash, input.now, input.codeExpiresAt),
      database.prepare(`UPDATE demo_verification SET latest_sms_job_id = ?, destination_ciphertext = ?
        WHERE id = ? AND grant_hash = ? AND changes() = 1`)
        .bind(input.smsJobId, input.destinationCiphertext, input.id, input.grantHash),
      database.prepare(`INSERT INTO demo_verification_operation
        (idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at)
        SELECT ?, ?, 'resend', ?, ?, ? WHERE changes() = 1`)
        .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint,
          input.now, operationExpiresAt),
    ]);
    const admitted = await database.prepare(`SELECT 1 AS present FROM demo_verification_operation
      WHERE idempotency_hash = ? AND verification_id = ? AND action = 'resend' AND request_fingerprint = ?`)
      .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint).first();
    return admitted !== null;
  },

  invalidate: async (input: {
    id: string;
    grantHash: string;
    operationIdempotencyHash: string;
    operationFingerprint: string;
    now: number;
  }): Promise<boolean> => {
    await database.batch([
      database.prepare(`UPDATE demo_verification SET status = 'invalidated', invalidated_at = ?,
          destination_ciphertext = NULL, updated_at = ?
        WHERE id = ? AND grant_hash = ? AND status IN ('pending_delivery', 'awaiting_code', 'expired', 'exhausted')`)
        .bind(input.now, input.now, input.id, input.grantHash),
      database.prepare(`UPDATE demo_sms_outbox SET status = 'expired', result_code = 'expired', completed_at = ?, encrypted_payload = NULL
        WHERE id = (SELECT latest_sms_job_id FROM demo_verification WHERE id = ?)
          AND status = 'pending' AND changes() = 1`)
        .bind(input.now, input.id),
      database.prepare(`INSERT INTO demo_verification_operation
        (idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at)
        SELECT ?, ?, 'invalidate', ?, ?, ? WHERE EXISTS (SELECT 1 FROM demo_verification
          WHERE id = ? AND status = 'invalidated' AND invalidated_at = ?)`)
        .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint,
          input.now, input.now + 24 * 60 * 60_000, input.id, input.now),
    ]);
    const invalidated = await database.prepare(`SELECT 1 AS present FROM demo_verification_operation
      WHERE idempotency_hash = ? AND verification_id = ? AND action = 'invalidate' AND request_fingerprint = ?`)
      .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint).first();
    return invalidated !== null;
  },
});
