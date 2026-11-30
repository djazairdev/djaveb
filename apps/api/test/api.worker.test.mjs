import { env, exports } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { validateOtpTurnstile } from '../src/services/turnstile.ts';
import { beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';

const insert = (query, ...values) => env.DB.prepare(query).bind(...values);

const clearData = async () => {
  for (const table of [
    'synthetic_order', 'turnstile_replay', 'order_mutation_limit', 'auth_rate_limit',
    'auth_email_daily_budget', 'session', 'member', 'organization', 'user',
  ]) {
    await env.DB.prepare(`DELETE FROM ${table}`).run();
  }
};

const addIdentity = async ({ userId, email, orgId, role }) => {
  const createdAt = Date.now();
  await env.DB.batch([
    insert('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)', userId, 'Test User', email, createdAt, createdAt),
    insert('INSERT OR IGNORE INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)', orgId, `Workspace ${orgId}`, `slug-${orgId}`, createdAt),
    insert('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)', `member-${userId}`, orgId, userId, role, createdAt),
  ]);
};

const makeSession = (userId, email, orgId) => ({
  user: { id: userId, name: 'Test User', email },
  session: { id: `session-${userId}`, activeOrganizationId: orgId },
});

const apiFixture = () => {
  const sessions = new Map([
    ['tenant-a', makeSession('user-a', 'a@example.test', 'org-a')],
    ['tenant-b', makeSession('user-b', 'b@example.test', 'org-b')],
    ['viewer', makeSession('user-viewer', 'viewer@example.test', 'org-a')],
  ]);
  const app = createApiApp(async (_environment, headers) => {
    const token = headers.get('cookie')?.match(/(?:^|;\s*)test_session=([^;]+)/)?.[1];
    return token ? sessions.get(token) ?? null : null;
  });
  const request = (path, token, init = {}) => app.request(`${origin}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { cookie: `test_session=${token}` } : {}),
      ...(init.method && !['GET', 'HEAD'].includes(init.method) ? { origin } : {}),
      ...init.headers,
    },
  }, env);
  return { request, sessions };
};

beforeEach(async () => {
  await clearData();
  await addIdentity({ userId: 'user-a', email: 'a@example.test', orgId: 'org-a', role: 'owner' });
  await addIdentity({ userId: 'user-b', email: 'b@example.test', orgId: 'org-b', role: 'owner' });
  await addIdentity({ userId: 'user-viewer', email: 'viewer@example.test', orgId: 'org-a', role: 'viewer' });
});

describe('API Worker with Miniflare D1', () => {
  it('applies the checked-in migrations to a real D1 binding', async () => {
    const tables = await env.DB.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
    const names = tables.results.map((table) => table.name);
    expect(names).toContain('synthetic_order');
    expect(names).toContain('turnstile_replay');
    expect(names).toContain('order_mutation_limit');
  });

  it('runs the exported Worker health routes in workerd', async () => {
    const response = await exports.default.fetch(new Request('https://api.example.test/health'));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    const apiResponse = await exports.default.fetch(new Request('https://api.example.test/api/health'));
    expect(apiResponse.status).toBe(200);
    expect(await apiResponse.json()).toEqual({ status: 'ok' });
  });

  it('keeps unapproved routes closed and rejects foreign mutation origins before auth', async () => {
    const missing = await exports.default.fetch(new Request('https://api.example.test/'));
    expect(missing.status).toBe(404);

    let resolvedSession = false;
    const app = createApiApp(async () => {
      resolvedSession = true;
      return null;
    });
    const response = await app.request(`${origin}/api/v1/orders`, {
      method: 'POST',
      headers: { origin: 'https://attacker.example', 'content-type': 'application/json' },
      body: JSON.stringify({ reference: 'SYN-ORIGIN', productName: 'Synthetic', quantity: 1, totalMinor: 0 }),
    }, env);
    expect(response.status).toBe(403);
    expect(resolvedSession).toBe(false);
  });

  it('exposes the configured Turnstile site key and sign-in action through the Worker', async () => {
    const response = await exports.default.fetch(new Request(`${origin}/api/v1/turnstile-config`));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ siteKey: 'test-only-site-key', action: 'email_sign_in' });
  });

  it('rejects an invalid OTP token header before reserving email quota or issuing verification', async () => {
    const token = 'invalid-local-test-token';
    const siteverifyFetch = async (input, init) => {
      expect(input).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
      const parameters = new URLSearchParams(init.body);
      expect(parameters.get('response')).toBe(token);
      expect(parameters.get('secret')).toBe(env.TURNSTILE_SECRET_KEY);
      return new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }));
    };
    const app = createApiApp(undefined, siteverifyFetch);
    const response = await app.request(`${origin}/api/auth/email-otp/send-verification-otp`, {
      method: 'POST',
      headers: {
        origin,
        'content-type': 'application/json',
        'cf-turnstile-response': token,
        'cf-connecting-ip': '192.0.2.11',
      },
      body: JSON.stringify({ email: 'founder@example.test', type: 'sign-in' }),
    }, env);
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe('TURNSTILE_INVALID');
    const budgets = await env.DB.prepare('SELECT count(*) AS count FROM auth_email_daily_budget').first();
    const verifications = await env.DB.prepare('SELECT count(*) AS count FROM verification').first();
    expect(budgets.count).toBe(0);
    expect(verifications.count).toBe(0);
  });

  it('fails closed when Siteverify is unavailable without creating quota, OTP, or email delivery records', async () => {
    const app = createApiApp(undefined, async () => new Response('unavailable', { status: 503 }));
    const response = await app.request(`${origin}/api/auth/email-otp/send-verification-otp`, {
      method: 'POST',
      headers: {
        origin,
        'content-type': 'application/json',
        'cf-turnstile-response': 'provider-failure-local-token',
        'cf-connecting-ip': '192.0.2.12',
      },
      body: JSON.stringify({ email: 'founder@example.test', type: 'sign-in' }),
    }, env);
    expect(response.status).toBe(503);
    expect((await response.json()).error.code).toBe('TURNSTILE_UNAVAILABLE');
    const budgets = await env.DB.prepare('SELECT count(*) AS count FROM auth_email_daily_budget').first();
    const verifications = await env.DB.prepare('SELECT count(*) AS count FROM verification').first();
    expect(budgets.count).toBe(0);
    expect(verifications.count).toBe(0);
  });

  it('creates and reads synthetic orders from real local D1 with tenant isolation', async () => {
    const { request } = apiFixture();
    const created = await request('/api/v1/orders', 'tenant-a', {
      method: 'POST',
      body: JSON.stringify({ reference: 'SYN-A-1', productName: 'Synthetic item', quantity: 2, total: { amount_minor: 4500, currency: 'DZD' } }),
    });
    expect(created.status).toBe(201);
    expect((await created.json()).order).toMatchObject({
      reference: 'SYN-A-1',
      total: { amount_minor: 4500, currency: 'DZD' },
    });

    const tenantA = await request('/api/v1/orders', 'tenant-a');
    expect((await tenantA.json()).orders.map((order) => order.reference)).toEqual(['SYN-A-1']);
    const tenantB = await request('/api/v1/orders', 'tenant-b');
    expect((await tenantB.json()).orders).toEqual([]);
    const sameReferenceInOtherTenant = await request('/api/v1/orders', 'tenant-b', {
      method: 'POST',
      body: JSON.stringify({ reference: 'SYN-A-1', productName: 'Other tenant item', quantity: 1, total: { amount_minor: 100, currency: 'DZD' } }),
    });
    expect(sameReferenceInOtherTenant.status).toBe(201);
  });

  it('enforces storage-level synthetic order constraints in D1', async () => {
    const invalid = env.DB.prepare(`INSERT INTO synthetic_order
      (id,organization_id,created_by,reference,product_name,quantity,total_minor,currency,state,created_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(
      'invalid-order', 'org-a', 'user-a', 'SYN-DB-INVALID', 'Synthetic item', 0, 100, 'DZD', 'NEW', Date.now(),
    );
    await expect(invalid.run()).rejects.toThrow();
  });

  it('rejects duplicate tenant references and does not accept tenant IDs or invalid bounds', async () => {
    const { request } = apiFixture();
    const order = { reference: 'SYN-UNIQUE', productName: 'Synthetic item', quantity: 1, total: { amount_minor: 100, currency: 'DZD' } };
    expect((await request('/api/v1/orders', 'tenant-a', { method: 'POST', body: JSON.stringify(order) })).status).toBe(201);
    expect((await request('/api/v1/orders', 'tenant-a', { method: 'POST', body: JSON.stringify(order) })).status).toBe(409);
    expect((await request('/api/v1/orders', 'tenant-a', {
      method: 'POST',
      body: JSON.stringify({ ...order, reference: 'SYN-INVALID', quantity: 0 }),
    })).status).toBe(400);
    expect((await request('/api/v1/orders', 'tenant-a', {
      method: 'POST',
      body: JSON.stringify({ ...order, reference: 'SYN-TENANT', organizationId: 'org-b' }),
    })).status).toBe(400);
  });

  it('denies read-only roles and revoked sessions on HTTP mutation/read routes', async () => {
    const { request, sessions } = apiFixture();
    const denied = await request('/api/v1/orders', 'viewer', {
      method: 'POST',
      body: JSON.stringify({ reference: 'SYN-V-1', productName: 'Synthetic item', quantity: 1, total: { amount_minor: 100, currency: 'DZD' } }),
    });
    expect(denied.status).toBe(403);

    sessions.delete('tenant-a');
    const revoked = await request('/api/v1/orders', 'tenant-a');
    expect(revoked.status).toBe(401);
  });

  it('enforces the D1-backed authenticated order mutation quota under concurrent requests', async () => {
    const { request } = apiFixture();
    const responses = await Promise.all(Array.from({ length: 12 }, (_value, index) => request('/api/v1/orders', 'tenant-a', {
      method: 'POST',
      body: JSON.stringify({
        reference: `SYN-RATE-${index}`,
        productName: 'Synthetic item',
        quantity: 1,
        total: { amount_minor: 100, currency: 'DZD' },
      }),
    })));
    expect(responses.filter((response) => response.status === 201)).toHaveLength(10);
    expect(responses.filter((response) => response.status === 429)).toHaveLength(2);
  });

});

