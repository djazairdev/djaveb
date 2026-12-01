import { env } from 'cloudflare:workers';
import { createCallQuotaRepository } from '@djaveb/db/repositories';
import { afterEach, describe, expect, it } from 'vitest';
import { reservationInput, seedCallQuotaOrganization } from './call-quota-fixtures.mjs';

const organizations = new Set();

afterEach(async () => {
  for (const organizationId of organizations) {
    await env.DB.prepare('DELETE FROM call_attempt_reservation WHERE organization_id = ?').bind(organizationId).run();
    await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  }
  organizations.clear();
  await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
    .bind(Date.now()).run();
});

const seed = async (suffix) => {
  const organization = await seedCallQuotaOrganization(env.DB, suffix);
  organizations.add(organization.organizationId);
  return organization;
};

describe('A07 call quota reservations on Miniflare D1', () => {
  it('serializes concurrent reservations across organizations into one global active call', async () => {
    const first = await seed('a');
    const second = await seed('b');
    const repository = createCallQuotaRepository(env.DB);
    const results = await Promise.all([
      repository.reserveAttempt(reservationInput(first)),
      repository.reserveAttempt(reservationInput(second)),
    ]);
    expect(results.map(({ kind }) => kind).sort()).toEqual(['global_call_active', 'reserved']);
    await expect(env.DB.prepare(`SELECT COUNT(*) AS count FROM call_attempt_reservation
      WHERE status IN ('reserved','dispatched','connected','unknown')`).first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 1000, spent_minor: 0 });
  });

  it('deduplicates the same idempotency key, keeps unknown calls blocked, then reconciles and manually resets', async () => {
    const organization = await seed('c');
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput(organization);
    const reserved = await repository.reserveAttempt(input);
    expect(reserved.kind).toBe('reserved');
    expect((await repository.reserveAttempt(input)).kind).toBe('replayed');
    expect((await repository.reserveAttempt({ ...input, reservedMinor: 1001 })).kind).toBe('idempotency_conflict');
    await expect(env.DB.prepare('SELECT attempts_used FROM organization_call_quota WHERE organization_id = ?')
      .bind(organization.organizationId).first()).resolves.toEqual({ attempts_used: 1 });

    await expect(repository.markAttemptStatus({ ...organization, actorUserId: organization.ownerId,
      attemptId: input.id, status: 'unknown', now: input.now + 1 }))
      .resolves.toBe(true);
    await expect(repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 2 })).resolves.toBe('unreconciled');
    expect((await repository.reserveAttempt({ ...input, id: 'a07-next-attempt-c', idempotencyKey: 'a07-next-key-c' })).kind)
      .toBe('attempt_limit_reached');
    await expect(repository.reconcileAttempt({
      organizationId: organization.organizationId,
      actorUserId: organization.ownerId,
      attemptId: input.id,
      disposition: 'dispatched',
      actualMinor: 700,
      source: 'carrier_statement',
      now: input.now + 3,
    })).resolves.toBe('reconciled');

    const usage = await repository.getUsage(organization.organizationId);
    expect(usage).toMatchObject({ attemptsUsed: 1, resetCount: 0,
      organizationReservedMinor: 0, organizationSpentMinor: 700 });
    await expect(repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 4 })).resolves.toBe('reset');
    await expect(repository.getUsage(organization.organizationId)).resolves.toMatchObject({
      attemptsUsed: 0, resetCount: 1, organizationSpentMinor: 700,
    });
  });

  it('rejects unallowlisted destinations and reservations above the global DZD cap', async () => {
    const organization = await seed('d');
    const repository = createCallQuotaRepository(env.DB);
    await env.DB.prepare(`UPDATE call_destination_allowlist SET status = 'pending_review'
      WHERE organization_id = ?`).bind(organization.organizationId).run();
    expect((await repository.reserveAttempt(reservationInput(organization))).kind).toBe('destination_not_eligible');
    await env.DB.prepare(`UPDATE call_destination_allowlist SET status = 'eligible'
      WHERE organization_id = ?`).bind(organization.organizationId).run();
    expect((await repository.reserveAttempt(reservationInput(organization, { reservedMinor: 100001 }))).kind)
      .toBe('global_budget_exceeded');
    expect((await repository.getUsage(organization.organizationId)).organizationReservedMinor).toBe(0);
  });

  it('enforces the exact global cap and does not replenish it on a tenant reset', async () => {
    const organization = await seed('e');
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput(organization, { reservedMinor: 100000 });
    expect((await repository.reserveAttempt(input)).kind).toBe('reserved');
    await repository.markAttemptStatus({ ...organization, actorUserId: organization.ownerId,
      attemptId: input.id, status: 'dispatched', now: input.now + 1 });
    await expect(repository.reconcileAttempt({
      organizationId: organization.organizationId,
      actorUserId: organization.ownerId,
      attemptId: input.id,
      disposition: 'dispatched',
      actualMinor: 100000,
      source: 'provider_invoice',
      now: input.now + 2,
    })).resolves.toBe('reconciled');
    await repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 3 });
    const overBudget = await repository.reserveAttempt({ ...input, id: 'a07-after-cap-e', idempotencyKey: 'a07-after-cap-key-e' });
    expect(overBudget.kind).toBe('global_budget_exceeded');
    await expect(repository.getUsage(organization.organizationId)).resolves.toMatchObject({
      attemptsUsed: 0, organizationSpentMinor: 100000, organizationReservedMinor: 0,
    });
    await expect(env.DB.prepare(`SELECT spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ spent_minor: 100000 });
  });

  it('does not release a dispatched unknown attempt and replay cannot charge a second time after reset', async () => {
    const organization = await seed('g');
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput(organization);
    expect((await repository.reserveAttempt(input)).kind).toBe('reserved');
    await repository.markAttemptStatus({ ...organization, actorUserId: organization.ownerId,
      attemptId: input.id, status: 'dispatched', now: input.now + 1 });
    await repository.markAttemptStatus({ ...organization, actorUserId: organization.ownerId,
      attemptId: input.id, status: 'unknown', now: input.now + 2 });

    await expect(repository.reconcileAttempt({
      organizationId: organization.organizationId,
      actorUserId: organization.ownerId,
      attemptId: input.id,
      disposition: 'not_dispatched',
      actualMinor: 0,
      source: 'confirmed_not_dispatched',
      now: input.now + 3,
    })).resolves.toBe('invalid_state');
    await expect(repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 4 })).resolves.toBe('unreconciled');
    await expect(env.DB.prepare('SELECT status,dispatched_at FROM call_attempt_reservation WHERE id = ?')
      .bind(input.id).first()).resolves.toEqual({ status: 'unknown', dispatched_at: input.now + 1 });
    await expect(env.DB.prepare(`SELECT reserved_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 1000 });

    await expect(repository.reconcileAttempt({
      organizationId: organization.organizationId,
      actorUserId: organization.ownerId,
      attemptId: input.id,
      disposition: 'dispatched',
      actualMinor: 700,
      source: 'carrier_statement',
      now: input.now + 5,
    })).resolves.toBe('reconciled');
    await expect(repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 6 })).resolves.toBe('reset');
    expect((await repository.reserveAttempt(input)).kind).toBe('replayed');
    await expect(repository.getUsage(organization.organizationId)).resolves.toMatchObject({
      attemptsUsed: 0, organizationSpentMinor: 700, organizationReservedMinor: 0,
    });
  });

  it('records full invoice overruns and permanently keeps the global spend cap exhausted', async () => {
    const organization = await seed('h');
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput(organization, { reservedMinor: 100000 });
    expect((await repository.reserveAttempt(input)).kind).toBe('reserved');
    await repository.markAttemptStatus({ ...organization, actorUserId: organization.ownerId,
      attemptId: input.id, status: 'dispatched', now: input.now + 1 });
    await expect(repository.reconcileAttempt({
      organizationId: organization.organizationId,
      actorUserId: organization.ownerId,
      attemptId: input.id,
      disposition: 'dispatched',
      actualMinor: 100500,
      source: 'provider_invoice',
      now: input.now + 2,
    })).resolves.toBe('overrun');

    const attempts = await repository.listAttempts(organization.organizationId);
    expect(attempts).toMatchObject([{ id: input.id, status: 'overrun', reservedMinor: 100000, actualMinor: 100500 }]);
    await expect(env.DB.prepare(`SELECT reserved_minor,spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 100500 });
    await expect(repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 3 })).resolves.toBe('reset');
    expect((await repository.reserveAttempt({ ...input, id: 'a07-after-overrun-h', idempotencyKey: 'a07-after-overrun-key-h' })).kind)
      .toBe('global_budget_exceeded');
  });

  it('preserves reservation history when a referenced workspace, device, or workflow is deleted', async () => {
    const organization = await seed('f');
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput(organization);
    expect((await repository.reserveAttempt(input)).kind).toBe('reserved');

    await expect(env.DB.prepare('DELETE FROM device WHERE organization_id = ? AND id = ?')
      .bind(organization.organizationId, organization.deviceId).run()).rejects.toThrow();
    await expect(env.DB.prepare('DELETE FROM workflow_run WHERE organization_id = ? AND id = ?')
      .bind(organization.organizationId, organization.runId).run()).rejects.toThrow();
    await expect(env.DB.prepare('DELETE FROM organization WHERE id = ?')
      .bind(organization.organizationId).run()).rejects.toThrow();

    await expect(env.DB.prepare('SELECT status FROM call_attempt_reservation WHERE id = ?')
      .bind(input.id).first()).resolves.toEqual({ status: 'reserved' });
    await expect(env.DB.prepare(`SELECT reserved_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 1000 });
  });

  it('rejects a stale reservation when reset wins after the reservation reads its epoch', async () => {
    const organization = await seed('j');
    const resetRepository = createCallQuotaRepository(env.DB);
    let resetInterleaved = false;
    const interleavingDatabase = new Proxy(env.DB, {
      get: (target, property) => {
        if (property === 'batch') {
          return async (statements) => {
            if (!resetInterleaved) {
              resetInterleaved = true;
              await resetRepository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
                now: organization.timestamp + 200 });
            }
            return target.batch(statements);
          };
        }
        const value = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const staleRepository = createCallQuotaRepository(interleavingDatabase);
    const input = reservationInput(organization);
    const result = await staleRepository.reserveAttempt(input);

    expect(resetInterleaved).toBe(true);
    expect(result.kind).toBe('reset_epoch_changed');
    await expect(env.DB.prepare(`SELECT attempts_used,reset_count FROM organization_call_quota
      WHERE organization_id = ?`).bind(organization.organizationId).first())
      .resolves.toEqual({ attempts_used: 0, reset_count: 1 });
    await expect(env.DB.prepare(`SELECT COUNT(*) AS count FROM call_attempt_reservation
      WHERE organization_id = ? AND reset_epoch = 0 AND status IN ('reserved','dispatched','connected','unknown')`)
      .bind(organization.organizationId).first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare(`SELECT reserved_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0 });
  });

  it('refuses manual reset when an unresolved reservation belongs to an older quota epoch', async () => {
    const organization = await seed('m');
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput(organization);
    expect((await repository.reserveAttempt(input)).kind).toBe('reserved');
    await env.DB.prepare(`UPDATE organization_call_quota SET reset_count = 1 WHERE organization_id = ?`)
      .bind(organization.organizationId).run();

    await expect(repository.resetOrganizationQuota({ ...organization, actorUserId: organization.ownerId,
      now: input.now + 1 })).resolves.toBe('unreconciled');
    await expect(env.DB.prepare(`UPDATE organization_call_quota SET attempts_used = 0,
      reset_count = reset_count + 1, updated_at = ? WHERE organization_id = ?`)
      .bind(input.now + 2, organization.organizationId).run()).rejects.toThrow();
    await expect(env.DB.prepare(`SELECT attempts_used,reset_count FROM organization_call_quota
      WHERE organization_id = ?`).bind(organization.organizationId).first())
      .resolves.toEqual({ attempts_used: 1, reset_count: 1 });
  });

  it('does not let another organization’s active use block destination removal', async () => {
    const first = await seed('k');
    const second = await seed('l');
    await env.DB.prepare(`UPDATE call_destination_allowlist SET destination_hash = ?
      WHERE organization_id = ?`).bind(first.destinationHash, second.organizationId).run();
    const repository = createCallQuotaRepository(env.DB);
    const input = reservationInput({ ...second, destinationHash: first.destinationHash });
    expect((await repository.reserveAttempt(input)).kind).toBe('reserved');
    const destination = await env.DB.prepare(`SELECT id FROM call_destination_allowlist
      WHERE organization_id = ?`).bind(first.organizationId).first();

    await expect(repository.removeDestination({
      organizationId: first.organizationId,
      destinationId: destination.id,
      actorUserId: first.ownerId,
      now: first.timestamp + 300,
    })).resolves.toBe(true);
    await expect(env.DB.prepare(`SELECT COUNT(*) AS count FROM call_destination_allowlist
      WHERE organization_id = ?`).bind(first.organizationId).first()).resolves.toEqual({ count: 0 });
  });
});
