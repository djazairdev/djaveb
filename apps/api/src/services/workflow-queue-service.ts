import { createWorkflowOutboxRepository, createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import { evaluateCallAuthorizationPolicy, WorkflowQueueMessageSchema } from '@djaveb/domain/workflows';
import { createLogger } from '@djaveb/observability';
import type { ApiBindings } from '../api-types.ts';
import { ApiQueueMessageSchema } from '../queue-contract.ts';
import { createDemoSmsDeliveryRepository } from '@djaveb/db/repositories';
import { deviceCoordinatorName } from '../durable-objects/device-coordinator.ts';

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
      await environment.CALL_JOBS.send({ type: 'workflow', outboxId: row.id }, { contentType: 'json' });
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

export const publishPendingDemoSmsJobs = async (
  environment: ApiBindings,
  now = Date.now(),
): Promise<{ published: number; deferred: number }> => {
  const repository = createDemoSmsDeliveryRepository(environment.DB);
  await repository.expire(now);
  if (!environment.DEMO_SMS_QUEUE) return { published: 0, deferred: 0 };
  const pending = await repository.pendingDispatch(now, 50);
  let published = 0;
  let deferred = 0;
  for (const row of pending) {
    try {
      await environment.DEMO_SMS_QUEUE.send({ type: 'demo_sms_dispatch', jobId: row.id }, { contentType: 'json' });
      await repository.markEnqueued(row.id, now);
      published += 1;
    } catch (error) {
      deferred += 1;
      logger.warn('demo_sms_queue_publish_failed', { name: error instanceof Error ? error.name : 'UnknownError' });
    }
  }
  return { published, deferred };
};

export const processDemoSmsQueueMessage = async (
  environment: ApiBindings,
  queueName: string,
  rawMessage: unknown,
  now = Date.now(),
): Promise<'dispatched' | 'duplicate' | 'invalid' | 'retry'> => {
  const parsed = ApiQueueMessageSchema.safeParse(rawMessage);
  if (!parsed.success || !('type' in parsed.data) || parsed.data.type !== 'demo_sms_dispatch') return 'invalid';
  if (queueName === environment.DEMO_SMS_DLQ_NAME) return 'duplicate';
  if (queueName !== environment.DEMO_SMS_QUEUE_NAME || !environment.DEVICE_COORDINATOR) return 'invalid';
  const repository = createDemoSmsDeliveryRepository(environment.DB);
  const row = await repository.get(parsed.data.jobId);
  if (row === null) return 'retry';
  if (row.status !== 'pending') return 'duplicate';
  if (row.expires_at <= now) {
    await repository.expire(now);
    return 'duplicate';
  }
  const device = await environment.DB.prepare(`SELECT 1 AS active FROM device
    WHERE organization_id = ? AND id = ? AND revoked_at IS NULL`).bind(row.organization_id, row.device_id)
    .first<{ active: number }>();
  if (device === null) return 'duplicate';
  const coordinator = environment.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(row.organization_id, row.device_id));
  const response = await coordinator.fetch(new Request('https://device-coordinator/sms/dispatch', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-verified-organization': row.organization_id,
      'x-verified-device': row.device_id },
    body: JSON.stringify({ jobId: row.id }),
  }));
  if (response.status === 409) return 'retry';
  if (!response.ok) return 'retry';
  const result: unknown = await response.json();
  return typeof result === 'object' && result !== null && 'status' in result
    && (result.status === 'dispatched' || result.status === 'already_claimed')
    ? result.status === 'dispatched' ? 'dispatched' : 'duplicate'
    : 'retry';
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
