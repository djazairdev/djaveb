interface DemoVerificationConfirmationInput {
  id: string;
  grantHash: string;
  challengeVersion: number;
  operationIdempotencyHash: string;
  operationFingerprint: string;
  now: number;
  grantExpiresAt: number;
}

const operationInsert = (database: D1Database, input: DemoVerificationConfirmationInput) => database.prepare(`
  INSERT INTO demo_verification_operation
    (idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at)
  SELECT ?, ?, 'confirm', ?, ?, ? WHERE changes() = 1
`).bind(input.operationIdempotencyHash, input.id, input.operationFingerprint,
  input.now, input.grantExpiresAt);

export const createDemoVerificationConfirmationRepository = (database: D1Database) => ({
  consumeIncorrectCode: async (input: DemoVerificationConfirmationInput): Promise<boolean> => {
    const results = await database.batch([
      database.prepare(`UPDATE demo_verification SET attempts_remaining = attempts_remaining - 1,
          status = CASE WHEN attempts_remaining = 1 THEN 'exhausted' ELSE status END,
          updated_at = ?
        WHERE id = ? AND grant_hash = ? AND challenge_version = ? AND status IN ('pending_delivery', 'awaiting_code')
          AND grant_expires_at > ? AND code_expires_at > ? AND attempts_remaining > 0
          AND EXISTS (SELECT 1 FROM demo_sms_outbox WHERE id = demo_verification.latest_sms_job_id AND status = 'sent')`)
        .bind(input.now, input.id, input.grantHash, input.challengeVersion, input.now, input.now),
      operationInsert(database, input),
    ]);
    return results[0]?.meta.changes === 1 && results[1]?.meta.changes === 1;
  },

  consumeCorrectCode: async (input: DemoVerificationConfirmationInput): Promise<boolean> => {
    const results = await database.batch([
      database.prepare(`UPDATE demo_verification SET status = 'verified', verified_at = ?,
          call_handoff_status = 'call_unavailable', call_handoff_reason_code = 'CALL_DISPATCH_DISABLED',
          destination_ciphertext = NULL, updated_at = ?
        WHERE id = ? AND grant_hash = ? AND challenge_version = ? AND status IN ('pending_delivery', 'awaiting_code')
          AND grant_expires_at > ? AND code_expires_at > ? AND attempts_remaining > 0
          AND EXISTS (SELECT 1 FROM demo_sms_outbox WHERE id = demo_verification.latest_sms_job_id AND status = 'sent')`)
        .bind(input.now, input.now, input.id, input.grantHash, input.challengeVersion,
          input.now, input.now),
      operationInsert(database, input),
    ]);
    return results[0]?.meta.changes === 1 && results[1]?.meta.changes === 1;
  },

  recordVerifiedReplay: async (input: DemoVerificationConfirmationInput): Promise<void> => {
    await database.prepare(`INSERT INTO demo_verification_operation
      (idempotency_hash, verification_id, action, request_fingerprint, created_at, expires_at)
      SELECT ?, ?, 'confirm', ?, ?, ? WHERE EXISTS (
        SELECT 1 FROM demo_verification WHERE id = ? AND grant_hash = ? AND challenge_version = ?
          AND status = 'verified' AND grant_expires_at > ?
      ) ON CONFLICT(idempotency_hash) DO NOTHING`)
      .bind(input.operationIdempotencyHash, input.id, input.operationFingerprint, input.now,
        input.grantExpiresAt, input.id, input.grantHash, input.challengeVersion, input.now).run();
  },
});
