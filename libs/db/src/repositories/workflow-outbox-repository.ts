type OutboxRow = {
  id: string;
  organization_id: string;
  run_id: string;
  event_type: 'run.dispatch';
  status: 'pending' | 'published' | 'blocked' | 'cancelled' | 'dead_lettered';
  attempt_count: number;
  available_at: number;
};

export interface CreateWorkflowOutboxInput {
  id: string;
  organizationId: string;
  runId: string;
  deduplicationKey: string;
  now: number;
}

export type WorkflowOutboxResult = 'blocked' | 'cancelled' | 'dead_lettered';

export const createWorkflowOutboxRepository = (database: D1Database) => ({
  create: async (input: CreateWorkflowOutboxInput): Promise<boolean> => {
    const result = await database.prepare(`INSERT INTO workflow_outbox
      (id, organization_id, run_id, event_type, deduplication_key, status, attempt_count,
        available_at, published_at, processed_at, last_error_code, created_at, updated_at)
      VALUES (?, ?, ?, 'run.dispatch', ?, 'pending', 0, ?, NULL, NULL, NULL, ?, ?)
      ON CONFLICT(deduplication_key) DO NOTHING`)
      .bind(input.id, input.organizationId, input.runId, input.deduplicationKey, input.now, input.now, input.now).run();
    return result.meta.changes === 1;
  },

  get: async (outboxId: string): Promise<OutboxRow | null> => database.prepare(`SELECT id, organization_id,
      run_id, event_type, status, attempt_count, available_at FROM workflow_outbox WHERE id = ?`)
    .bind(outboxId).first<OutboxRow>(),

  pending: async (now: number, limit = 50): Promise<OutboxRow[]> => {
    const result = await database.prepare(`SELECT id, organization_id, run_id, event_type, status,
        attempt_count, available_at FROM workflow_outbox
      WHERE status = 'pending' AND available_at <= ? ORDER BY available_at, created_at LIMIT ?`)
      .bind(now, limit).all<OutboxRow>();
    return result.results;
  },

  markPublished: async (outboxId: string, now: number): Promise<boolean> => {
    const result = await database.prepare(`UPDATE workflow_outbox SET status = 'published', published_at = ?,
        attempt_count = attempt_count + 1, updated_at = ?
      WHERE id = ? AND status = 'pending' AND available_at <= ?`)
      .bind(now, now, outboxId, now).run();
    return result.meta.changes === 1;
  },

  delayAfterPublishFailure: async (
    outboxId: string,
    retryAt: number,
    now: number,
    maximumAttempts: number,
  ): Promise<'retry' | 'dead_lettered' | 'not_found'> => {
    const result = await database.prepare(`UPDATE workflow_outbox SET
        status = CASE WHEN attempt_count + 1 >= ? THEN 'dead_lettered' ELSE 'pending' END,
        available_at = ?, processed_at = CASE WHEN attempt_count + 1 >= ? THEN ? ELSE NULL END,
        attempt_count = attempt_count + 1, updated_at = ?, last_error_code = 'QUEUE_SEND_FAILED'
      WHERE id = ? AND status = 'pending'`)
      .bind(maximumAttempts, retryAt, maximumAttempts, now, now, outboxId).run();
    if (result.meta.changes !== 1) return 'not_found';
    return result.meta.changes === 1 && (await createWorkflowOutboxRepository(database).get(outboxId))?.status === 'dead_lettered'
      ? 'dead_lettered'
      : 'retry';
  },

  recordResult: async (
    queueName: string,
    messageId: string,
    outboxId: string,
    result: WorkflowOutboxResult,
    reasonCode: string,
    now: number,
  ): Promise<'recorded' | 'duplicate' | 'not_found'> => {
    if (await createWorkflowOutboxRepository(database).get(outboxId) === null) return 'not_found';
    const status = result === 'dead_lettered' ? 'dead_lettered' : result;
    const statements = await database.batch([
      database.prepare(`INSERT INTO workflow_queue_receipt
        (queue_name, outbox_id, message_id, result, reason_code, created_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM workflow_outbox WHERE id = ?)
        ON CONFLICT(queue_name, outbox_id) DO NOTHING`)
        .bind(queueName, outboxId, messageId, result === 'cancelled' ? 'blocked' : result,
          reasonCode, now, outboxId),
      database.prepare(`UPDATE workflow_outbox SET status = ?, processed_at = ?, updated_at = ?, last_error_code = ?
        WHERE id = ? AND status IN ('pending', 'published') AND changes() = 1`)
        .bind(status, now, now, reasonCode, outboxId),
    ]);
    return statements[0]?.meta.changes === 1 && statements[1]?.meta.changes === 1 ? 'recorded' : 'duplicate';
  },
});

export type WorkflowOutboxRepository = ReturnType<typeof createWorkflowOutboxRepository>;
