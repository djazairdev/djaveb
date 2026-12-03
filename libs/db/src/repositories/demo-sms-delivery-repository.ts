import { createId } from '@djaveb/core';

export type DemoSmsStatus = 'pending' | 'claimed' | 'sent' | 'failed' | 'ambiguous' | 'expired';

export interface DemoSmsOutboxRow {
  id: string;
  organization_id: string;
  device_id: string;
  destination_hash: string;
  request_fingerprint: string;
  encrypted_payload: string | null;
  idempotency_key: string;
  status: DemoSmsStatus;
  reserved_minor: number;
  created_at: number;
  expires_at: number;
  last_enqueued_at: number | null;
  claimed_at: number | null;
  completed_at: number | null;
  result_code: string | null;
}

export interface DemoSmsDeliveryRepository {
  create(input: Omit<DemoSmsOutboxRow, 'status' | 'claimed_at' | 'completed_at' | 'result_code' | 'last_enqueued_at'>): Promise<DemoSmsOutboxRow>;
  claim(id: string, deviceId: string, now: number): Promise<DemoSmsOutboxRow | null>;
  claimApproved(id: string, deviceId: string, organizationId: string, now: number): Promise<DemoSmsOutboxRow | null>;
  expirePending(id: string, deviceId: string, now: number): Promise<void>;
  finish(id: string, organizationId: string, deviceId: string, result: 'sent' | 'failed' | 'ambiguous', now: number): Promise<boolean>;
  expire(now: number): Promise<void>;
  get(id: string): Promise<DemoSmsOutboxRow | null>;
  getByIdempotencyKey(key: string, organizationId: string): Promise<DemoSmsOutboxRow | null>;
  allowDestination(input: { organizationId: string; destinationHash: string; lastDigits: string; actorUserId: string; now: number }): Promise<boolean>;
  revokeDestination(input: { organizationId: string; destinationHash: string; actorUserId: string; now: number }): Promise<boolean>;
  isDestinationApproved(organizationId: string, destinationHash: string): Promise<boolean>;
  reconcileAmbiguous(input: {
    organizationId: string;
    deviceId: string;
    jobId: string;
    actorUserId: string;
    outcome: 'sent' | 'failed';
    now: number;
  }): Promise<boolean>;
  pendingDispatch(now: number, limit: number): Promise<Array<Pick<DemoSmsOutboxRow, 'id' | 'organization_id' | 'device_id'>>>;
  markEnqueued(id: string, now: number): Promise<void>;
}

