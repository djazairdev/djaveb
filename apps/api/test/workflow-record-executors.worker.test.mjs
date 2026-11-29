import { env } from 'cloudflare:workers';
import { insertSyntheticOrder } from '@djaveb/db/repositories';
import {
  createWorkflowRecordExecutors,
  runWorkflowWithRecordExecutors,
} from '../src/services/workflow-record-executors.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const organizationIds = ['w09-executor-org-a', 'w09-executor-org-b'];
const timestamp = 1_730_000_000_000;

const seedTenant = async (organizationId) => {
  const userId = `${organizationId}-user`;
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(userId, 'Executor Test User', `${userId}@example.test`, timestamp, timestamp),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'Executor Test Organization', `${organizationId}-slug`, timestamp),
  ]);
  const order = await insertSyntheticOrder(env.DB, {
    id: `${organizationId}-order`,
    organizationId,
    createdBy: userId,
    reference: `${organizationId}-reference`,
    productName: 'Fictional workflow item',
    quantity: 1,
    totalMinor: 1_000,
    createdAt: new Date(timestamp),
  });
  if (order === null) throw new Error('Executor test order was not created.');
  return order;
};

const nodeContext = (organizationId, config, overrides = {}) => ({
  runId: 'w09-executor-run',
  workflowId: 'order-confirmation',
  workflowVersion: 1,
  nodeId: 'update-record',
  nodeType: 'data.update_record',
  node: { id: 'update-record', type: 'data.update_record', version: 1, config, inputs: [], outputs: [] },
  input: { recordId: `${organizationId}-order`, expectedVersion: 1, organizationId: 'attacker-selected-org' },
  stepOutputs: new Map(),
  ...overrides,
});

const mutationWorkflowCommand = (runId, recordId, organizationId) => ({
  runId,
  definition: {
    schemaVersion: 1,
    workflowId: 'w09-record-mutation',
    workflowVersion: 1,
    inputSchema: {
      type: 'object',
      properties: {
        recordId: { type: 'string' },
        expectedVersion: { type: 'integer' },
        organizationId: { type: 'string' },
      },
      required: ['recordId', 'expectedVersion'],
      additionalProperties: false,
    },
    outputSchema: {
      type: 'object',
      properties: { status: { type: 'string' } },
      required: ['status'],
      additionalProperties: false,
    },
    policy: { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600 },
    nodes: [
      { id: 'start', type: 'trigger.manual', version: 1, config: {}, inputs: [], outputs: [{ id: 'next', valueType: 'object' }] },
      {
        id: 'update',
        type: 'data.update_record',
        version: 1,
        config: { recordIdRef: 'input.recordId', expectedVersionRef: 'input.expectedVersion', state: 'CONFIRMED' },
        inputs: [{ id: 'context', valueType: 'object' }],
        outputs: [{ id: 'result', valueType: 'object' }],
      },
      { id: 'finish', type: 'control.end', version: 1, config: { result: { status: 'done' } }, inputs: [{ id: 'result', valueType: 'object' }], outputs: [] },
    ],
    edges: [
      { from: 'start', fromPort: 'next', to: 'update', toPort: 'context' },
      { from: 'update', fromPort: 'result', to: 'finish', toPort: 'result' },
    ],
  },
  input: { recordId, expectedVersion: 1, organizationId },
});

const validationLimits = {
  maxNodes: 16,
  maxEdges: 16,
  maxAiCalls: 1,
  maxCalls: 1,
  maxCallDurationSeconds: 180,
  maxRunLifetimeSeconds: 600,
};

beforeEach(async () => {
  await env.DB.prepare('DROP TRIGGER IF EXISTS w09_executor_fail_mutation').run();
  await env.DB.prepare('DELETE FROM synthetic_order_workflow_mutation WHERE organization_id LIKE ?')
    .bind('w09-executor-org-%').run();
  await env.DB.prepare('DELETE FROM synthetic_order WHERE organization_id LIKE ?')
    .bind('w09-executor-org-%').run();
  await env.DB.prepare('DELETE FROM organization WHERE id LIKE ?').bind('w09-executor-org-%').run();
  await env.DB.prepare('DELETE FROM user WHERE id LIKE ?').bind('w09-executor-org-%').run();
  await Promise.all(organizationIds.map(seedTenant));
});

