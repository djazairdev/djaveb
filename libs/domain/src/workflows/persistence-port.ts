import {
  WorkflowDurableEventSchema,
  type WorkflowDurableEvent,
  type WorkflowDurableMutationResult,
  type WorkflowDurableRun,
  type WorkflowDurableStep,
} from '@djaveb/core/workflow-persistence';
import { VoiceCallResultSchema } from './voice-call-contract.ts';

export interface WorkflowPersistencePort {
  create(run: Omit<WorkflowDurableRun, 'version'>): Promise<WorkflowDurableRun | null>;
  get(organizationId: string, runId: string): Promise<WorkflowDurableRun | null>;
  list(organizationId: string, limit: number, offset: number): Promise<WorkflowDurableRun[]>;
  listSteps(organizationId: string, runId: string): Promise<WorkflowDurableStep[]>;
  append(event: WorkflowDurableEvent): Promise<WorkflowDurableMutationResult>;
  recoverInterrupted(organizationId: string, updatedAt: number): Promise<number>;
}

const containsSensitivePayloadKey = (value: unknown): boolean => {
  if (Array.isArray(value)) return value.some(containsSensitivePayloadKey);
  if (typeof value !== 'object' || value === null) return false;
  return Object.entries(value).some(([key, nested]) => {
    const normalized = key.toLowerCase().replaceAll(/[^a-z]/g, '');
    return normalized.startsWith('transcript') || normalized.includes('audio') || normalized.startsWith('recording')
      || containsSensitivePayloadKey(nested);
  });
};

const validateVoiceCallOutput = (runId: string, nodeType: string, status: string, output: unknown): boolean => {
  if (nodeType !== 'voice.call') return true;
  if (status === 'started') return output === undefined;
  if (output === undefined) return status !== 'succeeded';
  const result = VoiceCallResultSchema.safeParse(output);
  return result.success && result.data.runId === runId;
};

export const validateWorkflowPersistenceEvent = (value: unknown):
  { ok: true; event: WorkflowDurableEvent } | { ok: false } => {
  const parsed = WorkflowDurableEventSchema.safeParse(value);
  if (!parsed.success) return { ok: false };
  const event = parsed.data;
  const eventStepIsValid = event.step === undefined
    || (event.step.nodeType !== 'voice.call' || event.step.sideEffecting)
      && validateVoiceCallOutput(event.runId, event.step.nodeType, event.step.status, event.step.output);
  const snapshotStepsAreValid = event.snapshot.steps.every((step) =>
    validateVoiceCallOutput(event.runId, step.nodeType, step.status, step.output));
  const payloads = [event.snapshot.result, ...event.snapshot.steps.map((step) => step.output), event.step?.output];
  if (!eventStepIsValid || !snapshotStepsAreValid || payloads.some(containsSensitivePayloadKey)) return { ok: false };
  return { ok: true, event };
};
