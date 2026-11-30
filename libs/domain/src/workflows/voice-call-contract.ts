import { z } from 'zod';
import { WorkflowTemplateCatalog } from './catalog.ts';
import type { WorkflowNodeContract } from './validation.ts';
import type { WorkflowPort } from './schema.ts';

export const VoiceCallOutcomeSchema = z.enum([
  'confirmed',
  'cancelled',
  'correction_requested',
  'uncertain',
  'no_answer',
  'wrong_recipient',
  'opt_out',
  'technical_failure',
  'stopped',
  'attendance_confirmed',
  'reschedule_requested',
  'available',
  'alternative_window_requested',
  'unavailable',
  'rated',
  'declined',
  'needs_followup',
]);

export const VoiceCallReasonCodeSchema = z.enum([
  'completed',
  'no_answer',
  'wrong_recipient',
  'opt_out',
  'provider_timeout',
  'provider_rejected',
  'local_stop',
  'result_uncertain',
]);

export const VoiceCallResultSchema = z.object({
  runId: z.string().min(1).max(128),
  attemptId: z.string().min(1).max(128),
  templateId: z.enum([
    'order-confirmation',
    'appointment-confirmation',
    'delivery-coordination',
    'customer-satisfaction',
  ]),
  templateVersion: z.number().int().positive(),
  status: VoiceCallOutcomeSchema,
  reasonCode: VoiceCallReasonCodeSchema,
  durationMs: z.number().int().safe().nonnegative().max(180_000),
  mode: z.literal('outbound'),
}).strict().superRefine((result, context) => {
  const template = WorkflowTemplateCatalog.find((candidate) =>
    candidate.id === result.templateId && candidate.version === result.templateVersion);
  if (template === undefined) {
    context.addIssue({ code: 'custom', path: ['templateVersion'], message: 'Template version is not registered.' });
  } else if (!template.outcomes.includes(result.status)) {
    context.addIssue({ code: 'custom', path: ['status'], message: 'Outcome is not declared for the selected template version.' });
  }
  const statusByReason: Record<z.infer<typeof VoiceCallReasonCodeSchema>, readonly z.infer<typeof VoiceCallOutcomeSchema>[]> = {
    completed: [
      'confirmed', 'cancelled', 'correction_requested', 'attendance_confirmed',
      'reschedule_requested', 'available', 'alternative_window_requested', 'unavailable', 'rated',
      'declined', 'needs_followup',
    ],
    no_answer: ['no_answer'],
    wrong_recipient: ['wrong_recipient'],
    opt_out: ['opt_out'],
    provider_timeout: ['technical_failure'],
    provider_rejected: ['technical_failure'],
    local_stop: ['stopped'],
    result_uncertain: ['uncertain'],
  };
  if (!statusByReason[result.reasonCode].includes(result.status)) {
    context.addIssue({ code: 'custom', path: ['reasonCode'], message: 'Reason code does not match the normalized call outcome.' });
  }
});

export const VoiceCallNodeConfigSchema = z.object({
  templateId: z.enum([
    'order-confirmation',
    'appointment-confirmation',
    'delivery-coordination',
    'customer-satisfaction',
  ]),
  templateVersion: z.number().int().positive(),
  agentVersion: z.string().regex(/^[a-z][a-z0-9-]{0,63}$/),
  direction: z.literal('outbound'),
  inputRef: z.literal('input'),
}).strict().superRefine((config, context) => {
  const template = WorkflowTemplateCatalog.find((candidate) =>
    candidate.id === config.templateId && candidate.version === config.templateVersion);
  if (template === undefined) {
    context.addIssue({ code: 'custom', path: ['templateVersion'], message: 'Template version is not registered.' });
  }
});

const port = (id: string, valueType: WorkflowPort['valueType']): WorkflowPort => ({ id, valueType });

export const VoiceCallTemplateContract: WorkflowNodeContract = {
  type: 'voice.call',
  version: 1,
  isTrigger: false,
  isTerminal: false,
  configSchema: VoiceCallNodeConfigSchema,
  inputs: [port('context', 'object')],
  outputs: [port('result', 'object')],
  mutuallyExclusiveOutputPorts: [],
  outputSchema: z.toJSONSchema(VoiceCallResultSchema) as Record<string, unknown>,
  pathConfigKeys: [],
  pathConfigValueTypes: {},
  resourceUsage: { aiCalls: 1, calls: 1 },
  hasSideEffects: true,
  parseOutput: (value) => VoiceCallResultSchema.safeParse(value),
};
