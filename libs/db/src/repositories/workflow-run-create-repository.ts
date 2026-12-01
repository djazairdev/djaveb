import {
  WorkflowDurableRunSchema,
  type WorkflowDurableRun,
} from '@djaveb/core/workflow-persistence';

const maximumSnapshotBytes = 65_536;

const byteLength = (value: string): number => new TextEncoder().encode(value).byteLength;

export const createWorkflowRunWithOutbox = async (
  database: D1Database,
  input: Omit<WorkflowDurableRun, 'version'>,
  outbox: { id: string; deduplicationKey: string },
): Promise<WorkflowDurableRun | null> => {
  const parsed = WorkflowDurableRunSchema.safeParse({ ...input, version: 1 });
  if (!parsed.success || parsed.data.snapshot.status !== 'created'
    || parsed.data.snapshot.stateTransitions.length !== 1
    || parsed.data.snapshot.stateTransitions[0] !== 'created'
    || outbox.id.length < 1 || outbox.id.length > 128
    || outbox.deduplicationKey.length < 1 || outbox.deduplicationKey.length > 128) return null;
  const snapshotJson = JSON.stringify(parsed.data.snapshot);
  if (byteLength(snapshotJson) > maximumSnapshotBytes) return null;
  let results: D1Result[];
  try {
    results = await database.batch([
      database.prepare(`INSERT INTO workflow_run
        (organization_id, id, version, status, snapshot_json, last_event_id, updated_at)
        VALUES (?, ?, 1, ?, ?, 'created', ?)
        ON CONFLICT(organization_id, id) DO NOTHING`)
        .bind(parsed.data.organizationId, parsed.data.runId, parsed.data.snapshot.status, snapshotJson, parsed.data.updatedAt),
      database.prepare(`INSERT INTO workflow_outbox
        (id, organization_id, run_id, event_type, deduplication_key, status, attempt_count,
          available_at, published_at, processed_at, last_error_code, created_at, updated_at)
        SELECT ?, ?, ?, 'run.dispatch', ?, 'pending', 0, ?, NULL, NULL, NULL, ?, ? WHERE changes() = 1
        `)
        .bind(outbox.id, parsed.data.organizationId, parsed.data.runId, outbox.deduplicationKey,
          parsed.data.updatedAt, parsed.data.updatedAt, parsed.data.updatedAt),
    ]);
  } catch (error) {
    const collision = await database.prepare(`SELECT id FROM workflow_outbox
      WHERE id = ? OR deduplication_key = ? LIMIT 1`)
      .bind(outbox.id, outbox.deduplicationKey).first<{ id: string }>();
    if (collision !== null) return null;
    throw error;
  }
  return results[0]?.meta.changes === 1 && results[1]?.meta.changes === 1 ? parsed.data : null;
};
