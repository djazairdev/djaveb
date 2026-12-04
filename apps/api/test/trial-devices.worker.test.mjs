import { env } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { authenticateDeviceCredential } from '../src/services/trial-device-service.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';
const organizationA = 'identity-org-a';
const organizationB = 'identity-org-b';
const ownerA = 'identity-owner-a';
const ownerB = 'identity-owner-b';
const viewerA = 'identity-viewer-a';
const managerA = 'identity-manager-a';
const timestamp = 1_730_000_000_000;

const makeSession = (userId, email, organizationId) => ({
  user: { id: userId, name: 'Device Test Owner', email },
  session: { id: `session-${userId}`, activeOrganizationId: organizationId },
});

const insertIdentity = async ({ userId, email, organizationId, role }) => {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(userId, 'Device Test Owner', email, timestamp, timestamp),
    env.DB.prepare('INSERT OR IGNORE INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, `Workspace ${organizationId}`, `slug-${organizationId}`, timestamp),
    env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind(`member-${userId}`, organizationId, userId, role, timestamp),
  ]);
};

const createFixture = () => {
  const sessions = new Map([
    ['owner-a', makeSession(ownerA, 'owner-a@example.test', organizationA)],
    ['owner-b', makeSession(ownerB, 'owner-b@example.test', organizationB)],
    ['viewer-a', makeSession(viewerA, 'viewer-a@example.test', organizationA)],
    ['manager-a', makeSession(managerA, 'manager-a@example.test', organizationA)],
  ]);
  const app = createApiApp(async (_environment, headers) => {
    const token = headers.get('cookie')?.match(/(?:^|;\s*)test_session=([^;]+)/)?.[1];
    return token ? sessions.get(token) ?? null : null;
  });
  const request = (path, token, init = {}, includeOrigin = true) => {
    const headers = new Headers(init.headers);
    if (init.body !== undefined && !headers.has('content-type')) headers.set('content-type', 'application/json');
    if (token) headers.set('cookie', `test_session=${token}`);
    headers.set('cf-connecting-ip', '192.0.2.91');
    if (includeOrigin && init.method && !['GET', 'HEAD'].includes(init.method)) headers.set('origin', origin);
    return app.request(`${origin}${path}`, { ...init, headers }, env);
  };
  return { app, request, sessions };
};

const clearIdentityData = async () => {
  await env.DB.prepare('DELETE FROM auth_rate_limit').run();
  await env.DB.prepare('DELETE FROM organization WHERE id IN (?, ?)').bind(organizationA, organizationB).run();
  await env.DB.prepare('DELETE FROM user WHERE id IN (?, ?, ?, ?)').bind(ownerA, ownerB, viewerA, managerA).run();
  await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
    .bind(Date.now()).run();
};

const tokenDigest = async (token) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const enrollInput = (pairingToken, displayName = 'Test Android') => ({
  pairingToken,
  displayName,
  model: 'Test model',
  osBuild: 'Android test build',
  appVersion: '0.1.0',
});

beforeEach(async () => {
  await clearIdentityData();
  await insertIdentity({ userId: ownerA, email: 'owner-a@example.test', organizationId: organizationA, role: 'owner' });
  await insertIdentity({ userId: ownerB, email: 'owner-b@example.test', organizationId: organizationB, role: 'owner' });
  await insertIdentity({ userId: viewerA, email: 'viewer-a@example.test', organizationId: organizationA, role: 'viewer' });
  await insertIdentity({ userId: managerA, email: 'manager-a@example.test', organizationId: organizationA, role: 'operations_manager' });
});

afterEach(async () => {
  await clearIdentityData();
});

