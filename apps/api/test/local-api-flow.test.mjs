import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createApiApp } from '../src/index.ts';

const origin = 'https://dashboard.example.test';
const migration = await readFile(new URL('../migrations/0001_auth_and_synthetic_orders.sql', import.meta.url), 'utf8');

class LocalD1Statement {
  constructor(statement) { this.statement = statement; this.params = []; }
  bind(...params) { this.params = params; return this; }
  async first(column) {
    const row = this.statement.get(...this.params);
    return column && row ? row[column] ?? null : row ?? null;
  }
  async all() {
    return { success: true, results: this.statement.all(...this.params), meta: { changes: 0 } };
  }
  async run() {
    const result = this.statement.run(...this.params);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } };
  }
  async raw() {
    return this.statement.all(...this.params).map((row) => Object.values(row));
  }
}

class LocalD1 {
  constructor() {
    this.sqlite = new DatabaseSync(':memory:');
    this.sqlite.exec(migration);
  }
  prepare(sql) { return new LocalD1Statement(this.sqlite.prepare(sql)); }
  exec(sql) { return this.sqlite.exec(sql); }
}

function addIdentity(db, { userId, email, orgId, role }) {
  const now = Date.now();
  db.exec(`INSERT INTO user (id,name,email,created_at,updated_at) VALUES ('${userId}','Test User','${email}',${now},${now});`);
  db.exec(`INSERT OR IGNORE INTO organization (id,name,slug,created_at) VALUES ('${orgId}','Workspace ${orgId}','slug-${orgId}',${now});`);
  db.exec(`INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES ('member-${userId}','${orgId}','${userId}','${role}',${now});`);
}

function makeSession(userId, email, orgId, role) {
  return {
    user: { id: userId, name: 'Test User', email },
    session: { id: `session-${userId}`, activeOrganizationId: orgId },
    membershipRole: role,
  };
}

function createFixture() {
  const DB = new LocalD1();
  addIdentity(DB.sqlite, { userId: 'user-a', email: 'a@example.test', orgId: 'org-a', role: 'owner' });
  addIdentity(DB.sqlite, { userId: 'user-b', email: 'b@example.test', orgId: 'org-b', role: 'owner' });
  addIdentity(DB.sqlite, { userId: 'user-manager', email: 'manager@example.test', orgId: 'org-a', role: 'operations_manager' });
  addIdentity(DB.sqlite, { userId: 'user-operator', email: 'operator@example.test', orgId: 'org-a', role: 'operator' });
  addIdentity(DB.sqlite, { userId: 'user-viewer', email: 'viewer@example.test', orgId: 'org-a', role: 'viewer' });
  const activeSessions = new Map([
    ['alice', makeSession('user-a', 'a@example.test', 'org-a', 'owner')],
    ['alice-in-org-b', makeSession('user-a', 'a@example.test', 'org-b', 'owner')],
    ['bob', makeSession('user-b', 'b@example.test', 'org-b', 'owner')],
    ['manager', makeSession('user-manager', 'manager@example.test', 'org-a', 'operations_manager')],
    ['operator', makeSession('user-operator', 'operator@example.test', 'org-a', 'operator')],
    ['viewer', makeSession('user-viewer', 'viewer@example.test', 'org-a', 'member')],
  ]);
  const app = createApiApp(async (_env, headers) => {
    const token = headers.get('cookie')?.match(/(?:^|;\s*)test_session=([^;]+)/)?.[1];
    return token ? activeSessions.get(token) ?? null : null;
  });
  const env = { DB, APP_ORIGIN: origin, BETTER_AUTH_SECRET: 'test-secret-'.padEnd(40, 'x') };
  const request = (path, token, init = {}) => app.request(`${origin}${path}`, {
    ...init,
    headers: {
      ...(init.body ? { 'content-type': 'application/json' } : {}),
      ...(token ? { cookie: `test_session=${token}` } : {}),
      ...(init.method && !['GET', 'HEAD'].includes(init.method) ? { origin } : {}),
      ...init.headers,
    },
  }, env);
  return { app, env, DB, activeSessions, request };
}

