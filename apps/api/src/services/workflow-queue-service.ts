import { createWorkflowOutboxRepository, createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import { evaluateCallAuthorizationPolicy, WorkflowQueueMessageSchema } from '@djaveb/domain/workflows';
import { createLogger } from '@djaveb/observability';
import type { ApiBindings } from '../api-types.ts';

const logger = createLogger();
export const maximumOutboxPublishAttempts = 10;

const retryDelayMs = (attemptCount: number): number => Math.min(1_000 * (2 ** Math.min(attemptCount, 6)), 60_000);

export const publishPendingWorkflowOutbox = async (
  environment: ApiBindings,
  now = Date.now(),
): Promise<{ published: number; deferred: number; exhausted: number }> => {
  if (!environment.CALL_JOBS || !environment.CALL_JOBS_QUEUE_NAME) {
    logger.warn('workflow_outbox_publish_unavailable', { reason: 'queue_binding_missing' });
    return { published: 0, deferred: 0, exhausted: 0 };
  }
  const repository = createWorkflowOutboxRepository(environment.DB);
  const pending = await repository.pending(now, 50);
  let published = 0;
  let deferred = 0;
  let exhausted = 0;
  for (const row of pending) {
    try {
      await environment.CALL_JOBS.send({ outboxId: row.id }, { contentType: 'json' });
      await repository.markPublished(row.id, now);
      published += 1;
    } catch (error) {
      const result = await repository.delayAfterPublishFailure(
        row.id,
        now + retryDelayMs(row.attempt_count),
        now,
        maximumOutboxPublishAttempts,
      );
      if (result === 'dead_lettered') exhausted += 1;
      else if (result === 'retry') deferred += 1;
      logger.warn('workflow_outbox_publish_failed', { name: error instanceof Error ? error.name : 'UnknownError' });
    }
  }
  return { published, deferred, exhausted };
};

export const processWorkflowQueueMessage = async (
  environment: ApiBindings,
  queueName: string,
  messageId: string,
  rawMessage: unknown,
  now = Date.now(),
): Promise<'blocked' | 'cancelled' | 'dead_lettered' | 'duplicate' | 'retry' | 'invalid'> => {
  const parsed = WorkflowQueueMessageSchema.safeParse(rawMessage);
  if (!parsed.success) return 'invalid';
  const isDeadLetter = environment.CALL_JOBS_DLQ_NAME !== undefined && queueName === environment.CALL_JOBS_DLQ_NAME;
  const isPrimary = environment.CALL_JOBS_QUEUE_NAME !== undefined && queueName === environment.CALL_JOBS_QUEUE_NAME;
  if (!isDeadLetter && !isPrimary) return 'invalid';
  const outboxRepository = createWorkflowOutboxRepository(environment.DB);
  const outbox = await outboxRepository.get(parsed.data.outboxId);
  if (outbox === null) return 'retry';

  if (outbox.status === 'blocked' || outbox.status === 'cancelled' || outbox.status === 'dead_lettered') return 'duplicate';
  if (isDeadLetter) {
    const result = await outboxRepository.recordResult(queueName, messageId, outbox.id, 'dead_lettered', 'QUEUE_DELIVERY_EXHAUSTED', now);
    return result === 'not_found' ? 'retry' : result === 'recorded' ? 'dead_lettered' : 'duplicate';
  }

  const run = await createWorkflowPersistenceRepository(environment.DB).get(outbox.organization_id, outbox.run_id);
  if (run === null) return 'retry';
  if (run.snapshot.status === 'cancelled') {
    const result = await outboxRepository.recordResult(queueName, messageId, outbox.id, 'cancelled', 'RUN_CANCELLED', now);
    return result === 'not_found' ? 'retry' : result === 'recorded' ? 'cancelled' : 'duplicate';
  }
  const authorization = evaluateCallAuthorizationPolicy();
  const result = await outboxRepository.recordResult(
    queueName,
    messageId,
    outbox.id,
    'blocked',
    authorization.reasons[0],
    now,
  );
  return result === 'not_found' ? 'retry' : result === 'recorded' ? 'blocked' : 'duplicate';
};
