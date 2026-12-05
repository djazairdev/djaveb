import { createId } from '@djaveb/core';
import { createCallQuotaDestinationRepository } from './call-quota-destination-repository.ts';

type OrganizationQuotaRow = {
  attempts_used: number;
  attempt_limit: number;
  reset_count: number;
  max_duration_seconds: number;
  window_start: string;
  window_end: string;
  timezone: string;
};

type AttemptRow = {
  id: string;
  organization_id: string;
  device_id: string;
  run_id: string;
  idempotency_key: string;
  destination_hash: string;
  status: string;
  reserved_minor: number;
  actual_minor: number | null;
  reset_epoch: number;
  created_at: number;
  dispatched_at: number | null;
  settled_at: number | null;
};

export interface CallAttemptReservationInput {
  id: string;
  organizationId: string;
  actorUserId: string;
  deviceId: string;
  runId: string;
  idempotencyKey: string;
  destinationHash: string;
  reservedMinor: number;
  now: number;
}

const mapAttempt = (row: AttemptRow) => ({
  id: row.id,
  organizationId: row.organization_id,
  deviceId: row.device_id,
  runId: row.run_id,
  idempotencyKey: row.idempotency_key,
  status: row.status,
  reservedMinor: row.reserved_minor,
  actualMinor: row.actual_minor,
  resetEpoch: row.reset_epoch,
  createdAt: row.created_at,
  dispatchedAt: row.dispatched_at,
  settledAt: row.settled_at,
});

const mapReservationError = (error: unknown) => {
  const message = error instanceof Error ? error.message : '';
  if (message.includes('CALL_ATTEMPT_LIMIT_REACHED')) return { kind: 'attempt_limit_reached' as const };
  if (message.includes('CALL_RESET_EPOCH_CHANGED')) return { kind: 'reset_epoch_changed' as const };
  if (message.includes('GLOBAL_ACTIVE_CALL_EXISTS') || message.includes('UNIQUE constraint failed')) return { kind: 'global_call_active' as const };
  if (message.includes('GLOBAL_CALL_BUDGET_EXCEEDED')) return { kind: 'global_budget_exceeded' as const };
  if (message.includes('DESTINATION_NOT_ALLOWLISTED')) return { kind: 'destination_not_eligible' as const };
  return { kind: 'reservation_failed' as const };
};

const ensureOrganizationQuota = async (database: D1Database, organizationId: string, now: number) => {
  const result = await database.prepare(`INSERT INTO organization_call_quota (organization_id, updated_at)
    SELECT organization_id, ? FROM trial_enrollment WHERE organization_id = ?
    ON CONFLICT(organization_id) DO NOTHING`).bind(now, organizationId).run();
  return result.meta.changes > 0 || await database.prepare(`SELECT 1 AS present
    FROM organization_call_quota WHERE organization_id = ?`).bind(organizationId).first() !== null;
};

