import { env } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';
const organizationA = 'pairing-lifetime-org-a';
const organizationB = 'pairing-lifetime-org-b';
const ownerA = 'pairing-lifetime-owner-a';
const ownerB = 'pairing-lifetime-owner-b';
const ownerAAlternate = 'pairing-lifetime-owner-a2';
const timestamp = 1_730_000_000_000;
const defaultLifetimeMs = 10 * 60_000;
const stagingLifetimeSeconds = 2_592_000;
const stagingLifetimeMs = stagingLifetimeSeconds * 1000;
const customCodes = {
  active: 'a'.repeat(51),
  expired: 'b'.repeat(51),
  consumed: 'c'.repeat(51),
  otherTenant: 'd'.repeat(51),
};

const identities = [
  { id: ownerA, organizationId: organizationA, token: 'owner-a', role: 'owner' },
  { id: ownerAAlternate, organizationId: organizationA, token: 'owner-a2', role: 'owner' },
  { id: ownerB, organizationId: organizationB, token: 'owner-b', role: 'owner' },
];

const tokenDigest = async (token) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const clearIdentityData = async () => {
  await env.DB.prepare('DELETE FROM auth_rate_limit').run();
  await env.DB.prepare('DELETE FROM organization WHERE id IN (?, ?)').bind(organizationA, organizationB).run();
  await env.DB.prepare('DELETE FROM user WHERE id IN (?, ?, ?)').bind(ownerA, ownerB, ownerAAlternate).run();
};

