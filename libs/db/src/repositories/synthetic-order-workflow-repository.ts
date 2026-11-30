import { and, eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/d1';
import { syntheticOrder, syntheticOrderWorkflowMutation } from '../schema.ts';

export type WorkflowSyntheticOrderState = 'NEW' | 'CONFIRMED' | 'CANCELLED';
export type WorkflowSyntheticOrderUpdateState = Exclude<WorkflowSyntheticOrderState, 'NEW'>;

export type WorkflowSyntheticOrderRecord = {
  id: string;
  reference: string;
  productName: string;
  quantity: number;
  total: { amount_minor: number; currency: 'DZD' };
  state: WorkflowSyntheticOrderState;
  version: number;
  createdAt: number;
};

export type WorkflowSyntheticOrderMutationResult =
  | { kind: 'updated' | 'replayed'; record: WorkflowSyntheticOrderRecord }
  | { kind: 'not_found' | 'version_conflict' | 'idempotency_conflict' };

export type MutateWorkflowSyntheticOrderStateInput = {
  organizationId: string;
  recordId: string;
  expectedVersion: number;
  idempotencyKey: string;
  nextState: WorkflowSyntheticOrderUpdateState;
  updatedAt: number;
};

type SyntheticOrderRow = {
  id: string;
  reference: string;
  productName: string;
  quantity: number;
  totalMinor: number;
  currency: string;
  state: string;
  version: number;
  createdAt: Date;
};

type MutationRow = {
  organizationId: string;
  idempotencyKey: string;
  recordId: string;
  expectedVersion: number;
  requestedState: string;
  outcome: string;
  resultRecord: string | null;
};

const isWorkflowSyntheticOrderState = (value: string): value is WorkflowSyntheticOrderState =>
  value === 'NEW' || value === 'CONFIRMED' || value === 'CANCELLED';

const isObjectRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isSafeIntegerAtLeast = (value: unknown, minimum: number): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= minimum;

const isWorkflowSyntheticOrderRecord = (value: unknown): value is WorkflowSyntheticOrderRecord => {
  if (!isObjectRecord(value) || !isObjectRecord(value.total)) return false;
  const record = value;
  const total = value.total;
  return typeof record.id === 'string' && record.id.length > 0
    && typeof record.reference === 'string'
    && typeof record.productName === 'string'
    && isSafeIntegerAtLeast(record.quantity, 1)
    && isSafeIntegerAtLeast(total.amount_minor, 0)
    && total.currency === 'DZD'
    && typeof record.state === 'string' && isWorkflowSyntheticOrderState(record.state)
    && isSafeIntegerAtLeast(record.version, 1)
    && isSafeIntegerAtLeast(record.createdAt, 0);
};

const toWorkflowSyntheticOrderRecord = (row: SyntheticOrderRow): WorkflowSyntheticOrderRecord => {
  if (!isWorkflowSyntheticOrderState(row.state) || row.currency !== 'DZD') {
    throw new Error('Stored synthetic order state or currency is invalid.');
  }
  return {
    id: row.id,
    reference: row.reference,
    productName: row.productName,
    quantity: row.quantity,
    total: { amount_minor: row.totalMinor, currency: 'DZD' },
    state: row.state,
    version: row.version,
    createdAt: row.createdAt.getTime(),
  };
};

const findMutation = async (database: D1Database, organizationId: string, idempotencyKey: string): Promise<MutationRow | null> => {
  const [row] = await drizzle(database).select({
    organizationId: syntheticOrderWorkflowMutation.organizationId,
    idempotencyKey: syntheticOrderWorkflowMutation.idempotencyKey,
    recordId: syntheticOrderWorkflowMutation.recordId,
    expectedVersion: syntheticOrderWorkflowMutation.expectedVersion,
    requestedState: syntheticOrderWorkflowMutation.requestedState,
    outcome: syntheticOrderWorkflowMutation.outcome,
    resultRecord: syntheticOrderWorkflowMutation.resultRecord,
  }).from(syntheticOrderWorkflowMutation)
    .where(and(
      eq(syntheticOrderWorkflowMutation.organizationId, organizationId),
      eq(syntheticOrderWorkflowMutation.idempotencyKey, idempotencyKey),
    )).limit(1);
  return row ?? null;
};

const mutationResult = (
  mutation: MutationRow,
  input: MutateWorkflowSyntheticOrderStateInput,
): WorkflowSyntheticOrderMutationResult => {
  if (mutation.recordId !== input.recordId
    || mutation.expectedVersion !== input.expectedVersion
    || mutation.requestedState !== input.nextState) return { kind: 'idempotency_conflict' };
  if (mutation.outcome === 'VERSION_CONFLICT') return { kind: 'version_conflict' };
  if (mutation.outcome !== 'UPDATED' || mutation.resultRecord === null) {
    throw new Error('Synthetic order mutation record is incomplete.');
  }
  const parsedRecord: unknown = JSON.parse(mutation.resultRecord);
  if (!isWorkflowSyntheticOrderRecord(parsedRecord)) throw new Error('Synthetic order mutation result is invalid.');
  return { kind: 'replayed', record: parsedRecord };
};

export const findWorkflowSyntheticOrder = async (
  database: D1Database,
  organizationId: string,
  recordId: string,
): Promise<WorkflowSyntheticOrderRecord | null> => {
  const [row] = await drizzle(database).select({
    id: syntheticOrder.id,
    reference: syntheticOrder.reference,
    productName: syntheticOrder.productName,
    quantity: syntheticOrder.quantity,
    totalMinor: syntheticOrder.totalMinor,
    currency: syntheticOrder.currency,
    state: syntheticOrder.state,
    version: syntheticOrder.version,
    createdAt: syntheticOrder.createdAt,
  }).from(syntheticOrder).where(and(
    eq(syntheticOrder.organizationId, organizationId),
    eq(syntheticOrder.id, recordId),
  )).limit(1);
  return row === undefined ? null : toWorkflowSyntheticOrderRecord(row);
};

export const mutateWorkflowSyntheticOrderState = async (
  database: D1Database,
  input: MutateWorkflowSyntheticOrderStateInput,
): Promise<WorkflowSyntheticOrderMutationResult> => {
  const priorMutation = await findMutation(database, input.organizationId, input.idempotencyKey);
  if (priorMutation !== null) return mutationResult(priorMutation, input);
  if (input.idempotencyKey.length === 0 || input.idempotencyKey.length > 128
    || !Number.isSafeInteger(input.expectedVersion) || input.expectedVersion < 1) {
    return { kind: 'version_conflict' };
  }
  const currentRecord = await findWorkflowSyntheticOrder(database, input.organizationId, input.recordId);
  if (currentRecord === null) return { kind: 'not_found' };
  const resultRecord = JSON.stringify({ ...currentRecord, state: input.nextState, version: input.expectedVersion + 1 });
  const results = await database.batch([
    database.prepare(`INSERT INTO synthetic_order_workflow_mutation
      (organization_id, idempotency_key, record_id, expected_version, requested_state, outcome, result_record, created_at)
      SELECT ?, ?, ?, ?, ?, 'PENDING', NULL, ?
      WHERE EXISTS (SELECT 1 FROM synthetic_order WHERE organization_id = ? AND id = ?)
      ON CONFLICT(organization_id, idempotency_key) DO NOTHING`)
      .bind(input.organizationId, input.idempotencyKey, input.recordId, input.expectedVersion, input.nextState,
        input.updatedAt, input.organizationId, input.recordId),
    database.prepare(`UPDATE synthetic_order
      SET state = ?, version = version + 1, updated_at = ?
      WHERE organization_id = ? AND id = ? AND version = ? AND state = 'NEW'
        AND EXISTS (
          SELECT 1 FROM synthetic_order_workflow_mutation
          WHERE organization_id = ? AND idempotency_key = ? AND record_id = ?
            AND expected_version = ? AND requested_state = ? AND outcome = 'PENDING'
        )`)
      .bind(input.nextState, input.updatedAt, input.organizationId, input.recordId, input.expectedVersion,
        input.organizationId, input.idempotencyKey, input.recordId, input.expectedVersion, input.nextState),
    database.prepare(`UPDATE synthetic_order_workflow_mutation
      SET outcome = CASE WHEN changes() = 1 THEN 'UPDATED' ELSE 'VERSION_CONFLICT' END,
          result_record = CASE WHEN changes() = 1 THEN ? ELSE NULL END
      WHERE organization_id = ? AND idempotency_key = ? AND outcome = 'PENDING'`)
      .bind(resultRecord, input.organizationId, input.idempotencyKey),
  ]);
  const mutation = await findMutation(database, input.organizationId, input.idempotencyKey);
  if (mutation === null) {
    const current = await findWorkflowSyntheticOrder(database, input.organizationId, input.recordId);
    return current === null ? { kind: 'not_found' } : { kind: 'version_conflict' };
  }
  const resolved = mutationResult(mutation, input);
  return resolved.kind === 'replayed' && results[1]?.meta.changes === 1
    ? { kind: 'updated', record: resolved.record }
    : resolved;
};
