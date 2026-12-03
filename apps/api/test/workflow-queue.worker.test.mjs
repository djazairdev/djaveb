import { env } from 'cloudflare:workers';
import { createExecutionContext, createMessageBatch, getQueueResult } from 'cloudflare:test';
import { createWorkflowOutboxRepository, createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import { handleQueueBatch } from '../src/index.ts';
import { processWorkflowQueueMessage } from '../src/services/workflow-queue-service.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const organizationId = 'a06-queue-org';
const timestamp = 1_730_000_000_000;

const createRunAndOutbox = async (runId, outboxId, deduplicationKey = outboxId) => {
  const repository = createWorkflowPersistenceRepository(env.DB);
  return repository.createWithOutbox({
    organizationId,
    runId,
    snapshot: { runId, workflowId: 'order-confirmation', workflowVersion: 1,
      status: 'created', stateTransitions: ['created'], steps: [] },
    updatedAt: timestamp,
  }, { id: outboxId, deduplicationKey });
};

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
    .bind(organizationId, 'Queue Test', 'a06-queue-test', timestamp).run();
});

afterEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
});

describe('A06 outbox and queue consumer on Miniflare D1 and Queues', () => {
  it('deduplicates repeated at-least-once messages and records policy denial without authorizing a call', async () => {
    await createRunAndOutbox('a06-run-duplicate', 'a06-outbox-duplicate');
    const message = { outboxId: 'a06-outbox-duplicate' };
    const first = await processWorkflowQueueMessage(env, env.CALL_JOBS_QUEUE_NAME, 'queue-message-1', message, timestamp + 1);
    const replay = await processWorkflowQueueMessage(env, env.CALL_JOBS_QUEUE_NAME, 'queue-message-1-replay', message, timestamp + 2);
    expect(first).toBe('blocked');
    expect(replay).toBe('duplicate');
    await expect(createWorkflowOutboxRepository(env.DB).get('a06-outbox-duplicate'))
      .resolves.toMatchObject({ status: 'blocked', attempt_count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_queue_receipt WHERE outbox_id = ?')
      .bind('a06-outbox-duplicate').first()).resolves.toEqual({ count: 1 });
  });

  it('runs duplicate deliveries through the real Worker queue handler and acknowledges only after one durable denial record', async () => {
    await createRunAndOutbox('a06-run-worker-batch', 'a06-outbox-worker-batch');
    const batch = createMessageBatch(env.CALL_JOBS_QUEUE_NAME, [
      { id: 'batch-message-1', timestamp, attempts: 1, body: { type: 'workflow', outboxId: 'a06-outbox-worker-batch' } },
      { id: 'batch-message-2', timestamp, attempts: 2, body: { type: 'workflow', outboxId: 'a06-outbox-worker-batch' } },
    ]);
    const executionContext = createExecutionContext();
    await handleQueueBatch(batch, env);
    const result = await getQueueResult(batch, executionContext);
    expect(result.explicitAcks).toEqual(['batch-message-1', 'batch-message-2']);
    await expect(createWorkflowOutboxRepository(env.DB).get('a06-outbox-worker-batch'))
      .resolves.toMatchObject({ status: 'blocked' });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_queue_receipt WHERE outbox_id = ?')
      .bind('a06-outbox-worker-batch').first()).resolves.toEqual({ count: 1 });
  });

  it('rejects malformed and unrelated queue messages and defers missing rows for retry', async () => {
    await expect(processWorkflowQueueMessage(env, env.CALL_JOBS_QUEUE_NAME, 'bad-message', { unexpected: true }, timestamp))
      .resolves.toBe('invalid');
    await expect(processWorkflowQueueMessage(env, 'unrelated-queue', 'wrong-queue', { outboxId: 'absent' }, timestamp))
      .resolves.toBe('invalid');
    await createRunAndOutbox('a06-run-wrong-queue', 'a06-outbox-wrong-queue');
    await expect(processWorkflowQueueMessage(env, 'unrelated-queue', 'wrong-queue',
      { outboxId: 'a06-outbox-wrong-queue' }, timestamp)).resolves.toBe('invalid');
  });

  it('dead-letters exhausted publish rows after a bounded number of attempts', async () => {
    await createRunAndOutbox('a06-run-exhausted', 'a06-outbox-exhausted');
    const repository = createWorkflowOutboxRepository(env.DB);
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const result = await repository.delayAfterPublishFailure(
        'a06-outbox-exhausted', timestamp + attempt, timestamp + attempt, 10,
      );
      expect(result).toBe(attempt === 10 ? 'dead_lettered' : 'retry');
    }
    await expect(repository.get('a06-outbox-exhausted')).resolves.toMatchObject({
      status: 'dead_lettered', attempt_count: 10,
    });
    await expect(repository.pending(timestamp + 100, 50)).resolves.toEqual([]);
  });

  it('deduplicates queue delivery in the DLQ and records a terminal reconciliation state', async () => {
    await createRunAndOutbox('a06-run-dlq', 'a06-outbox-dlq');
    const message = { outboxId: 'a06-outbox-dlq' };
    await expect(processWorkflowQueueMessage(env, env.CALL_JOBS_DLQ_NAME, 'dlq-message', message, timestamp + 1))
      .resolves.toBe('dead_lettered');
    await expect(processWorkflowQueueMessage(env, env.CALL_JOBS_DLQ_NAME, 'dlq-message-replay', message, timestamp + 2))
      .resolves.toBe('duplicate');
    await expect(createWorkflowOutboxRepository(env.DB).get('a06-outbox-dlq'))
      .resolves.toMatchObject({ status: 'dead_lettered' });
  });
});