const insertIdentity = async () => {
  const statements = [];
  for (const identity of identities) {
    statements.push(env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(identity.id, 'Pairing Lifetime Owner', `${identity.token}@example.test`, timestamp, timestamp));
    statements.push(env.DB.prepare('INSERT OR IGNORE INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(identity.organizationId, `Workspace ${identity.organizationId}`, `slug-${identity.organizationId}`, timestamp));
    statements.push(env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind(`member-${identity.id}`, identity.organizationId, identity.id, identity.role, timestamp));
  }
  await env.DB.batch(statements);
};

const createFixture = () => {
  const sessions = new Map(identities.map((identity) => [identity.token, {
    user: { id: identity.id, name: 'Pairing Lifetime Owner', email: `${identity.token}@example.test` },
    session: { id: `session-${identity.id}`, activeOrganizationId: identity.organizationId },
  }]));
  const app = createApiApp(async (_environment, headers) => {
    const token = headers.get('cookie')?.match(/(?:^|;\s*)test_session=([^;]+)/)?.[1];
    return token ? sessions.get(token) ?? null : null;
  });
  const request = (path, token, payload = {}, bindings = env) => app.request(`${origin}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin,
      cookie: `test_session=${token}`,
      'cf-connecting-ip': '192.0.2.91',
    },
    body: JSON.stringify(payload),
  }, bindings);
  return { request };
};

const stagingBindings = () => ({
  ...env,
  DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS: stagingLifetimeSeconds,
  STAGING_CUSTOM_PAIRING_CODE_ENABLED: true,
});

const insertCustomCode = async ({ code, organizationId, issuedBy, expiresAt, consumedAt = null }) => {
  await env.DB.prepare(`INSERT INTO device_pairing_token
    (token_hash, organization_id, issued_by, expires_at, consumed_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`)
    .bind(await tokenDigest(code), organizationId, issuedBy, expiresAt, consumedAt, timestamp).run();
};

beforeEach(async () => {
  await clearIdentityData();
  await insertIdentity();
});

afterEach(async () => {
  await clearIdentityData();
});

describe('staging-only device pairing token lifetime and operator codes', () => {
  it('uses the staging 30-day numeric binding, defaults to 10 minutes elsewhere, and rejects invalid values', async () => {
    const { request } = createFixture();
    expect(env.DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS).toBeUndefined();

    const defaultStartedAt = Date.now();
    const defaultResponse = await request('/api/v1/devices/pairing-tokens', 'owner-a');
    expect(defaultResponse.status).toBe(201);
    const defaultPayload = await defaultResponse.json();
    expect(defaultPayload.expiresAt).toBeGreaterThanOrEqual(defaultStartedAt + defaultLifetimeMs);
    expect(defaultPayload.expiresAt).toBeLessThanOrEqual(Date.now() + defaultLifetimeMs);

    const stagingStartedAt = Date.now();
    const stagingResponse = await request('/api/v1/devices/pairing-tokens', 'owner-a', {}, {
      ...env,
      DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS: stagingLifetimeSeconds,
    });
    expect(stagingResponse.status).toBe(201);
    const stagingPayload = await stagingResponse.json();
    expect(stagingPayload.expiresAt).toBeGreaterThanOrEqual(stagingStartedAt + stagingLifetimeMs);
    expect(stagingPayload.expiresAt).toBeLessThanOrEqual(Date.now() + stagingLifetimeMs);

    for (const configuredSeconds of [599, 2_592_001, 600.5, Number.NaN]) {
      const invalidResponse = await request('/api/v1/devices/pairing-tokens', 'owner-a', {}, {
        ...env,
        DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS: configuredSeconds,
      });
      expect(invalidResponse.status).toBe(503);
      expect((await invalidResponse.json()).error.code).toBe('PAIRING_UNAVAILABLE');
    }

    await expect(env.DB.prepare('SELECT count(*) AS count FROM device_pairing_token WHERE organization_id = ?')
      .bind(organizationA).first()).resolves.toEqual({ count: 2 });
  });

  it('issues a staging custom code hash-only and makes same-owner retries idempotent without extending expiry', async () => {
    const { request } = createFixture();
    const bindings = stagingBindings();
    const first = await request('/api/v1/devices/pairing-tokens', 'owner-a', {
      operatorPairingCode: customCodes.active,
    }, bindings);
    const firstText = await first.text();
    expect(first.status).toBe(201);
    const firstPayload = JSON.parse(firstText);
    expect(firstPayload).toMatchObject({ registration: 'created' });
    expect(firstPayload.expiresAt).toBeGreaterThanOrEqual(Date.now() + stagingLifetimeMs - 1000);
    expect(firstText).not.toContain(customCodes.active);

    const stored = await env.DB.prepare(`SELECT token_hash, organization_id, issued_by, expires_at, consumed_at
      FROM device_pairing_token WHERE organization_id = ?`).bind(organizationA).first();
    expect(stored.token_hash).toBe(await tokenDigest(customCodes.active));
    expect(JSON.stringify(stored)).not.toContain(customCodes.active);
    expect(stored.issued_by).toBe(ownerA);
    expect(stored.consumed_at).toBeNull();

    const repeated = await request('/api/v1/devices/pairing-tokens', 'owner-a', {
      operatorPairingCode: customCodes.active,
    }, bindings);
    expect(repeated.status).toBe(201);
    expect(await repeated.json()).toEqual({ expiresAt: firstPayload.expiresAt, registration: 'existing' });
    await expect(env.DB.prepare('SELECT count(*) AS count FROM device_pairing_token WHERE token_hash = ?')
      .bind(stored.token_hash).first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare("SELECT count(*) AS count FROM audit_event WHERE action = 'device.pairing_token_issued'")
      .first()).resolves.toEqual({ count: 1 });
  });

  it('rejects custom codes unless both staging-only bindings are enabled', async () => {
    const { request } = createFixture();
    const payload = { operatorPairingCode: customCodes.active };
    const disabled = await request('/api/v1/devices/pairing-tokens', 'owner-a', payload);
    expect(disabled.status).toBe(403);
    expect((await disabled.json()).error.code).toBe('CUSTOM_PAIRING_CODE_STAGING_ONLY');

    const missingLifetime = await request('/api/v1/devices/pairing-tokens', 'owner-a', payload, {
      ...env,
      STAGING_CUSTOM_PAIRING_CODE_ENABLED: true,
    });
    expect(missingLifetime.status).toBe(403);

    const missingFlag = await request('/api/v1/devices/pairing-tokens', 'owner-a', payload, {
      ...env,
      DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS: stagingLifetimeSeconds,
    });
    expect(missingFlag.status).toBe(403);
    await expect(env.DB.prepare('SELECT count(*) AS count FROM device_pairing_token').first()).resolves.toEqual({ count: 0 });
  });

  it('rejects expired, consumed, other-owner, and cross-tenant duplicate codes with a generic conflict', async () => {
    const { request } = createFixture();
    const bindings = stagingBindings();
    await insertCustomCode({
      code: customCodes.expired,
      organizationId: organizationA,
      issuedBy: ownerA,
      expiresAt: Date.now() - 1,
    });
    await insertCustomCode({
      code: customCodes.consumed,
      organizationId: organizationA,
      issuedBy: ownerA,
      expiresAt: Date.now() + stagingLifetimeMs,
      consumedAt: Date.now(),
    });
    await insertCustomCode({
      code: customCodes.active,
      organizationId: organizationA,
      issuedBy: ownerA,
      expiresAt: Date.now() + stagingLifetimeMs,
    });
    await insertCustomCode({
      code: customCodes.otherTenant,
      organizationId: organizationB,
      issuedBy: ownerB,
      expiresAt: Date.now() + stagingLifetimeMs,
    });

    for (const [token, code] of [
      ['owner-a', customCodes.expired],
      ['owner-a', customCodes.consumed],
      ['owner-a2', customCodes.active],
      ['owner-a', customCodes.otherTenant],
    ]) {
      const response = await request('/api/v1/devices/pairing-tokens', token, { operatorPairingCode: code }, bindings);
      expect(response.status).toBe(409);
      const responseText = await response.text();
      expect(JSON.parse(responseText).error.code).toBe('PAIRING_CODE_CONFLICT');
      expect(responseText).not.toContain(code);
    }
    await expect(env.DB.prepare('SELECT count(*) AS count FROM device_pairing_token').first()).resolves.toEqual({ count: 4 });
  });

  it('consumes a custom code exactly once during device enrollment and then rejects re-issuance', async () => {
    const { request } = createFixture();
    const bindings = stagingBindings();
    const issued = await request('/api/v1/devices/pairing-tokens', 'owner-a', {
      operatorPairingCode: customCodes.consumed,
    }, bindings);
    expect(issued.status).toBe(201);

    const enrolled = await request('/api/v1/devices/enroll', 'owner-a', {
      pairingToken: customCodes.consumed,
      displayName: 'Test Android',
    }, bindings);
    expect(enrolled.status).toBe(201);
    const enrollmentText = await enrolled.text();
    expect(enrollmentText).not.toContain(customCodes.consumed);
    const stored = await env.DB.prepare('SELECT consumed_at FROM device_pairing_token WHERE token_hash = ?')
      .bind(await tokenDigest(customCodes.consumed)).first();
    expect(stored.consumed_at).not.toBeNull();

    const repeated = await request('/api/v1/devices/pairing-tokens', 'owner-a', {
      operatorPairingCode: customCodes.consumed,
    }, bindings);
    expect(repeated.status).toBe(409);
    expect((await repeated.json()).error.code).toBe('PAIRING_CODE_CONFLICT');
  });
});
