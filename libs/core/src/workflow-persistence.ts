import { z } from 'zod';
import { WorkflowRunRecordSchema } from './workflow-record.ts';

export const WorkflowDurableStepSchema = z.object({
  nodeId: z.string().min(1).max(128),
  nodeType: z.string().min(1).max(128),
  status: z.enum(['started', 'succeeded', 'failed', 'uncertain']),
  sideEffecting: z.boolean(),
  idempotencyKey: z.string().min(1).max(128),
  selectedPort: z.string().max(128).optional(),
  output: z.json().optional(),
  failureCode: z.string().min(1).max(128).optional(),
}).strict();

export const WorkflowDurableRunSchema = z.object({
  organizationId: z.string().min(1).max(128),
  runId: z.string().min(1).max(128),
  version: z.number().int().positive().safe(),
  snapshot: WorkflowRunRecordSchema,
  updatedAt: z.number().int().nonnegative().safe(),
}).strict().refine((run) => run.snapshot.runId === run.runId, 'Snapshot run ID must match its durable run.');

export const WorkflowDurableEventSchema = z.object({
  organizationId: z.string().min(1).max(128),
  runId: z.string().min(1).max(128),
  eventId: z.string().min(1).max(128),
  expectedVersion: z.number().int().positive().safe(),
  snapshot: WorkflowRunRecordSchema,
  step: WorkflowDurableStepSchema.optional(),
  updatedAt: z.number().int().nonnegative().safe(),
}).strict().refine((event) => event.snapshot.runId === event.runId, 'Snapshot run ID must match its durable run.');

export type WorkflowDurableStep = z.infer<typeof WorkflowDurableStepSchema>;
export type WorkflowDurableRun = z.infer<typeof WorkflowDurableRunSchema>;
export type WorkflowDurableEvent = z.infer<typeof WorkflowDurableEventSchema>;

export type WorkflowDurableMutationResult =
  | { kind: 'updated' | 'replayed'; run: WorkflowDurableRun }
  | { kind: 'not_found' | 'version_conflict' | 'idempotency_conflict' | 'invalid' };

export const isAllowedDurableTransition = (from: string, to: string): boolean => {
  const allowed: Readonly<Record<string, readonly string[]>> = {
    created: ['validated', 'failed', 'cancelled'],
    validated: ['running', 'failed', 'cancelled'],
    running: ['running', 'waiting', 'succeeded', 'failed', 'cancelled', 'uncertain'],
    waiting: ['running', 'failed', 'cancelled', 'uncertain'],
    uncertain: [],
    succeeded: [],
    failed: [],
    cancelled: [],
  };
  return allowed[from]?.includes(to) ?? false;
};
