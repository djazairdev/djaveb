import { env } from 'cloudflare:workers';
import { findWorkflowSyntheticOrder, insertSyntheticOrder, mutateWorkflowSyntheticOrderState } from '@djaveb/db/repositories';
import { beforeEach, describe, expect, it } from 'vitest';

const tenantIds = ['w09-org-a', 'w09-org-b'];

const addTenant = async (organizationId) => {
  const suffix = organizationId.slice(-1);
  const userId = `w09-user-${suffix}`;
  const createdAt = 1_730_000_000_000;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(userId, 'Workflow Test User', `${userId}@example.test`, createdAt, createdAt),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'Workflow Test Organization', `${organizationId}-slug`, createdAt),
  ]);
};

const createOrder = async (organizationId, orderId = `${organizationId}-order`) => {
  const createdAt = 1_730_000_000_000;
  const suffix = organizationId.slice(-1);
  const order = await insertSyntheticOrder(env.DB, {
    id: orderId,
    organizationId,
    createdBy: `w09-user-${suffix}`,
    reference: `W09-${suffix}-ORDER`,
    productName: 'Fictional widget',
    quantity: 2,
    totalMinor: 3_500,
    createdAt: new Date(createdAt),
  });
  if (order === null) throw new Error('Workflow test order was not created.');
  return order;
};

const mutationInput = (organizationId, recordId, overrides = {}) => ({
  organizationId,
  recordId,
  expectedVersion: 1,
  idempotencyKey: `${organizationId}-run-a-node-update`,
  nextState: 'CONFIRMED',
  updatedAt: 1_740_000_000_000,
  ...overrides,
});

beforeEach(async () => {
  await env.DB.prepare('DROP TRIGGER IF EXISTS w09_abort_update').run();
  await env.DB.prepare('DELETE FROM synthetic_order_workflow_mutation WHERE organization_id LIKE ?').bind('w09-org-%').run();
  await env.DB.prepare('DELETE FROM synthetic_order WHERE organization_id LIKE ?').bind('w09-org-%').run();
  await env.DB.prepare('DELETE FROM organization WHERE id LIKE ?').bind('w09-org-%').run();
  await env.DB.prepare('DELETE FROM user WHERE id LIKE ?').bind('w09-user-%').run();
  await addTenant(tenantIds[0]);
  await addTenant(tenantIds[1]);
});

