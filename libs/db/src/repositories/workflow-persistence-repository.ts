import {
  isAllowedDurableTransition,
  WorkflowDurableEventSchema,
  WorkflowDurableRunSchema,
  WorkflowDurableStepSchema,
  type WorkflowDurableEvent,
  type WorkflowDurableMutationResult,
  type WorkflowDurableRun,
  type WorkflowDurableStep,
} from '@djaveb/core/workflow-persistence';
import { WorkflowRunRecordSchema } from '@djaveb/core/workflow-record';
import { createWorkflowRunWithOutbox } from './workflow-run-create-repository.ts';

type RunRow = { organization_id: string; id: string; version: number; status: string; snapshot_json: string; updated_at: number };
type EventRow = { request_json: string };
type StepRow = { payload_json: string };

const MAX_SNAPSHOT_BYTES = 65_536;
const MAX_STEP_BYTES = 16_384;
const MAX_EVENT_BYTES = 80_000;

const canonicalJson = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object' && value !== null) {
    const entries = Object.entries(value).sort(([left], [right]) => left.localeCompare(right));
    return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${canonicalJson(item)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
};

const byteLength = (value: string): number => new TextEncoder().encode(value).byteLength;

const parseRunRow = (row: RunRow): WorkflowDurableRun => {
  if (byteLength(row.snapshot_json) > MAX_SNAPSHOT_BYTES) throw new Error('Stored workflow run snapshot exceeds its size limit.');
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(row.snapshot_json);
  } catch {
    throw new Error('Stored workflow run snapshot is not valid JSON.');
  }
  const parsedSnapshot = WorkflowRunRecordSchema.safeParse(snapshot);
  if (!parsedSnapshot.success || parsedSnapshot.data.runId !== row.id || parsedSnapshot.data.status !== row.status) {
    throw new Error('Stored workflow run snapshot is invalid or inconsistent.');
  }
  const run = WorkflowDurableRunSchema.safeParse({
    organizationId: row.organization_id,
    runId: row.id,
    version: row.version,
    snapshot: parsedSnapshot.data,
    updatedAt: row.updated_at,
  });
  if (!run.success) throw new Error('Stored workflow run metadata is invalid.');
  return run.data;
};

const runRow = async (database: D1Database, organizationId: string, runId: string): Promise<RunRow | null> =>
  database.prepare(`SELECT organization_id, id, version, status, snapshot_json, updated_at
    FROM workflow_run WHERE organization_id = ? AND id = ?`).bind(organizationId, runId).first<RunRow>();

const stepFromRow = (row: StepRow): WorkflowDurableStep => {
  let value: unknown;
  try {
    value = JSON.parse(row.payload_json);
  } catch {
    throw new Error('Stored workflow step payload is not valid JSON.');
  }
  const step = WorkflowDurableStepSchema.safeParse(value);
  if (!step.success || byteLength(row.payload_json) > MAX_STEP_BYTES) throw new Error('Stored workflow step payload is invalid.');
  return step.data;
};

const eventResult = async (
  database: D1Database,
  event: WorkflowDurableEvent,
  requestJson: string,
  fallback: 'not_found' | 'version_conflict',
): Promise<WorkflowDurableMutationResult> => {
  const prior = await database.prepare(`SELECT request_json FROM workflow_run_event
    WHERE organization_id = ? AND run_id = ? AND event_id = ?`)
    .bind(event.organizationId, event.runId, event.eventId).first<EventRow>();
  if (prior !== null) {
    if (prior.request_json !== requestJson) return { kind: 'idempotency_conflict' };
    const current = await runRow(database, event.organizationId, event.runId);
    return current === null ? { kind: 'not_found' } : { kind: 'replayed', run: parseRunRow(current) };
  }
  const current = await runRow(database, event.organizationId, event.runId);
  return current === null ? { kind: 'not_found' } : { kind: fallback };
};

