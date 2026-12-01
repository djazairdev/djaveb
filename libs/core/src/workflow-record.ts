import { z } from 'zod';

export const WorkflowRunStatusSchema = z.enum([
  'created', 'validated', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'uncertain',
]);

export const WorkflowStepRecordSchema = z.object({
  nodeId: z.string(),
  nodeType: z.string(),
  status: z.enum(['succeeded', 'failed', 'uncertain']),
  selectedPort: z.string().optional(),
  output: z.json().optional(),
  failureCode: z.enum([
    'INVALID_REFERENCE', 'INVALID_RESULT', 'INVALID_GRAPH', 'OUTPUT_TOO_LARGE',
    'EXECUTOR_MISSING', 'EXECUTOR_FAILED', 'EXECUTOR_TIMEOUT', 'EXECUTOR_CANCELLED', 'SIDE_EFFECT_OUTCOME_UNKNOWN',
  ]).optional(),
}).strict();

export const WorkflowRunRecordSchema = z.object({
  runId: z.string(),
  workflowId: z.string(),
  workflowVersion: z.number().int().positive(),
  status: WorkflowRunStatusSchema,
  stateTransitions: z.array(WorkflowRunStatusSchema),
  steps: z.array(WorkflowStepRecordSchema),
  result: z.json().optional(),
  failureCode: z.enum([
    'INVALID_RUN_ID', 'INVALID_LIMITS', 'INVALID_DEFINITION', 'INVALID_INPUT', 'INVALID_REFERENCE',
    'INVALID_RESULT', 'INVALID_GRAPH', 'OUTPUT_TOO_LARGE', 'EXECUTOR_MISSING', 'EXECUTOR_FAILED',
    'EXECUTOR_TIMEOUT', 'EXECUTOR_CANCELLED', 'SIDE_EFFECT_OUTCOME_UNKNOWN',
  ]).optional(),
}).strict();

export type WorkflowRunRecord = z.infer<typeof WorkflowRunRecordSchema>;
export type WorkflowStepRecord = z.infer<typeof WorkflowStepRecordSchema>;
export type WorkflowRunFailureCode = NonNullable<WorkflowRunRecord['failureCode']>;