export const createCallQuotaRepository = (database: D1Database) => ({
  ...createCallQuotaDestinationRepository(database),
  ensureOrganizationQuota: (organizationId: string, now: number) => ensureOrganizationQuota(database, organizationId, now),

  getUsage: async (organizationId: string, now = Date.now()) => {
    await ensureOrganizationQuota(database, organizationId, now);
    const quota = await database.prepare(`SELECT attempts_used, attempt_limit, reset_count,
      max_duration_seconds, window_start, window_end, timezone FROM organization_call_quota
      WHERE organization_id = ?`).bind(organizationId).first<OrganizationQuotaRow>();
    const active = await database.prepare(`SELECT 1 AS present FROM call_attempt_reservation
      WHERE organization_id = ? AND status IN ('reserved', 'dispatched', 'connected', 'unknown') LIMIT 1`)
      .bind(organizationId).first();
    const spend = await database.prepare(`SELECT
      COALESCE(SUM(CASE WHEN status IN ('settled', 'overrun') THEN actual_minor ELSE 0 END), 0) AS spent_minor,
      COALESCE(SUM(CASE WHEN status IN ('reserved', 'dispatched', 'connected', 'unknown') THEN reserved_minor ELSE 0 END), 0) AS reserved_minor
      FROM call_attempt_reservation WHERE organization_id = ?`).bind(organizationId).first<{
        spent_minor: number;
        reserved_minor: number;
      }>();
    if (quota === null || spend === null) return null;
    return {
      attemptsUsed: quota.attempts_used,
      attemptLimit: quota.attempt_limit,
      resetCount: quota.reset_count,
      maxDurationSeconds: quota.max_duration_seconds,
      windowStart: quota.window_start,
      windowEnd: quota.window_end,
      timezone: quota.timezone,
      activeCall: active !== null,
      organizationSpentMinor: spend.spent_minor,
      organizationReservedMinor: spend.reserved_minor,
    };
  },

  listAttempts: async (organizationId: string) => {
    const result = await database.prepare(`SELECT id, status, reserved_minor, actual_minor,
      created_at, dispatched_at, settled_at FROM call_attempt_reservation
      WHERE organization_id = ? ORDER BY created_at DESC, id LIMIT 100`).bind(organizationId).all<{
        id: string;
        status: string;
        reserved_minor: number;
        actual_minor: number | null;
        created_at: number;
        dispatched_at: number | null;
        settled_at: number | null;
      }>();
    return result.results.map((row) => ({
      id: row.id,
      status: row.status,
      reservedMinor: row.reserved_minor,
      actualMinor: row.actual_minor,
      createdAt: row.created_at,
      dispatchedAt: row.dispatched_at,
      settledAt: row.settled_at,
    }));
  },

  findActiveAttemptForRun: async (organizationId: string, runId: string) => {
    const row = await database.prepare(`SELECT id, device_id, run_id, status, reserved_minor,
      reset_epoch, created_at FROM call_attempt_reservation
      WHERE organization_id = ? AND run_id = ? AND status IN ('reserved', 'dispatched', 'connected', 'unknown')
      ORDER BY created_at DESC, id LIMIT 1`).bind(organizationId, runId).first<{
        id: string;
        device_id: string;
        run_id: string;
        status: string;
        reserved_minor: number;
        reset_epoch: number;
        created_at: number;
      }>();
    return row === null ? null : {
      id: row.id,
      deviceId: row.device_id,
      runId: row.run_id,
      status: row.status,
      reservedMinor: row.reserved_minor,
      resetEpoch: row.reset_epoch,
      createdAt: row.created_at,
    };
  },

  reserveAttempt: async (input: CallAttemptReservationInput) => {
    await ensureOrganizationQuota(database, input.organizationId, input.now);
    const quota = await database.prepare(`SELECT reset_count FROM organization_call_quota
      WHERE organization_id = ?`).bind(input.organizationId).first<{ reset_count: number }>();
    if (quota === null) return { kind: 'quota_not_configured' as const };
    const existing = await database.prepare(`SELECT * FROM call_attempt_reservation
      WHERE idempotency_key = ?`).bind(input.idempotencyKey).first<AttemptRow>();
    if (existing !== null) {
      const matches = existing.organization_id === input.organizationId && existing.device_id === input.deviceId
        && existing.run_id === input.runId && existing.destination_hash === input.destinationHash
        && existing.reserved_minor === input.reservedMinor;
      return matches ? { kind: 'replayed' as const, attempt: mapAttempt(existing) } : { kind: 'idempotency_conflict' as const };
    }
    try {
      await database.batch([
        database.prepare(`INSERT INTO call_attempt_reservation
          (id, organization_id, device_id, run_id, idempotency_key, destination_hash, status,
            reserved_minor, currency, reset_epoch, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 'reserved', ?, 'DZD', ?, ?, ?)`)
          .bind(input.id, input.organizationId, input.deviceId, input.runId, input.idempotencyKey,
            input.destinationHash, input.reservedMinor, quota.reset_count, input.now, input.now),
        database.prepare(`INSERT INTO call_quota_audit
          (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
          SELECT ?, ?, ?, 'attempt.reserved', ?, ?, ? WHERE changes() = 1`)
          .bind(createId('audit'), input.organizationId, input.actorUserId, input.id,
            JSON.stringify({ reservedMinor: input.reservedMinor }), input.now),
      ]);
    } catch (error) {
      const duplicate = await database.prepare(`SELECT * FROM call_attempt_reservation WHERE idempotency_key = ?`)
        .bind(input.idempotencyKey).first<AttemptRow>();
      if (duplicate !== null) {
        const matches = duplicate.organization_id === input.organizationId && duplicate.device_id === input.deviceId
          && duplicate.run_id === input.runId && duplicate.destination_hash === input.destinationHash
          && duplicate.reserved_minor === input.reservedMinor;
        return matches ? { kind: 'replayed' as const, attempt: mapAttempt(duplicate) } : { kind: 'idempotency_conflict' as const };
      }
      const result = mapReservationError(error);
      if (result.kind === 'reservation_failed') throw error;
      return result;
    }
    const created = await database.prepare(`SELECT * FROM call_attempt_reservation WHERE id = ?`)
      .bind(input.id).first<AttemptRow>();
    return created === null ? { kind: 'reservation_failed' as const } : { kind: 'reserved' as const, attempt: mapAttempt(created) };
  },

  markAttemptStatus: async (input: {
    organizationId: string;
    actorUserId: string;
    attemptId: string;
    status: 'dispatched' | 'connected' | 'unknown';
    now: number;
  }): Promise<boolean> => {
    const auditId = createId('audit');
    const result = await database.batch([
      database.prepare(`UPDATE call_attempt_reservation
        SET status = ?, dispatched_at = CASE WHEN ? = 'dispatched' THEN ? ELSE dispatched_at END, updated_at = ?
        WHERE organization_id = ? AND id = ? AND
          ((status = 'reserved' AND ? IN ('dispatched', 'unknown')) OR
           (status = 'dispatched' AND ? IN ('connected', 'unknown')) OR
           (status = 'connected' AND ? = 'unknown'))`)
        .bind(input.status, input.status, input.now, input.now, input.organizationId, input.attemptId,
          input.status, input.status, input.status),
      database.prepare(`INSERT INTO call_quota_audit
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, ?, ?, '{}', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, `attempt.${input.status}`, input.attemptId, input.now),
    ]);
    return result[0].meta.changes > 0;
  },

  reconcileAttempt: async (input: {
    organizationId: string;
    actorUserId: string;
    attemptId: string;
    disposition: 'not_dispatched' | 'dispatched';
    actualMinor: number;
    source: 'confirmed_not_dispatched' | 'carrier_statement' | 'provider_invoice';
    now: number;
  }): Promise<'reconciled' | 'overrun' | 'not_found' | 'invalid_state'> => {
    const current = await database.prepare(`SELECT status, reserved_minor, dispatched_at FROM call_attempt_reservation
      WHERE organization_id = ? AND id = ?`).bind(input.organizationId, input.attemptId)
      .first<{ status: string; reserved_minor: number; dispatched_at: number | null }>();
    if (current === null) return 'not_found';
    const status = input.disposition === 'not_dispatched' ? 'released'
      : input.actualMinor > current.reserved_minor ? 'overrun' : 'settled';
    const sourceStatus = input.disposition === 'dispatched' ? ['dispatched', 'connected', 'unknown'] : ['reserved', 'unknown'];
    if (!sourceStatus.includes(current.status)) return 'invalid_state';
    if (status === 'released' && current.dispatched_at !== null) return 'invalid_state';
    const auditId = createId('audit');
    const results = await database.batch([
        database.prepare(`UPDATE call_attempt_reservation SET status = ?, actual_minor = ?,
          settled_at = CASE WHEN ? IN ('settled', 'overrun') THEN ? ELSE NULL END, updated_at = ?
          WHERE organization_id = ? AND id = ? AND status = ?
            AND ((? = 'released' AND dispatched_at IS NULL)
              OR (? IN ('settled', 'overrun') AND status IN ('dispatched', 'connected', 'unknown')))`)
          .bind(status, status === 'released' ? null : input.actualMinor, status, input.now, input.now,
            input.organizationId, input.attemptId, current.status, status, status),
        database.prepare(`INSERT INTO call_quota_audit
          (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
          SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`)
          .bind(auditId, input.organizationId, input.actorUserId,
            status === 'overrun' ? 'attempt.overrun' : 'attempt.reconciled', input.attemptId,
            JSON.stringify({ result: status, disposition: input.disposition, actualMinor: input.actualMinor, source: input.source }), input.now),
    ]);
    if (results[0].meta.changes === 0) return 'invalid_state';
    return status === 'overrun' ? 'overrun' : 'reconciled';
  },

  resetOrganizationQuota: async (input: {
    organizationId: string;
    actorUserId: string;
    now: number;
  }): Promise<'reset' | 'not_found' | 'unreconciled'> => {
    const auditId = createId('audit');
    const results = await database.batch([
        database.prepare(`UPDATE organization_call_quota SET attempts_used = 0,
          reset_count = reset_count + 1, updated_at = ? WHERE organization_id = ?
          AND NOT EXISTS (SELECT 1 FROM call_attempt_reservation
            WHERE organization_id = ?
              AND status NOT IN ('settled', 'overrun', 'released'))`)
          .bind(input.now, input.organizationId, input.organizationId),
        database.prepare(`INSERT INTO call_quota_audit
          (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
          SELECT ?, ?, ?, 'quota.reset', ?, '{}', ? WHERE changes() = 1`)
          .bind(auditId, input.organizationId, input.actorUserId, input.organizationId, input.now),
    ]);
    if (results[0].meta.changes > 0) return 'reset';
    const quota = await database.prepare(`SELECT 1 AS present FROM organization_call_quota WHERE organization_id = ?`)
      .bind(input.organizationId).first();
    return quota === null ? 'not_found' : 'unreconciled';
  },

});

export type CallQuotaRepository = ReturnType<typeof createCallQuotaRepository>;
