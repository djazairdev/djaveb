import { z } from 'zod';
import { CallAuthorizationDecisionSchema, UnavailableQuotaSchema } from './call-authorization-policy.ts';
import { OrderConfirmationInputSchema } from './order-confirmation-workflow.ts';

export const WorkflowRunCreateRequestSchema = z.object({
  workflowId: z.literal('order-confirmation'),
  workflowVersion: z.literal(1),
  input: OrderConfirmationInputSchema,
}).strict();

export const WorkflowApiRunLifecycleStatusSchema = z.enum([
  'created',
  'validated',
  'awaiting_authorization',
  'queued',
  'running',
  'waiting',
  'succeeded',
  'failed',
  'cancelled',
  'uncertain',
]);

export const WorkflowApiRunFailureSchema = z.object({
  code: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/),
}).strict();

export const WorkflowApiRunSnapshotV1Schema = z.object({
  schemaVersion: z.literal(1),
  runId: z.string().min(1).max(128),
  workflowId: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  workflowVersion: z.number().int().positive(),
  status: WorkflowApiRunLifecycleStatusSchema,
  result: z.json().optional(),
  failure: WorkflowApiRunFailureSchema.optional(),
}).strict().superRefine((snapshot, context) => {
  if (Object.hasOwn(snapshot, 'result') && snapshot.status !== 'succeeded') {
    context.addIssue({ code: 'custom', path: ['result'], message: 'Only a succeeded API run can expose a final result.' });
  }
  if (snapshot.failure !== undefined && snapshot.status !== 'failed' && snapshot.status !== 'uncertain') {
    context.addIssue({ code: 'custom', path: ['failure'], message: 'Failure details require a failed or uncertain API run.' });
  }
});

export const WorkflowCallAttemptStatusSchema = z.enum([
  'reserved',
  'dial_requested',
  'dialing',
  'connected',
  'ended',
  'unknown',
]);

export const WorkflowApiRunStepSchema = z.object({
  nodeId: z.string().min(1).max(128),
  nodeType: z.string().min(1).max(128),
  status: z.enum(['succeeded', 'failed', 'uncertain']),
  selectedPort: z.string().max(128).optional(),
  failureCode: z.string().regex(/^[A-Z][A-Z0-9_]{0,63}$/).optional(),
}).strict();

export const WorkflowApiRunHistoryResponseSchema = z.object({
  runs: z.array(WorkflowApiRunSnapshotV1Schema),
}).strict();

export const WorkflowApiRunDetailResponseSchema = z.object({
  run: WorkflowApiRunSnapshotV1Schema,
  steps: z.array(WorkflowApiRunStepSchema),
}).strict();

export const WorkflowApiRunResponseSchema = z.object({
  run: WorkflowApiRunSnapshotV1Schema,
}).strict();

export const WorkflowRunAuthorizationDeniedResponseSchema = z.object({
  error: z.object({
    code: z.literal('CALL_AUTHORIZATION_DENIED'),
    message: z.string().min(1),
  }).strict(),
  authorization: CallAuthorizationDecisionSchema,
  quota: UnavailableQuotaSchema,
}).strict();

export type WorkflowApiRunLifecycleStatus = z.infer<typeof WorkflowApiRunLifecycleStatusSchema>;
export type WorkflowApiRunSnapshotV1 = z.infer<typeof WorkflowApiRunSnapshotV1Schema>;
export type WorkflowCallAttemptStatus = z.infer<typeof WorkflowCallAttemptStatusSchema>;
export type WorkflowApiRunStep = z.infer<typeof WorkflowApiRunStepSchema>;

const lifecycleTransitions: Readonly<Record<WorkflowApiRunLifecycleStatus, readonly WorkflowApiRunLifecycleStatus[]>> = {
  created: ['validated', 'failed', 'cancelled'],
  validated: ['awaiting_authorization', 'queued', 'failed', 'cancelled'],
  awaiting_authorization: ['queued', 'failed', 'cancelled'],
  queued: ['running', 'failed', 'cancelled'],
  running: ['waiting', 'succeeded', 'failed', 'cancelled', 'uncertain'],
  waiting: ['running', 'succeeded', 'failed', 'cancelled', 'uncertain'],
  succeeded: [],
  failed: [],
  cancelled: [],
  uncertain: ['succeeded', 'failed'],
};

export const isWorkflowApiRunTransitionAllowed = (
  from: WorkflowApiRunLifecycleStatus,
  to: WorkflowApiRunLifecycleStatus,
): boolean => lifecycleTransitions[from].includes(to);
