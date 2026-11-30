import {
  findWorkflowSyntheticOrder,
  mutateWorkflowSyntheticOrderState,
} from '@djaveb/db/repositories';
import type { AsyncWorkflowExecutionContext, AsyncWorkflowExecutors } from '@djaveb/domain/workflows';
import {
  readWorkflowPath,
  runWorkflowAsync,
  WorkflowRunCommandSchema,
  WorkflowRecordReadConfigSchema,
  WorkflowRecordUpdateConfigSchema,
} from '@djaveb/domain/workflows';
import type { WorkflowRunCommand, WorkflowRunRecord, WorkflowValidationLimits } from '@djaveb/domain/workflows';

const resolveStringReference = (path: string, context: AsyncWorkflowExecutionContext): string | undefined => {
  const result = readWorkflowPath(path, context.input, context.stepOutputs);
  return result.ok && typeof result.value === 'string' ? result.value : undefined;
};

const resolveVersionReference = (path: string, context: AsyncWorkflowExecutionContext): number | undefined => {
  const result = readWorkflowPath(path, context.input, context.stepOutputs);
  return result.ok && typeof result.value === 'number' && Number.isSafeInteger(result.value)
    ? result.value
    : undefined;
};

const createIdempotencyKey = async (runId: string, nodeId: string): Promise<string> => {
  const value = new TextEncoder().encode(`${runId}\u0000${nodeId}`);
  const digest = await crypto.subtle.digest('SHA-256', value);
  return `workflow:${Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
};

export const createWorkflowRecordExecutors = (
  database: D1Database,
  organizationId: string,
): AsyncWorkflowExecutors => ({
  'data.read_record@1': {
    timeoutMs: 5_000,
    execute: async (context, signal) => {
      if (signal.aborted) throw new Error('Workflow record read was cancelled.');
      const config = WorkflowRecordReadConfigSchema.parse(context.node.config);
      const recordId = resolveStringReference(config.recordIdRef, context);
      if (recordId === undefined) return { status: 'not_found' };
      const record = await findWorkflowSyntheticOrder(database, organizationId, recordId);
      return record === null ? { status: 'not_found' } : { status: 'found', record };
    },
  },
  'data.update_record@1': {
    timeoutMs: 5_000,
    execute: async (context, signal) => {
      if (signal.aborted) throw new Error('Workflow record update was cancelled.');
      const config = WorkflowRecordUpdateConfigSchema.parse(context.node.config);
      const recordId = resolveStringReference(config.recordIdRef, context);
      const expectedVersion = resolveVersionReference(config.expectedVersionRef, context);
      if (recordId === undefined || expectedVersion === undefined) return { status: 'unavailable' };
      const idempotencyKey = await createIdempotencyKey(context.runId, context.nodeId);
      if (signal.aborted) throw new Error('Workflow record update was cancelled.');
      const result = await mutateWorkflowSyntheticOrderState(database, {
        organizationId,
        recordId,
        expectedVersion,
        idempotencyKey,
        nextState: config.state,
        updatedAt: Date.now(),
      });
      if (result.kind === 'updated' || result.kind === 'replayed') {
        return { status: result.kind, record: result.record };
      }
      return { status: result.kind };
    },
  },
});

export const runWorkflowWithRecordExecutors = async (
  database: D1Database,
  organizationId: string,
  command: WorkflowRunCommand,
  limits: WorkflowValidationLimits,
  signal?: AbortSignal,
): Promise<WorkflowRunRecord> => {
  const parsedCommand = WorkflowRunCommandSchema.safeParse(command);
  return runWorkflowAsync(
    parsedCommand.success ? parsedCommand.data : command,
    limits,
    createWorkflowRecordExecutors(database, organizationId),
    signal,
  );
};