afterEach(async () => {
  await env.DB.prepare('DROP TRIGGER IF EXISTS w09_executor_fail_mutation').run();
});

describe('W09 bounded workflow record executors on Miniflare D1', () => {
  it('reads by server-owned organization scope and configured record reference', async () => {
    const order = await env.DB.prepare('SELECT id FROM synthetic_order WHERE organization_id = ?')
      .bind(organizationIds[0]).first();
    const readContext = nodeContext(organizationIds[0], { recordIdRef: 'input.recordId' });
    const executors = createWorkflowRecordExecutors(env.DB, organizationIds[0]);
    const found = await executors['data.read_record@1'].execute(readContext, new AbortController().signal);
    expect(found).toMatchObject({ status: 'found', record: { id: order.id, state: 'NEW', version: 1 } });

    const otherTenant = createWorkflowRecordExecutors(env.DB, organizationIds[1]);
    await expect(otherTenant['data.read_record@1'].execute(readContext, new AbortController().signal))
      .resolves.toEqual({ status: 'not_found' });
  });

  it('updates, replays, and reports idempotency conflicts from trusted run context', async () => {
    const order = await env.DB.prepare('SELECT id FROM synthetic_order WHERE organization_id = ?')
      .bind(organizationIds[0]).first();
    const executors = createWorkflowRecordExecutors(env.DB, organizationIds[0]);
    const config = {
      recordIdRef: 'input.recordId',
      expectedVersionRef: 'input.expectedVersion',
      state: 'CONFIRMED',
    };
    const context = nodeContext(organizationIds[0], config);
    const signal = new AbortController().signal;
    const first = await executors['data.update_record@1'].execute(context, signal);
    const replay = await executors['data.update_record@1'].execute(context, signal);
    expect(first).toMatchObject({ status: 'updated', record: { id: order.id, state: 'CONFIRMED', version: 2 } });
    expect(replay).toEqual({ ...first, status: 'replayed' });

    const conflict = await executors['data.update_record@1'].execute({
      ...context,
      node: { ...context.node, config: { ...config, state: 'CANCELLED' } },
    }, signal);
    expect(conflict).toEqual({ status: 'idempotency_conflict' });
    const row = await env.DB.prepare('SELECT state, version FROM synthetic_order WHERE id = ?').bind(order.id).first();
    expect(row).toEqual({ state: 'CONFIRMED', version: 2 });
  });

  it('returns unavailable for unresolved update references and checks cancellation before writes', async () => {
    const executors = createWorkflowRecordExecutors(env.DB, organizationIds[0]);
    const config = {
      recordIdRef: 'input.missingId',
      expectedVersionRef: 'input.expectedVersion',
      state: 'CONFIRMED',
    };
    await expect(executors['data.update_record@1'].execute(
      nodeContext(organizationIds[0], config), new AbortController().signal,
    )).resolves.toEqual({ status: 'unavailable' });

    const controller = new AbortController();
    controller.abort();
    await expect(executors['data.update_record@1'].execute(
      nodeContext(organizationIds[0], config), controller.signal,
    )).rejects.toThrow('cancelled');
  });

  it('cancels after key generation without starting a D1 mutation', async () => {
    const record = await env.DB.prepare('SELECT id FROM synthetic_order WHERE organization_id = ?')
      .bind(organizationIds[0]).first();
    const executors = createWorkflowRecordExecutors(env.DB, organizationIds[0]);
    const controller = new AbortController();
    const context = nodeContext(organizationIds[0], {
      recordIdRef: 'input.recordId',
      expectedVersionRef: 'input.expectedVersion',
      state: 'CONFIRMED',
    }, {
      input: { recordId: record.id, expectedVersion: 1 },
    });
    const execution = executors['data.update_record@1'].execute(context, controller.signal);
    queueMicrotask(() => controller.abort());
    await expect(execution).rejects.toThrow('cancelled');

    await expect(env.DB.prepare('SELECT state, version FROM synthetic_order WHERE id = ?').bind(record.id).first())
      .resolves.toEqual({ state: 'NEW', version: 1 });
    await expect(env.DB.prepare('SELECT count(*) AS count FROM synthetic_order_workflow_mutation WHERE organization_id = ?')
      .bind(organizationIds[0]).first()).resolves.toEqual({ count: 0 });
  });

  it('runs the validated async workflow through the tenant-bound D1 executors', async () => {
    const record = await env.DB.prepare('SELECT id FROM synthetic_order WHERE organization_id = ?')
      .bind(organizationIds[0]).first();
    const command = mutationWorkflowCommand('w09-runtime-run', record.id, organizationIds[1]);
    const first = await runWorkflowWithRecordExecutors(
      env.DB, organizationIds[0], command, validationLimits,
    );
    expect(first.failureCode).toBeUndefined();
    expect(first).toMatchObject({
      status: 'succeeded',
      result: { status: 'done' },
    });
    expect(first.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nodeId: 'update',
        nodeType: 'data.update_record',
        status: 'succeeded',
        output: expect.objectContaining({
          status: 'updated',
          record: expect.objectContaining({ id: record.id, state: 'CONFIRMED', version: 2 }),
        }),
      }),
    ]));

    const replay = await runWorkflowWithRecordExecutors(
      env.DB, organizationIds[0], command, validationLimits,
    );
    expect(replay).toMatchObject({ status: 'succeeded', result: { status: 'done' } });
    expect(replay.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({ nodeId: 'update', output: { status: 'replayed', record: expect.any(Object) } }),
    ]));

    const otherTenant = await runWorkflowWithRecordExecutors(
      env.DB,
      organizationIds[1],
      mutationWorkflowCommand('w09-runtime-other-tenant', record.id, organizationIds[0]),
      validationLimits,
    );
    expect(otherTenant).toMatchObject({
      status: 'succeeded',
      result: { status: 'done' },
    });
    expect(otherTenant.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nodeId: 'update',
        nodeType: 'data.update_record',
        status: 'succeeded',
        output: { status: 'not_found' },
      }),
    ]));
  });

  it('marks a failed D1 mutation outcome uncertain through the async runtime', async () => {
    const record = await env.DB.prepare('SELECT id FROM synthetic_order WHERE organization_id = ?')
      .bind(organizationIds[0]).first();
    await env.DB.prepare(`CREATE TRIGGER w09_executor_fail_mutation
      BEFORE UPDATE OF outcome ON synthetic_order_workflow_mutation
      WHEN NEW.outcome = 'UPDATED'
      BEGIN SELECT RAISE(ABORT, 'workflow mutation outcome unavailable'); END`).run();

    const result = await runWorkflowWithRecordExecutors(
      env.DB,
      organizationIds[0],
      mutationWorkflowCommand('w09-uncertain-run', record.id, organizationIds[1]),
      validationLimits,
    );
    expect(result).toMatchObject({
      status: 'uncertain',
      failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN',
    });
    expect(result.steps).toEqual(expect.arrayContaining([
      expect.objectContaining({
        nodeId: 'update',
        status: 'uncertain',
        failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN',
      }),
    ]));
    await expect(env.DB.prepare('SELECT state, version FROM synthetic_order WHERE id = ?').bind(record.id).first())
      .resolves.toEqual({ state: 'NEW', version: 1 });
    await expect(env.DB.prepare('SELECT count(*) AS count FROM synthetic_order_workflow_mutation WHERE organization_id = ?')
      .bind(organizationIds[0]).first()).resolves.toEqual({ count: 0 });
  });
});