describe('OTP Turnstile verification with D1 replay protection', () => {
  const challengeTime = Date.now();
  const siteverify = (result) => async (_input, _init) => new Response(JSON.stringify(result), { status: 200 });
  const configuration = { DB: env.DB, APP_ORIGIN: origin, TURNSTILE_SECRET_KEY: 'test-only-turnstile-secret' };
  const tokenResult = (overrides = {}) => ({
    success: true,
    hostname: new URL(origin).hostname,
    action: 'email_sign_in',
    challenge_ts: new Date(challengeTime).toISOString(),
    ...overrides,
  });

  it('accepts a fresh matching token once and rejects its replay', async () => {
    const transport = siteverify(tokenResult());
    expect(await validateOtpTurnstile(configuration, 'fresh-token', challengeTime, transport)).toBe('accepted');
    expect(await validateOtpTurnstile(configuration, 'fresh-token', challengeTime, transport)).toBe('invalid');
  });

  it.each([
    ['wrong host', { hostname: 'attacker.example.test' }],
    ['wrong action', { action: 'other_action' }],
    ['expired', { challenge_ts: new Date(challengeTime - 301_000).toISOString() }],
    ['future', { challenge_ts: new Date(challengeTime + 31_000).toISOString() }],
  ])('rejects a token with %s', async (_reason, overrides) => {
    expect(await validateOtpTurnstile(configuration, crypto.randomUUID(), challengeTime, siteverify(tokenResult(overrides)))).toBe('invalid');
  });

  it('fails closed for provider and network errors', async () => {
    const providerError = async () => new Response('unavailable', { status: 503 });
    const networkError = async () => { throw new Error('network failure'); };
    expect(await validateOtpTurnstile(configuration, 'provider-error', challengeTime, providerError)).toBe('unavailable');
    expect(await validateOtpTurnstile(configuration, 'network-error', challengeTime, networkError)).toBe('unavailable');
  });

  it('fails closed when site verification secrets or the canonical origin are absent', async () => {
    const send = async () => { throw new Error('must not call Siteverify'); };
    expect(await validateOtpTurnstile({ DB: env.DB, APP_ORIGIN: origin }, 'missing-secret', challengeTime, send)).toBe('unavailable');
    expect(await validateOtpTurnstile({ DB: env.DB, TURNSTILE_SECRET_KEY: 'test-secret' }, 'missing-origin', challengeTime, send)).toBe('unavailable');
  });
});