test('HTTP routes persist synthetic orders and isolate reads by the authenticated tenant', async () => {
  const { request } = createFixture();
  const created = await request('/api/v1/orders', 'alice', {
    method: 'POST',
    body: JSON.stringify({ reference: 'SYN-A-1', productName: 'Fabricated item', quantity: 2, totalMinor: 4500 }),
  });
  assert.equal(created.status, 201);
  const { order } = await created.json();
  assert.equal(order.reference, 'SYN-A-1');
  assert.equal(order.state, 'NEW');
  assert.equal(order.currency, 'DZD');
  assert.equal(order.totalMinor, 4500);

  const aliceOrders = await request('/api/v1/orders', 'alice');
  assert.equal(aliceOrders.status, 200);
  assert.deepEqual((await aliceOrders.json()).orders.map((row) => row.reference), ['SYN-A-1']);
  const bobOrders = await request('/api/v1/orders', 'bob');
  assert.equal(bobOrders.status, 200);
  assert.deepEqual((await bobOrders.json()).orders, []);
});

test('HTTP routes deny cross-tenant active-session selection and read-only order writes', async () => {
  const { request } = createFixture();
  const crossTenant = await request('/api/v1/orders', 'alice-in-org-b');
  assert.equal(crossTenant.status, 403);
  assert.equal((await crossTenant.json()).error.code, 'FORBIDDEN');

  const roleDenied = await request('/api/v1/orders', 'viewer', {
    method: 'POST',
    body: JSON.stringify({ reference: 'SYN-V-1', productName: 'Fabricated item', quantity: 1, totalMinor: 100 }),
  });
  assert.equal(roleDenied.status, 403);
  assert.equal((await roleDenied.json()).error.code, 'FORBIDDEN');
});

test('HTTP routes enforce PRD merchant roles and mask viewer order fields', async () => {
  const { request } = createFixture();
  const created = await request('/api/v1/orders', 'alice', {
    method: 'POST',
    body: JSON.stringify({ reference: 'SYN-ROLE-1', productName: 'Private synthetic product', quantity: 3, totalMinor: 7500 }),
  });
  assert.equal(created.status, 201);

  const managerCreated = await request('/api/v1/orders', 'manager', {
    method: 'POST',
    body: JSON.stringify({ reference: 'SYN-MANAGER-1', productName: 'Manager synthetic product', quantity: 1, totalMinor: 2500 }),
  });
  assert.equal(managerCreated.status, 201);

  const operatorOrders = await request('/api/v1/orders', 'operator');
  assert.equal(operatorOrders.status, 200);
  assert.deepEqual(await operatorOrders.json(), { orders: [], view: 'assigned', state: 'no_assigned_orders' });

  const viewerOrders = await request('/api/v1/orders', 'viewer');
  assert.equal(viewerOrders.status, 200);
  const viewerPayload = await viewerOrders.json();
  assert.equal(viewerPayload.view, 'masked');
  assert.equal(viewerPayload.orders.length, 2);
  assert.ok(viewerPayload.orders.every((row) => row.reference.startsWith('••••')));
  assert.ok(viewerPayload.orders.every((row) => !('productName' in row) && !('totalMinor' in row) && !('quantity' in row)));
  assert.equal((await request('/api/v1/devices', 'viewer')).status, 403);
  assert.equal((await request('/api/v1/outcomes', 'viewer')).status, 403);
  assert.equal((await request('/api/v1/reviews', 'viewer')).status, 403);
});

test('HTTP routes reject unauthenticated and revoked sessions', async () => {
  const { request, activeSessions } = createFixture();
  const anonymous = await request('/api/v1/orders', null);
  assert.equal(anonymous.status, 401);

  activeSessions.delete('alice');
  const revoked = await request('/api/v1/orders', 'alice');
  assert.equal(revoked.status, 401);
  assert.equal((await revoked.json()).error.code, 'UNAUTHENTICATED');
});

test('malformed OTP addresses do not consume rate-limit or daily email quota under allow-all policy', async () => {
  const { request, env, DB } = createFixture();
  let sentMessages = 0;
  Object.assign(env, {
    EMAIL: { async send() { sentMessages += 1; } },
    AUTH_EMAIL_FROM: 'no-reply@example.test',
    AUTH_EMAIL_ALLOWED_RECIPIENTS: '*',
    AUTH_EMAIL_DAILY_LIMIT: '10',
  });

  const response = await request('/api/auth/email-otp/send-verification-otp', null, {
    method: 'POST',
    headers: { 'cf-connecting-ip': '192.0.2.4' },
    body: JSON.stringify({ email: 'not-an-email', type: 'sign-in' }),
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).error.code, 'INVALID_INPUT');
  assert.equal(DB.sqlite.prepare('SELECT count(*) AS count FROM auth_email_daily_budget').get().count, 0);
  assert.equal(DB.sqlite.prepare('SELECT count(*) AS count FROM auth_rate_limit').get().count, 0);
  assert.equal(sentMessages, 0);
});