export const createDemoSmsDeliveryRepository = (database: D1Database): DemoSmsDeliveryRepository => ({
  create: async (input) => {
    try {
      await database.prepare(`INSERT INTO demo_sms_outbox
        (id, organization_id, device_id, destination_hash, request_fingerprint, encrypted_payload, idempotency_key, reserved_minor, created_at, expires_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(
        input.id, input.organization_id, input.device_id, input.destination_hash, input.request_fingerprint, input.encrypted_payload,
        input.idempotency_key, input.reserved_minor, input.created_at, input.expires_at,
      ).run();
    } catch (error) {
      const duplicate = await database.prepare('SELECT * FROM demo_sms_outbox WHERE idempotency_key = ? AND organization_id = ?')
        .bind(input.idempotency_key, input.organization_id).first<DemoSmsOutboxRow>();
      if (duplicate !== null) {
        if (duplicate.request_fingerprint !== input.request_fingerprint || duplicate.device_id !== input.device_id
          || duplicate.organization_id !== input.organization_id) {
          throw new Error('DEMO_SMS_IDEMPOTENCY_CONFLICT');
        }
        return duplicate;
      }
      if (error instanceof Error && error.message.includes('DEMO_SMS_BUDGET_EXHAUSTED')) {
        throw new Error('DEMO_SMS_BUDGET_EXHAUSTED');
      }
      if (error instanceof Error && (error.message.includes('demo_sms_outbox_one_active_per_device_idx')
        || error.message.includes('demo_sms_outbox.device_id'))) {
        throw new Error('DEMO_SMS_DEVICE_BUSY');
      }
      throw error;
    }
    const created = await database.prepare('SELECT * FROM demo_sms_outbox WHERE id = ?')
      .bind(input.id).first<DemoSmsOutboxRow>();
    if (created === null) throw new Error('DEMO_SMS_OUTBOX_INSERT_FAILED');
    return created;
  },
  claim: async (id, deviceId, now) => {
    const result = await database.prepare(`UPDATE demo_sms_outbox SET status = 'claimed', claimed_at = ?, encrypted_payload = NULL
      WHERE id = ? AND device_id = ? AND status = 'pending' AND expires_at > ? RETURNING *`)
      .bind(now, id, deviceId, now).first<DemoSmsOutboxRow>();
    if (result !== null) return result;
    await database.prepare(`UPDATE demo_sms_outbox SET status = 'expired', result_code = 'expired', completed_at = ?
      WHERE id = ? AND device_id = ? AND status = 'pending' AND expires_at <= ?`)
      .bind(now, id, deviceId, now).run();
    return null;
  },
  claimApproved: async (id, deviceId, organizationId, now) => {
    const result = await database.prepare(`UPDATE demo_sms_outbox SET status = 'claimed', claimed_at = ?, encrypted_payload = NULL
      WHERE id = ? AND organization_id = ? AND device_id = ? AND status = 'pending' AND expires_at > ?
        AND EXISTS (SELECT 1 FROM device WHERE organization_id = ? AND id = demo_sms_outbox.device_id AND revoked_at IS NULL)
        AND EXISTS (SELECT 1 FROM demo_sms_destination_allowlist
          WHERE organization_id = ? AND destination_hash = demo_sms_outbox.destination_hash AND status = 'approved')
      RETURNING *`)
      .bind(now, id, organizationId, deviceId, now, organizationId, organizationId).first<DemoSmsOutboxRow>();
    if (result !== null) return result;
    await database.prepare(`UPDATE demo_sms_outbox SET status = 'expired', result_code = 'expired', completed_at = ?, encrypted_payload = NULL
      WHERE id = ? AND organization_id = ? AND device_id = ? AND status = 'pending' AND expires_at <= ?`)
      .bind(now, id, organizationId, deviceId, now).run();
    return null;
  },
  expirePending: async (id, deviceId, now) => {
    await database.prepare(`UPDATE demo_sms_outbox SET status = 'expired', result_code = 'expired',
      completed_at = ?, encrypted_payload = NULL
      WHERE id = ? AND device_id = ? AND status = 'pending'`).bind(now, id, deviceId).run();
  },
  finish: async (id, organizationId, deviceId, result, now) => {
    const updated = await database.prepare(`UPDATE demo_sms_outbox SET status = ?, result_code = ?, completed_at = ?
      WHERE id = ? AND organization_id = ? AND device_id = ? AND status IN ('claimed', 'ambiguous') RETURNING id`)
      .bind(result, result, now, id, organizationId, deviceId).first<{ id: string }>();
    return updated !== null;
  },
  expire: async (now) => {
    await database.batch([
      database.prepare(`UPDATE demo_sms_outbox SET status = 'expired', result_code = 'expired', completed_at = ?, encrypted_payload = NULL
        WHERE status = 'pending' AND expires_at <= ?`).bind(now, now),
      database.prepare(`UPDATE demo_sms_outbox SET status = 'ambiguous', result_code = 'ambiguous', completed_at = ?, encrypted_payload = NULL
        WHERE status = 'claimed' AND expires_at <= ?`).bind(now, now),
    ]);
  },
  get: (id) => database.prepare('SELECT * FROM demo_sms_outbox WHERE id = ?').bind(id).first<DemoSmsOutboxRow>(),
  getByIdempotencyKey: (key, organizationId) => database.prepare('SELECT * FROM demo_sms_outbox WHERE idempotency_key = ? AND organization_id = ?')
    .bind(key, organizationId).first<DemoSmsOutboxRow>(),
  allowDestination: async (input) => {
    const auditId = createId('audit');
    const result = await database.batch([
      database.prepare(`INSERT INTO demo_sms_destination_allowlist
        (organization_id, destination_hash, destination_last_digits, status, created_by, created_at, revoked_at)
        VALUES (?, ?, ?, 'approved', ?, ?, NULL)
        ON CONFLICT(organization_id, destination_hash) DO UPDATE SET
          destination_last_digits = excluded.destination_last_digits, status = 'approved',
          created_by = excluded.created_by, created_at = excluded.created_at, revoked_at = NULL`)
        .bind(input.organizationId, input.destinationHash, input.lastDigits, input.actorUserId, input.now),
      database.prepare(`INSERT INTO demo_sms_destination_audit
        (id, organization_id, actor_user_id, destination_hash, action, created_at)
        SELECT ?, ?, ?, ?, 'destination.approved', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, input.destinationHash, input.now),
    ]);
    return result[0]?.meta.changes > 0 && result[1]?.meta.changes > 0;
  },
  revokeDestination: async (input) => {
    const auditId = createId('audit');
    const result = await database.batch([
      database.prepare(`UPDATE demo_sms_destination_allowlist SET status = 'revoked', revoked_at = ?
        WHERE organization_id = ? AND destination_hash = ? AND status = 'approved'`)
        .bind(input.now, input.organizationId, input.destinationHash),
      database.prepare(`INSERT INTO demo_sms_destination_audit
        (id, organization_id, actor_user_id, destination_hash, action, created_at)
        SELECT ?, ?, ?, ?, 'destination.revoked', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, input.destinationHash, input.now),
    ]);
    return result[0]?.meta.changes > 0 && result[1]?.meta.changes > 0;
  },
  isDestinationApproved: async (organizationId, destinationHash) =>
    await database.prepare(`SELECT 1 AS approved FROM demo_sms_destination_allowlist
      WHERE organization_id = ? AND destination_hash = ? AND status = 'approved'`)
      .bind(organizationId, destinationHash).first() !== null,
  reconcileAmbiguous: async (input) => {
    const auditId = createId('audit');
    const result = await database.batch([
      database.prepare(`UPDATE demo_sms_outbox SET status = ?, result_code = ?, completed_at = ?
      WHERE id = ? AND organization_id = ? AND device_id = ? AND status = 'ambiguous'
          AND EXISTS (SELECT 1 FROM device WHERE organization_id = ? AND id = demo_sms_outbox.device_id)`)
        .bind(input.outcome, input.outcome, input.now, input.jobId, input.organizationId, input.deviceId, input.organizationId),
      database.prepare(`INSERT INTO demo_sms_delivery_audit
        (id, organization_id, actor_user_id, job_id, outcome, created_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (
          SELECT 1 FROM demo_sms_outbox WHERE id = ? AND organization_id = ? AND device_id = ?
            AND status = ? AND completed_at = ?
        ) AND NOT EXISTS (SELECT 1 FROM demo_sms_delivery_audit WHERE job_id = ?)`)
        .bind(auditId, input.organizationId, input.actorUserId, input.jobId, input.outcome, input.now,
          input.jobId, input.organizationId, input.deviceId, input.outcome, input.now, input.jobId),
    ]);
    if ((result[0]?.meta.changes ?? 0) === 0) return false;
    const audit = await database.prepare(`SELECT 1 AS reconciled FROM demo_sms_delivery_audit
      WHERE organization_id = ? AND actor_user_id = ? AND job_id = ? AND outcome = ? AND created_at = ?`)
      .bind(input.organizationId, input.actorUserId, input.jobId, input.outcome, input.now)
      .first<{ reconciled: number }>();
    return audit !== null;
  },
  pendingDispatch: async (now, limit) => {
    const result = await database.prepare(`SELECT id, organization_id, device_id FROM demo_sms_outbox
      WHERE status = 'pending' AND expires_at > ? AND (last_enqueued_at IS NULL OR last_enqueued_at <= ?)
      ORDER BY created_at, id LIMIT ?`)
      .bind(now, now - 30_000, limit).all<{ id: string; organization_id: string; device_id: string }>();
    return result.results;
  },
  markEnqueued: async (id, now) => {
    await database.prepare(`UPDATE demo_sms_outbox SET last_enqueued_at = ?
      WHERE id = ? AND status = 'pending'`).bind(now, id).run();
  },
});