describe('A02 and A04 trial/device identity on Miniflare D1', () => {
  it('applies the additive tables without duplicating W11 workflow persistence tables', async () => {
    const names = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results
      .map(({ name }) => name);
    expect(names).toContain('trial_enrollment');
    expect(names).toContain('device_pairing_token');
    expect(names).toContain('device');
    expect(names).toContain('audit_event');
    expect(names).toContain('workflow_run');
    expect(names).toContain('workflow_run_step');
    expect(names).toContain('workflow_run_event');
  });

  it('enrolls one pending trial per organization without inventing a call allowance', async () => {
    const { request } = createFixture();
    const first = await request('/api/v1/trial/enroll', 'owner-a', { method: 'POST', body: '{}' });
    const firstPayload = await first.json();
    expect(first.status).toBe(200);
    expect(firstPayload.enrollment).toMatchObject({
      organizationId: organizationA,
      enrolledBy: ownerA,
      status: 'enrolled',
      allowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
    });
    expect(JSON.stringify(firstPayload)).not.toMatch(/remainingCalls|callLimit|expiresAt/);

    const repeated = await request('/api/v1/trial/enroll', 'owner-a', { method: 'POST', body: '{}' });
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toEqual(firstPayload);
    const otherTenant = await request('/api/v1/trial', 'owner-b');
    expect(await otherTenant.json()).toEqual({ enrollment: null });
    await expect(env.DB.prepare('SELECT count(*) AS count FROM trial_enrollment').first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare("SELECT count(*) AS count FROM audit_event WHERE action = 'trial.enrolled'").first())
      .resolves.toEqual({ count: 1 });
  });

  it('issues a 10-minute hashed pairing token by default, atomically enrolls one device and rotates/revokes its scoped credential', async () => {
    const { request } = createFixture();
    const issued = await request('/api/v1/devices/pairing-tokens', 'owner-a', { method: 'POST', body: '{}' });
    const issuedPayload = await issued.json();
    expect(issued.status).toBe(201);
    expect(issuedPayload.expiresAt - Date.now()).toBeGreaterThan(9 * 60_000);
    expect(issuedPayload.expiresAt - Date.now()).toBeLessThanOrEqual(10 * 60_000);

    const storedPairing = await env.DB.prepare(`SELECT token_hash, consumed_at FROM device_pairing_token
      WHERE organization_id = ?`).bind(organizationA).first();
    expect(storedPairing.token_hash).toBe(await tokenDigest(issuedPayload.pairingToken));
    expect(storedPairing.consumed_at).toBeNull();

    const enrolled = await request('/api/v1/devices/enroll', 'owner-a', {
      method: 'POST', body: JSON.stringify(enrollInput(issuedPayload.pairingToken)),
    });
    const enrolledPayload = await enrolled.json();
    expect(enrolled.status).toBe(201);
    expect(enrolledPayload.device).toMatchObject({
      displayName: 'Test Android',
      state: 'paired',
      capabilityStatus: 'unknown',
      lastSeenAt: null,
      revokedAt: null,
    });
    expect(enrolledPayload.deviceToken).not.toBe(issuedPayload.pairingToken);
    const storedDevice = await env.DB.prepare(`SELECT credential_hash FROM device
      WHERE organization_id = ? AND id = ?`).bind(organizationA, enrolledPayload.device.id).first();
    expect(storedDevice.credential_hash).toBe(await tokenDigest(enrolledPayload.deviceToken));
    expect(storedDevice.credential_hash).not.toBe(enrolledPayload.deviceToken);
    await expect(env.DB.prepare('SELECT consumed_at FROM device_pairing_token WHERE token_hash = ?')
      .bind(storedPairing.token_hash).first()).resolves.toMatchObject({ consumed_at: expect.any(Number) });

    const listed = await request('/api/v1/devices', 'owner-a');
    expect(listed.status).toBe(200);
    const listedPayload = await listed.json();
    expect(listedPayload).toEqual({ devices: [enrolledPayload.device] });
    expect(JSON.stringify(listedPayload)).not.toContain(enrolledPayload.deviceToken);

    const replay = await request('/api/v1/devices/enroll', 'owner-a', {
      method: 'POST', body: JSON.stringify(enrollInput(issuedPayload.pairingToken)),
    });
    expect(replay.status).toBe(409);
    expect((await replay.json()).error.code).toBe('PAIRING_TOKEN_INVALID');
    await expect(env.DB.prepare('SELECT count(*) AS count FROM device WHERE organization_id = ?').bind(organizationA).first())
      .resolves.toEqual({ count: 1 });

    const rotated = await request(`/api/v1/devices/${enrolledPayload.device.id}/rotate-credential`, 'owner-a', {
      method: 'POST', body: '{}',
    });
    const rotatedPayload = await rotated.json();
    expect(rotated.status).toBe(200);
    expect(rotatedPayload.deviceToken).not.toBe(enrolledPayload.deviceToken);
    expect(rotatedPayload).not.toHaveProperty('credentialHash');
    await expect(authenticateDeviceCredential(env.DB, enrolledPayload.deviceToken)).resolves.toBeNull();
    await expect(authenticateDeviceCredential(env.DB, rotatedPayload.deviceToken)).resolves.toMatchObject({
      organizationId: organizationA,
      deviceId: enrolledPayload.device.id,
      credentialHash: expect.any(String),
    });
    const rotatedHash = await env.DB.prepare('SELECT credential_hash FROM device WHERE organization_id = ? AND id = ?')
      .bind(organizationA, enrolledPayload.device.id).first();
    expect(rotatedHash.credential_hash).toBe(await tokenDigest(rotatedPayload.deviceToken));

    const revoked = await request(`/api/v1/devices/${enrolledPayload.device.id}/revoke`, 'owner-a', {
      method: 'POST', body: '{}',
    });
    const revokedPayload = await revoked.json();
    expect(revoked.status).toBe(200);
    expect(revokedPayload.device).toMatchObject({ state: 'revoked', capabilityStatus: 'unknown' });
    expect(revokedPayload.device.revokedAt).toEqual(expect.any(Number));
    const repeatedRevoke = await request(`/api/v1/devices/${enrolledPayload.device.id}/revoke`, 'owner-a', {
      method: 'POST', body: '{}',
    });
    expect(repeatedRevoke.status).toBe(200);
    expect(await repeatedRevoke.json()).toEqual(revokedPayload);
    const rotateRevoked = await request(`/api/v1/devices/${enrolledPayload.device.id}/rotate-credential`, 'owner-a', {
      method: 'POST', body: '{}',
    });
    expect(rotateRevoked.status).toBe(409);
    expect((await rotateRevoked.json()).error.code).toBe('DEVICE_REVOKED');
    await expect(env.DB.prepare('SELECT count(*) AS count FROM audit_event WHERE organization_id = ?')
      .bind(organizationA).first()).resolves.toEqual({ count: 4 });
  });

  it('keeps pairing tokens tenant-scoped and consumes them once through the device credential flow', async () => {
    const { request } = createFixture();
    const issued = await request('/api/v1/devices/pairing-tokens', 'owner-a', { method: 'POST', body: '{}' });
    const pairingToken = (await issued.json()).pairingToken;

    const crossTenant = await request('/api/v1/devices/enroll', 'owner-b', {
      method: 'POST', body: JSON.stringify(enrollInput(pairingToken)),
    });
    expect(crossTenant.status).toBe(409);
    expect((await crossTenant.json()).error.code).toBe('PAIRING_TOKEN_INVALID');
    const stillUnused = await env.DB.prepare('SELECT consumed_at FROM device_pairing_token WHERE token_hash = ?')
      .bind(await tokenDigest(pairingToken)).first();
    expect(stillUnused.consumed_at).toBeNull();

    const competingEnrollments = await Promise.all(Array.from({ length: 2 }, () => request('/api/v1/devices/enroll', null, {
      method: 'POST', body: JSON.stringify(enrollInput(pairingToken)),
    })));
    expect(competingEnrollments.map((response) => response.status).sort()).toEqual([201, 409]);
    const enrolled = competingEnrollments.find((response) => response.status === 201);
    expect(enrolled).toBeDefined();
    const enrolledPayload = await enrolled.json();

    const viewerPair = await request('/api/v1/devices/pairing-tokens', 'viewer-a', { method: 'POST', body: '{}' });
    expect(viewerPair.status).toBe(403);
    const foreignDevice = await request(`/api/v1/devices/${enrolledPayload.device.id}`, 'owner-b');
    expect(foreignDevice.status).toBe(404);
    await expect(env.DB.prepare('SELECT count(*) AS count FROM device WHERE organization_id = ?').bind(organizationB).first())
      .resolves.toEqual({ count: 0 });
  });

  it('rejects expired tokens, malformed inputs, oversized bodies and foreign origins before changing state', async () => {
    const { request, sessions } = createFixture();
    const issued = await request('/api/v1/devices/pairing-tokens', 'owner-a', { method: 'POST', body: '{}' });
    const pairingToken = (await issued.json()).pairingToken;
    await env.DB.prepare('UPDATE device_pairing_token SET created_at = ?, expires_at = ? WHERE token_hash = ?')
      .bind(Date.now() - 2_000, Date.now() - 1, await tokenDigest(pairingToken)).run();
    const expired = await request('/api/v1/devices/enroll', 'owner-a', {
      method: 'POST', body: JSON.stringify(enrollInput(pairingToken)),
    });
    expect(expired.status).toBe(409);
    expect((await env.DB.prepare('SELECT consumed_at FROM device_pairing_token WHERE token_hash = ?')
      .bind(await tokenDigest(pairingToken)).first()).consumed_at).toBeNull();

    const invalidJson = await request('/api/v1/trial/enroll', 'owner-a', { method: 'POST', body: '{invalid' });
    expect(invalidJson.status).toBe(400);
    const invalidSchema = await request('/api/v1/trial/enroll', 'owner-a', {
      method: 'POST', body: JSON.stringify({ organizationId: organizationB }),
    });
    expect(invalidSchema.status).toBe(400);
    const oversized = await request('/api/v1/trial/enroll', 'owner-a', {
      method: 'POST', body: JSON.stringify({ padding: 'x'.repeat(65_536) }),
    });
    expect(oversized.status).toBe(413);
    expect((await oversized.json()).error.code).toBe('PAYLOAD_TOO_LARGE');

    let sessionResolved = false;
    const originGuardApp = createApiApp(async (_environment, headers) => {
      sessionResolved = true;
      const token = headers.get('cookie')?.match(/test_session=([^;]+)/)?.[1];
      return token ? sessions.get(token) ?? null : null;
    });
    const wrongOrigin = await originGuardApp.request(`${origin}/api/v1/trial/enroll`, {
      method: 'POST',
      headers: { origin: 'https://attacker.example', 'content-type': 'application/json', cookie: 'test_session=owner-a' },
      body: '{}',
    }, env);
    expect(wrongOrigin.status).toBe(403);
    expect(sessionResolved).toBe(false);
    await expect(env.DB.prepare('SELECT count(*) AS count FROM trial_enrollment').first()).resolves.toEqual({ count: 0 });
  });

  it('supports originless native session mutations while preserving session authorization and rate limits', async () => {
    const { request } = createFixture();
    const nativeRequest = await request('/api/v1/trial/enroll', 'owner-a', { method: 'POST', body: '{}' }, false);
    expect(nativeRequest.status).toBe(200);
    const unauthenticated = await request('/api/v1/trial/enroll', null, {
      method: 'POST', body: '{}',
    }, false);
    expect(unauthenticated.status).toBe(401);

    await env.DB.prepare('DELETE FROM auth_rate_limit').run();
    const invalidRequests = await Promise.all(Array.from({ length: 10 }, () => request(
      '/api/v1/trial/enroll', 'owner-a', { method: 'POST', body: JSON.stringify({ extra: true }) }, false,
    )));
    expect(invalidRequests.every((response) => response.status === 400)).toBe(true);
    const limited = await request('/api/v1/trial/enroll', 'owner-a', { method: 'POST', body: '{}' }, false);
    expect(limited.status).toBe(429);
    expect((await limited.json()).error.code).toBe('RATE_LIMITED');
    await expect(env.DB.prepare('SELECT count(*) AS count FROM trial_enrollment').first()).resolves.toEqual({ count: 1 });
  });
});
