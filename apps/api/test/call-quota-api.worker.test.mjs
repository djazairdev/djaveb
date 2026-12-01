import { env } from 'cloudflare:workers';
import { createCallQuotaRepository } from '@djaveb/db/repositories';
import { createApiApp } from '../src/index.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { reservationInput, seedCallQuotaOrganization } from './call-quota-fixtures.mjs';

const origin = 'https://localhost:3001';
const organizationId = 'a07-api-workspace';
const ownerId = 'a07-api-owner';
const viewerId = 'a07-api-viewer';
const timestamp = 1_730_000_000_000;
const ownerSession = { user: { id: ownerId, name: 'A07 Owner', email: 'owner-a07@example.test' },
  session: { id: 'a07-api-session', activeOrganizationId: organizationId } };
const viewerSession = { user: { id: viewerId, name: 'A07 Viewer', email: 'viewer-a07@example.test' },
  session: { id: 'a07-viewer-session', activeOrganizationId: organizationId } };

const createFixture = (activeOrganizationId = organizationId) => {
  const activeOwnerSession = { ...ownerSession,
    session: { ...ownerSession.session, activeOrganizationId } };
  const app = createApiApp(async (_environment, headers) => {
    if (headers.get('cookie') === 'test_session=owner') return activeOwnerSession;
    if (headers.get('cookie') === 'test_session=viewer') return viewerSession;
    return null;
  });
  const request = (path, init = {}, identity = 'owner') => {
    const headers = new Headers(init.headers);
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    if (identity) headers.set('cookie', `test_session=${identity}`);
    headers.set('cf-connecting-ip', '192.0.2.107');
    if (init.method && !['GET', 'HEAD'].includes(init.method)) headers.set('origin', origin);
    return app.request(`${origin}${path}`, { ...init, headers }, env);
  };
  return { request };
};

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id IN (?, ?)').bind(ownerId, viewerId).run();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'A07 Owner', 'owner-a07@example.test', timestamp, timestamp),
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(viewerId, 'A07 Viewer', 'viewer-a07@example.test', timestamp, timestamp),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'A07 API Workspace', 'a07-api-workspace', timestamp),
    env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind('a07-api-owner-member', organizationId, ownerId, 'owner', timestamp),
    env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind('a07-api-viewer-member', organizationId, viewerId, 'viewer', timestamp),
    env.DB.prepare(`INSERT INTO trial_enrollment
      (organization_id,enrolled_by,status,created_at,updated_at) VALUES (?,?,'enrolled',?,?)`)
      .bind(organizationId, ownerId, timestamp, timestamp),
    env.DB.prepare('INSERT INTO organization_call_quota (organization_id,updated_at) VALUES (?,?)')
      .bind(organizationId, timestamp),
  ]);
});

afterEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id IN (?, ?)').bind(ownerId, viewerId).run();
});