describe('W09 fictional order repository on Miniflare D1', () => {
  it('migrates version metadata and keeps order reads tenant-scoped', async () => {
    const created = await createOrder(tenantIds[0]);
    const columns = await env.DB.prepare('PRAGMA table_info(synthetic_order)').all();
    expect(columns.results.map((column) => column.name)).toContain('version');
    expect(columns.results.map((column) => column.name)).toContain('updated_at');
    expect(await env.DB.prepare('SELECT version FROM synthetic_order WHERE id = ?').bind(created.id).first())
      .toEqual({ version: 1 });
    await expect(findWorkflowSyntheticOrder(env.DB, tenantIds[0], created.id)).resolves.toMatchObject({
      id: created.id,
      state: 'NEW',
      version: 1,
      total: { amount_minor: 3_500, currency: 'DZD' },
      createdAt: 1_730_000_000_000,
    });
    await expect(findWorkflowSyntheticOrder(env.DB, tenantIds[1], created.id)).resolves.toBeNull();
  });

  it('updates only NEW orders with optimistic version and replays the exact result', async () => {
    const created = await createOrder(tenantIds[0]);
    const input = mutationInput(tenantIds[0], created.id);
    const updated = await mutateWorkflowSyntheticOrderState(env.DB, input);
    expect(updated).toMatchObject({ kind: 'updated', record: { id: created.id, state: 'CONFIRMED', version: 2 } });

    const replayed = await mutateWorkflowSyntheticOrderState(env.DB, input);
    expect(replayed).toEqual({ kind: 'replayed', record: updated.record });
    const collision = await mutateWorkflowSyntheticOrderState(env.DB, { ...input, nextState: 'CANCELLED' });
    expect(collision).toEqual({ kind: 'idempotency_conflict' });
    const secondTransition = await mutateWorkflowSyntheticOrderState(env.DB, {
      ...input,
      expectedVersion: 2,
      idempotencyKey: `${input.idempotencyKey}-second`,
      nextState: 'CANCELLED',
    });
    expect(secondTransition).toEqual({ kind: 'version_conflict' });
    await expect(findWorkflowSyntheticOrder(env.DB, tenantIds[0], created.id)).resolves.toMatchObject({
      state: 'CONFIRMED',
      version: 2,
    });
  });

  it('records version conflicts idempotently and returns one not-found result across tenants', async () => {
    const created = await createOrder(tenantIds[0]);
    const stale = mutationInput(tenantIds[0], created.id, { expectedVersion: 2 });
    await expect(mutateWorkflowSyntheticOrderState(env.DB, stale)).resolves.toEqual({ kind: 'version_conflict' });
    await expect(mutateWorkflowSyntheticOrderState(env.DB, stale)).resolves.toEqual({ kind: 'version_conflict' });
    const crossTenant = await mutateWorkflowSyntheticOrderState(env.DB, mutationInput(tenantIds[1], created.id));
    expect(crossTenant).toEqual({ kind: 'not_found' });
    const missing = await mutateWorkflowSyntheticOrderState(env.DB, mutationInput(
      tenantIds[0], `${tenantIds[0]}-missing`, { idempotencyKey: 'w09-org-a-missing-record' },
    ));
    expect(missing).toEqual({ kind: 'not_found' });
    const stored = await env.DB.prepare('SELECT count(*) AS count FROM synthetic_order_workflow_mutation WHERE organization_id = ?')
      .bind(tenantIds[1]).first();
    expect(stored.count).toBe(0);
  });

  it('serializes concurrent identical mutations to one update and one replay', async () => {
    const created = await createOrder(tenantIds[0]);
    const input = mutationInput(tenantIds[0], created.id);
    const results = await Promise.all([
      mutateWorkflowSyntheticOrderState(env.DB, input),
      mutateWorkflowSyntheticOrderState(env.DB, input),
    ]);
    expect(results.map((result) => result.kind).sort()).toEqual(['replayed', 'updated']);
    const row = await env.DB.prepare('SELECT state, version FROM synthetic_order WHERE id = ?').bind(created.id).first();
    expect(row).toEqual({ state: 'CONFIRMED', version: 2 });
    const mutations = await env.DB.prepare('SELECT count(*) AS count FROM synthetic_order_workflow_mutation WHERE organization_id = ?')
      .bind(tenantIds[0]).first();
    expect(mutations.count).toBe(1);
  });

  it('allows only one concurrent update from the same expected version', async () => {
    const created = await createOrder(tenantIds[0]);
    const results = await Promise.all([
      mutateWorkflowSyntheticOrderState(env.DB, mutationInput(tenantIds[0], created.id, { idempotencyKey: 'w09-race-a' })),
      mutateWorkflowSyntheticOrderState(env.DB, mutationInput(tenantIds[0], created.id, { idempotencyKey: 'w09-race-b', nextState: 'CANCELLED' })),
    ]);
    expect(results.map((result) => result.kind).sort()).toEqual(['updated', 'version_conflict']);
    const row = await env.DB.prepare('SELECT state, version FROM synthetic_order WHERE id = ?').bind(created.id).first();
    expect(row.version).toBe(2);
    expect(['CONFIRMED', 'CANCELLED']).toContain(row.state);
  });

  it('rolls back the order update and pending idempotency record when D1 aborts the batch', async () => {
    const created = await createOrder(tenantIds[0]);
    await env.DB.prepare(`CREATE TRIGGER w09_abort_update
      BEFORE UPDATE OF outcome ON synthetic_order_workflow_mutation
      WHEN NEW.outcome = 'UPDATED'
      BEGIN SELECT RAISE(ABORT, 'workflow mutation test failure'); END`).run();
    const input = mutationInput(tenantIds[0], created.id);
    await expect(mutateWorkflowSyntheticOrderState(env.DB, input)).rejects.toThrow('workflow mutation test failure');
    await env.DB.prepare('DROP TRIGGER w09_abort_update').run();
    const row = await env.DB.prepare('SELECT state, version FROM synthetic_order WHERE id = ?').bind(created.id).first();
    expect(row).toEqual({ state: 'NEW', version: 1 });
    const mutations = await env.DB.prepare('SELECT count(*) AS count FROM synthetic_order_workflow_mutation WHERE organization_id = ?')
      .bind(tenantIds[0]).first();
    expect(mutations.count).toBe(0);
    await expect(mutateWorkflowSyntheticOrderState(env.DB, input)).resolves.toMatchObject({
      kind: 'updated',
      record: { state: 'CONFIRMED', version: 2 },
    });
  });

  it('rejects database states outside the shared synthetic-order enum', async () => {
    const created = await createOrder(tenantIds[0]);
    await expect(env.DB.prepare('UPDATE synthetic_order SET state = ? WHERE id = ?').bind('PAID', created.id).run())
      .rejects.toThrow();
  });
});