export const createWorkflowPersistenceRepository = (database: D1Database) => ({
  createWithOutbox: (input: Omit<WorkflowDurableRun, 'version'>, outbox: { id: string; deduplicationKey: string }) =>
    createWorkflowRunWithOutbox(database, input, outbox),

  create: async (input: Omit<WorkflowDurableRun, 'version'>): Promise<WorkflowDurableRun | null> => {
    const parsed = WorkflowDurableRunSchema.safeParse({ ...input, version: 1 });
    if (!parsed.success || parsed.data.snapshot.status !== 'created'
      || parsed.data.snapshot.stateTransitions.length !== 1
      || parsed.data.snapshot.stateTransitions[0] !== 'created') return null;
    const snapshotJson = JSON.stringify(parsed.data.snapshot);
    if (byteLength(snapshotJson) > MAX_SNAPSHOT_BYTES) return null;
    const inserted = await database.prepare(`INSERT INTO workflow_run
      (organization_id, id, version, status, snapshot_json, last_event_id, updated_at)
      VALUES (?, ?, 1, ?, ?, 'created', ?)
      ON CONFLICT(organization_id, id) DO NOTHING`)
      .bind(parsed.data.organizationId, parsed.data.runId, parsed.data.snapshot.status, snapshotJson, parsed.data.updatedAt).run();
    return inserted.meta.changes === 1 ? parsed.data : null;
  },

  get: async (organizationId: string, runId: string): Promise<WorkflowDurableRun | null> => {
    const row = await runRow(database, organizationId, runId);
    return row === null ? null : parseRunRow(row);
  },

  list: async (organizationId: string, limit: number, offset: number): Promise<WorkflowDurableRun[]> => {
    if (!Number.isInteger(limit) || limit < 1 || limit > 100
      || !Number.isInteger(offset) || offset < 0 || offset > 10_000) return [];
    const rows = await database.prepare(`SELECT organization_id, id, version, status, snapshot_json, updated_at
      FROM workflow_run WHERE organization_id = ? ORDER BY updated_at DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(organizationId, limit, offset).all<RunRow>();
    return rows.results.map(parseRunRow);
  },

  listSteps: async (organizationId: string, runId: string): Promise<WorkflowDurableStep[]> => {
    const rows = await database.prepare(`SELECT payload_json FROM workflow_run_step
      WHERE organization_id = ? AND run_id = ? ORDER BY updated_at, node_id`)
      .bind(organizationId, runId).all<StepRow>();
    return rows.results.map(stepFromRow);
  },

  append: async (rawEvent: WorkflowDurableEvent): Promise<WorkflowDurableMutationResult> => {
    const parsed = WorkflowDurableEventSchema.safeParse(rawEvent);
    if (!parsed.success || parsed.data.eventId === 'created'
      || parsed.data.expectedVersion >= Number.MAX_SAFE_INTEGER) return { kind: 'invalid' };
    const event = parsed.data;
    const snapshotJson = JSON.stringify(event.snapshot);
    const stepJson = event.step === undefined ? null : JSON.stringify(event.step);
    const requestJson = canonicalJson({
      expectedVersion: event.expectedVersion,
      snapshot: event.snapshot,
      step: event.step ?? null,
      updatedAt: event.updatedAt,
    });
    if (byteLength(snapshotJson) > MAX_SNAPSHOT_BYTES
      || (stepJson !== null && byteLength(stepJson) > MAX_STEP_BYTES)
      || byteLength(requestJson) > MAX_EVENT_BYTES) return { kind: 'invalid' };
    const prior = await database.prepare(`SELECT request_json FROM workflow_run_event
      WHERE organization_id = ? AND run_id = ? AND event_id = ?`)
      .bind(event.organizationId, event.runId, event.eventId).first<EventRow>();
    if (prior !== null) return eventResult(database, event, requestJson, 'version_conflict');
    const current = await runRow(database, event.organizationId, event.runId);
    if (current === null) return { kind: 'not_found' };
    const run = parseRunRow(current);
    if (run.version !== event.expectedVersion || !isAllowedDurableTransition(run.snapshot.status, event.snapshot.status)) {
      return { kind: 'version_conflict' };
    }
    const expectedTransitions = [...run.snapshot.stateTransitions, event.snapshot.status];
    if (JSON.stringify(event.snapshot.stateTransitions) !== JSON.stringify(expectedTransitions)) return { kind: 'invalid' };
    if (event.step !== undefined) {
      const duplicateKey = await database.prepare(`SELECT node_id FROM workflow_run_step
        WHERE organization_id = ? AND run_id = ? AND idempotency_key = ?`)
        .bind(event.organizationId, event.runId, event.step.idempotencyKey).first<{ node_id: string }>();
      if (duplicateKey !== null && duplicateKey.node_id !== event.step.nodeId) return { kind: 'idempotency_conflict' };
      const existing = await database.prepare(`SELECT payload_json FROM workflow_run_step
        WHERE organization_id = ? AND run_id = ? AND node_id = ?`)
        .bind(event.organizationId, event.runId, event.step.nodeId).first<StepRow>();
      if (existing !== null) {
        const stored = stepFromRow(existing);
        if (stored.status !== 'started' || event.step.status === 'started'
          || stored.idempotencyKey !== event.step.idempotencyKey) return { kind: 'idempotency_conflict' };
      }
    }
    const stepCondition = event.step === undefined ? '1 = 1' : event.step.status === 'started'
      ? `NOT EXISTS (SELECT 1 FROM workflow_run_step WHERE organization_id = ? AND run_id = ? AND node_id = ?)`
      : `EXISTS (SELECT 1 FROM workflow_run_step WHERE organization_id = ? AND run_id = ? AND node_id = ? AND status = 'started' AND idempotency_key = ?)`;
    const stepBindings = event.step === undefined ? [] : event.step.status === 'started'
      ? [event.organizationId, event.runId, event.step.nodeId]
      : [event.organizationId, event.runId, event.step.nodeId, event.step.idempotencyKey];
    const statements = [database.prepare(`UPDATE workflow_run SET version = version + 1, status = ?, snapshot_json = ?, last_event_id = ?, updated_at = ?
      WHERE organization_id = ? AND id = ? AND version = ? AND ${stepCondition}`)
      .bind(event.snapshot.status, snapshotJson, event.eventId, event.updatedAt, event.organizationId, event.runId,
        event.expectedVersion, ...stepBindings)];
    if (event.step !== undefined && stepJson !== null) {
      statements.push(database.prepare(`INSERT INTO workflow_run_step
        (organization_id, run_id, node_id, node_type, status, side_effecting, idempotency_key, payload_json, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1
          AND EXISTS (SELECT 1 FROM workflow_run WHERE organization_id = ? AND id = ? AND last_event_id = ?)
        ON CONFLICT(organization_id, run_id, node_id) DO UPDATE SET
          node_type = excluded.node_type, status = excluded.status, side_effecting = excluded.side_effecting,
          idempotency_key = excluded.idempotency_key, payload_json = excluded.payload_json, updated_at = excluded.updated_at
        WHERE workflow_run_step.status = 'started' AND workflow_run_step.idempotency_key = excluded.idempotency_key`)
        .bind(event.organizationId, event.runId, event.step.nodeId, event.step.nodeType, event.step.status,
          Number(event.step.sideEffecting), event.step.idempotencyKey, stepJson, event.updatedAt,
          event.organizationId, event.runId, event.eventId));
    }
    statements.push(database.prepare(`INSERT INTO workflow_run_event
      (organization_id, run_id, event_id, request_json, resulting_version, created_at)
      SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1
        AND EXISTS (SELECT 1 FROM workflow_run WHERE organization_id = ? AND id = ? AND last_event_id = ?)`)
      .bind(event.organizationId, event.runId, event.eventId, requestJson, event.expectedVersion + 1, event.updatedAt,
        event.organizationId, event.runId, event.eventId));
    const results = await database.batch(statements);
    if (results[0]?.meta.changes === 1 && results.at(-1)?.meta.changes === 1) {
      const updated = await runRow(database, event.organizationId, event.runId);
      if (updated === null) return { kind: 'not_found' };
      return { kind: 'updated', run: parseRunRow(updated) };
    }
    return eventResult(database, event, requestJson, 'version_conflict');
  },

  recoverInterrupted: async (organizationId: string, updatedAt: number): Promise<number> => {
    const rows = await database.prepare(`SELECT r.organization_id, r.id, r.version, r.status, r.snapshot_json, r.updated_at, s.payload_json
      FROM workflow_run r JOIN workflow_run_step s ON s.organization_id = r.organization_id AND s.run_id = r.id
      WHERE r.organization_id = ? AND s.status = 'started' AND s.side_effecting = 1`)
      .bind(organizationId).all<RunRow & StepRow>();
    const grouped = new Map<string, { row: RunRow; steps: WorkflowDurableStep[] }>();
    for (const row of rows.results) {
      const entry = grouped.get(row.id) ?? { row, steps: [] };
      entry.steps.push(stepFromRow({ payload_json: row.payload_json }));
      grouped.set(row.id, entry);
    }
    let recovered = 0;
    for (const [runId, entry] of grouped) {
      const current = parseRunRow(entry.row);
      if (!['running', 'waiting'].includes(current.snapshot.status)) continue;
      const uncertainSteps = entry.steps.map((step) => ({
        ...step, status: 'uncertain' as const, failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN',
      }));
      const snapshot = WorkflowRunRecordSchema.parse({
        ...current.snapshot,
        status: 'uncertain',
        stateTransitions: [...current.snapshot.stateTransitions, 'uncertain'],
        steps: [...current.snapshot.steps, ...uncertainSteps.map(({ nodeId, nodeType, output, selectedPort, failureCode }) => ({
          nodeId, nodeType, status: 'uncertain', ...(output === undefined ? {} : { output }),
          ...(selectedPort === undefined ? {} : { selectedPort }), failureCode,
        }))],
        failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN',
      });
      const eventId = `recovery-${current.version}`;
      const snapshotJson = JSON.stringify(snapshot);
      const batch = [database.prepare(`UPDATE workflow_run SET version = version + 1, status = 'uncertain', snapshot_json = ?, last_event_id = ?, updated_at = ?
        WHERE organization_id = ? AND id = ? AND version = ? AND status IN ('running', 'waiting')
          AND (SELECT COUNT(*) FROM workflow_run_step WHERE organization_id = ? AND run_id = ? AND status = 'started' AND side_effecting = 1) = ?`)
        .bind(snapshotJson, eventId, updatedAt, organizationId, runId, current.version, organizationId, runId, uncertainSteps.length)];
      for (const step of uncertainSteps) batch.push(database.prepare(`UPDATE workflow_run_step SET status = 'uncertain', payload_json = ?, updated_at = ?
        WHERE organization_id = ? AND run_id = ? AND node_id = ? AND status = 'started' AND idempotency_key = ?
          AND EXISTS (SELECT 1 FROM workflow_run WHERE organization_id = ? AND id = ? AND version = ? AND last_event_id = ?)`)
        .bind(JSON.stringify(step), updatedAt, organizationId, runId, step.nodeId, step.idempotencyKey,
          organizationId, runId, current.version + 1, eventId));
      const requestJson = JSON.stringify({
        kind: 'interrupted_side_effect_recovery',
        previousVersion: current.version,
        nodeIds: uncertainSteps.map((step) => step.nodeId),
      });
      batch.push(database.prepare(`INSERT INTO workflow_run_event
        (organization_id, run_id, event_id, request_json, resulting_version, created_at)
        SELECT ?, ?, ?, ?, ?, ? WHERE changes() = 1 AND EXISTS (
          SELECT 1 FROM workflow_run WHERE organization_id = ? AND id = ? AND last_event_id = ?
        )`).bind(organizationId, runId, eventId, requestJson, current.version + 1, updatedAt,
        organizationId, runId, eventId));
      const results = await database.batch(batch);
      if (results.every((result) => result.meta.changes === 1)) recovered += 1;
    }
    return recovered;
  },
});

export type WorkflowPersistenceRepository = ReturnType<typeof createWorkflowPersistenceRepository>;