describe('A07 owner call quota API on Miniflare D1', () => {
  it('returns the approved quota values while truthfully keeping calls blocked', async () => {
    const { request } = createFixture();
    const unauthenticated = await request('/api/v1/call-quota', {}, null);
    expect(unauthenticated.status).toBe(401);
    const viewer = await request('/api/v1/call-quota', {}, 'viewer');
    expect(viewer.status).toBe(403);
    const response = await request('/api/v1/call-quota');
    expect(response.status).toBe(200);
    const payload = await response.json();
    expect(payload).toEqual({
      policy: {
        attemptLimit: 1,
        maxCallDurationSeconds: 120,
        maxConcurrentCalls: 1,
        resetMode: 'manual',
        globalSpendCap: { amount_minor: 100000, currency: 'DZD' },
        timezone: 'Africa/Algiers',
        callWindowStart: '07:00',
        callWindowEnd: '18:00',
        automaticRetries: false,
      },
      quota: expect.objectContaining({
        status: 'blocked',
        attemptsUsed: 0,
        attemptsRemaining: 1,
        organizationSpendSettled: { amount_minor: 0, currency: 'DZD' },
        organizationSpendReserved: { amount_minor: 0, currency: 'DZD' },
        blockedReasons: expect.arrayContaining(['CALL_ROUTE_UNAVAILABLE', 'CONSENT_REVIEW_REQUIRED']),
      }),
    });
    expect(payload.quota).not.toHaveProperty('globalBudgetSpent');
    expect(payload.quota).not.toHaveProperty('globalBudgetReserved');
    expect(payload.quota).not.toHaveProperty('globalBudgetRemaining');
  });

  it('lets only the owner edit a hashed, pending-review allowlist without returning a phone number', async () => {
    const { request } = createFixture();
    const destination = '+12025550123';
    const viewerResult = await request('/api/v1/call-quota/destinations', {
      method: 'POST', body: JSON.stringify({ destination }),
    }, 'viewer');
    expect(viewerResult.status).toBe(403);

    const added = await request('/api/v1/call-quota/destinations', {
      method: 'POST', body: JSON.stringify({ destination }),
    });
    expect(added.status).toBe(201);
    const result = await added.json();
    expect(result.destination).toMatchObject({ maskedDestination: '+****0123', status: 'pending_review' });
    expect(JSON.stringify(result)).not.toContain(destination);
    const stored = await env.DB.prepare(`SELECT destination_hash,destination_last_digits,status
      FROM call_destination_allowlist WHERE organization_id = ?`).bind(organizationId).first();
    expect(stored).toEqual({ destination_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      destination_last_digits: '0123', status: 'pending_review' });
    expect(JSON.stringify(stored)).not.toContain(destination);

    const duplicate = await request('/api/v1/call-quota/destinations', {
      method: 'POST', body: JSON.stringify({ destination }),
    });
    expect(duplicate.status).toBe(409);
    const list = await request('/api/v1/call-quota/destinations');
    expect(await list.json()).toEqual({ destinations: [expect.objectContaining({
      id: result.destination.id, maskedDestination: '+****0123', status: 'pending_review',
    })] });
    const removed = await request(`/api/v1/call-quota/destinations/${result.destination.id}`, { method: 'DELETE' });
    expect(await removed.json()).toEqual({ removed: true });
    expect(await (await request('/api/v1/call-quota/destinations')).json()).toEqual({ destinations: [] });
  });

  it('manually resets only the organization allowance and keeps the global spend cap unchanged', async () => {
    const { request } = createFixture();
    const reset = await request('/api/v1/call-quota/reset', { method: 'POST', body: '{}' });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toEqual({ organizationId, resetCount: 1, attemptsRemaining: 1 });
    const audit = await env.DB.prepare(`SELECT action, actor_user_id FROM call_quota_audit
      WHERE organization_id = ?`).bind(organizationId).first();
    expect(audit).toEqual({ action: 'quota.reset', actor_user_id: ownerId });
    const quota = await request('/api/v1/call-quota');
    expect(await quota.json()).toMatchObject({ quota: { attemptsRemaining: 1,
      organizationSpendSettled: { amount_minor: 0, currency: 'DZD' } } });
  });

  it('initializes quota on a fresh post-migration trial enrollment and repairs a missing quota row on read', async () => {
    await env.DB.prepare('DELETE FROM organization_call_quota WHERE organization_id = ?').bind(organizationId).run();
    await env.DB.prepare('DELETE FROM trial_enrollment WHERE organization_id = ?').bind(organizationId).run();
    const { request } = createFixture();
    const enrollment = await request('/api/v1/trial/enroll', { method: 'POST', body: '{}' });
    expect(enrollment.status).toBe(200);
    await expect(env.DB.prepare('SELECT attempts_used,attempt_limit FROM organization_call_quota WHERE organization_id = ?')
      .bind(organizationId).first()).resolves.toEqual({ attempts_used: 0, attempt_limit: 1 });

    await env.DB.prepare('DELETE FROM organization_call_quota WHERE organization_id = ?').bind(organizationId).run();
    const quotaResponse = await request('/api/v1/call-quota');
    expect(quotaResponse.status).toBe(200);
    await expect(env.DB.prepare('SELECT attempts_used,attempt_limit FROM organization_call_quota WHERE organization_id = ?')
      .bind(organizationId).first()).resolves.toEqual({ attempts_used: 0, attempt_limit: 1 });
  });

  it('denies unauthenticated and viewer attempts to reconcile or reset quota', async () => {
    const { request } = createFixture();
    const reconcile = { method: 'POST', body: JSON.stringify({
      attemptId: 'attempt_test_1', disposition: 'dispatched',
      actualCost: { amount_minor: 100, currency: 'DZD' }, source: 'carrier_statement',
    }) };
    const reset = { method: 'POST', body: '{}' };
    expect((await request('/api/v1/call-quota/attempts/reconcile', reconcile, null)).status).toBe(401);
    expect((await request('/api/v1/call-quota/attempts/reconcile', reconcile, 'viewer')).status).toBe(403);
    expect((await request('/api/v1/call-quota/reset', reset, null)).status).toBe(401);
    expect((await request('/api/v1/call-quota/reset', reset, 'viewer')).status).toBe(403);
  });

  it('returns only the active organization’s own spend when the same owner belongs to two organizations', async () => {
    const second = await seedCallQuotaOrganization(env.DB, 'i');
    try {
      await env.DB.prepare(`INSERT INTO member (id,organization_id,user_id,role,created_at)
        VALUES (?,?,?,?,?)`).bind('a07-api-owner-second-member', second.organizationId, ownerId, 'owner', timestamp).run();
      const destination = '+12025550123';
      const firstAdd = await createFixture().request('/api/v1/call-quota/destinations', {
        method: 'POST', body: JSON.stringify({ destination }),
      });
      const secondAdd = await createFixture(second.organizationId).request('/api/v1/call-quota/destinations', {
        method: 'POST', body: JSON.stringify({ destination }),
      });
      expect(firstAdd.status).toBe(201);
      expect(secondAdd.status).toBe(201);
      const firstHash = await env.DB.prepare(`SELECT destination_hash FROM call_destination_allowlist
        WHERE organization_id = ?`).bind(organizationId).first();
      const secondHash = await env.DB.prepare(`SELECT destination_hash FROM call_destination_allowlist
        WHERE organization_id = ?`).bind(second.organizationId).first();
      expect(firstHash.destination_hash).not.toBe(secondHash.destination_hash);

      const repository = createCallQuotaRepository(env.DB);
      const input = reservationInput(second);
      expect((await repository.reserveAttempt(input)).kind).toBe('reserved');
      await repository.markAttemptStatus({ ...second, actorUserId: second.ownerId,
        attemptId: input.id, status: 'dispatched', now: input.now + 1 });
      await expect(repository.reconcileAttempt({
        organizationId: second.organizationId,
        actorUserId: second.ownerId,
        attemptId: input.id,
        disposition: 'dispatched',
        actualMinor: 700,
        source: 'carrier_statement',
        now: input.now + 2,
      })).resolves.toBe('reconciled');

      const firstResponse = await createFixture().request('/api/v1/call-quota');
      const secondResponse = await createFixture(second.organizationId).request('/api/v1/call-quota');
      const firstQuota = (await firstResponse.json()).quota;
      const secondQuota = (await secondResponse.json()).quota;
      expect(firstQuota.organizationSpendSettled).toEqual({ amount_minor: 0, currency: 'DZD' });
      expect(secondQuota.organizationSpendSettled).toEqual({ amount_minor: 700, currency: 'DZD' });
      expect(firstQuota).not.toHaveProperty('globalBudgetSpent');
      expect(firstQuota).not.toHaveProperty('globalBudgetRemaining');
    } finally {
      await env.DB.prepare('DELETE FROM call_attempt_reservation WHERE organization_id = ?').bind(second.organizationId).run();
      await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(second.organizationId).run();
      await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(second.ownerId).run();
      await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0,
        updated_at = ? WHERE id = 'global'`).bind(Date.now()).run();
    }
  });
});
