import { env } from 'cloudflare:workers';
import { createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import { createApiApp } from '../src/index.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';
const organizationId = 'a08-run-org';
const ownerId = 'a08-run-owner';
const timestamp = 1_730_000_000_000;
const session = { user: { id: ownerId, name: 'Run Owner', email: 'run-owner@example.test' },
  session: { id: 'a08-run-session', activeOrganizationId: organizationId } };

const createFixture = () => {
  const app = createApiApp(async (_environment, headers) =>
    headers.get('cookie') === 'test_session=owner' ? session : null);
  const request = (path, init = {}, authenticated = true) => {
    const headers = new Headers(init.headers);
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    if (authenticated) headers.set('cookie', 'test_session=owner');
    headers.set('cf-connecting-ip', '192.0.2.92');
    if (init.method && !['GET', 'HEAD'].includes(init.method)) headers.set('origin', origin);
    return app.request(`${origin}${path}`, { ...init, headers }, env);
  };
  return { request };
};

const createRun = (runId, status = 'created') => ({
  organizationId,
  runId,
  snapshot: {
    runId,
    workflowId: 'order-confirmation',
    workflowVersion: 1,
    status,
    stateTransitions: status === 'created' ? ['created'] : ['created', 'validated', 'running'],
    steps: [],
  },
  updatedAt: timestamp,
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId).run();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'Run Owner', 'run-owner@example.test', timestamp, timestamp),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'Run Workspace', 'a08-run-workspace', timestamp),
    env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind('a08-run-membership', organizationId, ownerId, 'owner', timestamp),
  ]);
});

afterEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId).run();
});

describe('A07a and A08 workflow APIs on Miniflare D1', () => {
  it('denies run creation before durable or outbox writes while authorization and quota decisions are unavailable', async () => {
    const { request } = createFixture();
    const response = await request('/api/v1/workflow-runs', {
      method: 'POST',
      body: JSON.stringify({
        workflowId: 'order-confirmation', workflowVersion: 1,
        input: { orderReference: 'TEST-1', item: 'Sample item', amount: { amount_minor: 100, currency: 'DZD' },
          quantity: 1, deliveryArea: 'Demo only' },
      }),
    });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ authorization: { authorized: false },
      quota: { status: 'unavailable', availableUnits: 0 } });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_run WHERE organization_id = ?')
      .bind(organizationId).first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_outbox WHERE organization_id = ?')
      .bind(organizationId).first()).resolves.toEqual({ count: 0 });
  });

  it('validates typed input and requires the owner session before evaluating authorization', async () => {
    const { request } = createFixture();
    const invalid = await request('/api/v1/workflow-runs', { method: 'POST', body: '{}' });
    expect(invalid.status).toBe(400);
    const unauthenticated = await request('/api/v1/workflow-runs', { method: 'POST', body: '{}' }, false);
    expect(unauthenticated.status).toBe(401);
  });

  it('returns only tenant-owned actual run history and maps persisted state through the W10a schema', async () => {
    const { request } = createFixture();
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(createRun('a08-run-created'));
    const history = await request('/api/v1/workflow-runs?limit=10&offset=0');
    expect(history.status).toBe(200);
    expect(await history.json()).toEqual({ runs: [{ schemaVersion: 1, runId: 'a08-run-created',
      workflowId: 'order-confirmation', workflowVersion: 1, status: 'created' }] });
    const detail = await request('/api/v1/workflow-runs/a08-run-created');
    expect(detail.status).toBe(200);
    const otherTenant = await request('/api/v1/workflow-runs/not-owned-run');
    expect(otherTenant.status).toBe(404);
  });

  it('uses the W11 event privacy gate and versioned append for cancellation', async () => {
    const { request } = createFixture();
    await createWorkflowPersistenceRepository(env.DB).create(createRun('a08-run-running'));
    const cancelled = await request('/api/v1/workflow-runs/a08-run-running/cancel', {
      method: 'POST', headers: { 'idempotency-key': 'cancel-request-1', 'if-match': '1' }, body: '{}',
    });
    expect(cancelled.status).toBe(200);
    expect(await cancelled.json()).toMatchObject({ run: { status: 'cancelled' } });
    const replay = await request('/api/v1/workflow-runs/a08-run-running/cancel', {
      method: 'POST', headers: { 'idempotency-key': 'cancel-request-1', 'if-match': '1' }, body: '{}',
    });
    expect({ status: replay.status, body: await replay.json() }).toEqual({
      status: 200,
      body: { run: expect.objectContaining({ status: 'cancelled' }) },
    });
    await expect(env.DB.prepare(`SELECT COUNT(*) AS count FROM workflow_run_event
      WHERE organization_id = ? AND run_id = ?`).bind(organizationId, 'a08-run-running').first())
      .resolves.toEqual({ count: 1 });
  });

  it('refuses stored run or step rows that bypassed the API voice-data privacy gate', async () => {
    const { request } = createFixture();
    await createWorkflowPersistenceRepository(env.DB).create(createRun('a08-run-unsafe'));
    const unsafeSnapshot = {
      runId: 'a08-run-unsafe', workflowId: 'order-confirmation', workflowVersion: 1,
      status: 'created', stateTransitions: ['created'],
      steps: [{ nodeId: 'call', nodeType: 'voice.call', status: 'succeeded', output: { transcript: 'private' } }],
    };
    await env.DB.prepare('UPDATE workflow_run SET snapshot_json = ? WHERE organization_id = ? AND id = ?')
      .bind(JSON.stringify(unsafeSnapshot), organizationId, 'a08-run-unsafe').run();
    const response = await request('/api/v1/workflow-runs/a08-run-unsafe');
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('private');
  });

  it('does not expose transcript-bearing stored results through workflow history', async () => {
    const { request } = createFixture();
    await createWorkflowPersistenceRepository(env.DB).create(createRun('a08-history-unsafe'));
    const unsafeSnapshot = {
      runId: 'a08-history-unsafe', workflowId: 'order-confirmation', workflowVersion: 1,
      status: 'succeeded', stateTransitions: ['created', 'validated', 'running', 'succeeded'],
      steps: [], result: { transcript: 'private-history-result' },
    };
    await env.DB.prepare(`UPDATE workflow_run SET status = 'succeeded', snapshot_json = ?
      WHERE organization_id = ? AND id = ?`)
      .bind(JSON.stringify(unsafeSnapshot), organizationId, 'a08-history-unsafe').run();
    const response = await request('/api/v1/workflow-runs');
    expect(response.status).toBe(500);
    expect(JSON.stringify(await response.json())).not.toContain('private-history-result');
  });
});
