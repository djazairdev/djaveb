import { z } from 'zod';
import { MoneySchema } from '@djaveb/core';

const TemplateNameKeySchema = z.enum([
  'workflowTemplates.order-confirmation.name',
  'workflowTemplates.appointment-confirmation.name',
  'workflowTemplates.delivery-coordination.name',
  'workflowTemplates.customer-satisfaction.name',
]);
const TemplateDescriptionKeySchema = z.enum([
  'workflowTemplates.order-confirmation.description',
  'workflowTemplates.appointment-confirmation.description',
  'workflowTemplates.delivery-coordination.description',
  'workflowTemplates.customer-satisfaction.description',
]);
const TemplateInstructionKeySchema = z.enum([
  'workflowTemplates.order-confirmation.instructions',
  'workflowTemplates.appointment-confirmation.instructions',
  'workflowTemplates.delivery-coordination.instructions',
  'workflowTemplates.customer-satisfaction.instructions',
]);
const TemplateDisclosureKeySchema = z.string().regex(/^workflowTemplates\.[a-z0-9-]+\.disclosures\.[a-z0-9-]+$/);

const TemplateInputFieldSchema = z.object({
  id: z.string().regex(/^[a-z][a-zA-Z0-9]*$/),
  valueType: z.enum(['string', 'integer', 'number', 'boolean', 'null', 'array', 'object', 'money']),
  labelKey: z.string().regex(/^workflowTemplates\.[a-z0-9-]+\.fields\.[a-zA-Z0-9]+$/),
  required: z.boolean(),
}).strict();

const sampleMatchesFieldType = (value: unknown, valueType: z.infer<typeof TemplateInputFieldSchema>['valueType']): boolean => {
  if (valueType === 'string') return typeof value === 'string';
  if (valueType === 'integer') return typeof value === 'number' && Number.isSafeInteger(value);
  if (valueType === 'number') return typeof value === 'number' && Number.isFinite(value);
  if (valueType === 'boolean') return typeof value === 'boolean';
  if (valueType === 'null') return value === null;
  if (valueType === 'array') return Array.isArray(value);
  if (valueType === 'money') return MoneySchema.safeParse(value).success;
  return typeof value === 'object' && value !== null && !Array.isArray(value);
};

export const WorkflowTemplateMetadataSchema = z.object({
  id: z.enum([
    'order-confirmation',
    'appointment-confirmation',
    'delivery-coordination',
    'customer-satisfaction',
  ]),
  version: z.number().int().positive(),
  nameKey: TemplateNameKeySchema,
  descriptionKey: TemplateDescriptionKeySchema,
  instructionKey: TemplateInstructionKeySchema,
  inputFields: z.array(TemplateInputFieldSchema),
  sampleInputs: z.record(z.string(), z.json()),
  outcomes: z.array(z.string().regex(/^[a-z][a-z0-9_]*$/)),
  instructionPolicy: z.object({
    factSource: z.literal('provided-inputs-only'),
    onAmbiguity: z.literal('uncertain'),
    onOptOut: z.literal('stop'),
    externalMutation: z.literal('none'),
    prohibitedTopicKeys: z.array(z.string()),
  }).strict(),
  testCases: z.array(z.object({
    key: z.string(),
    expectedOutcome: z.string(),
  }).strict()).min(1),
  disclosureKeys: z.array(TemplateDisclosureKeySchema),
  requiredCapabilities: z.array(z.string().regex(/^[a-z][a-zA-Z0-9]*$/)),
}).strict().superRefine((metadata, context) => {
  const templateNamespace = `workflowTemplates.${metadata.id}.`;
  for (const field of ['nameKey', 'descriptionKey', 'instructionKey'] as const) {
    if (!metadata[field].startsWith(templateNamespace)) {
      context.addIssue({ code: 'custom', path: [field], message: 'Template copy keys must use their template namespace.' });
    }
  }
  for (const [index, key] of metadata.disclosureKeys.entries()) {
    if (!key.startsWith(`${templateNamespace}disclosures.`)) {
      context.addIssue({ code: 'custom', path: ['disclosureKeys', index], message: 'Disclosure keys must use their template namespace.' });
    }
  }
  const fieldIds = new Set<string>();
  const duplicateFieldIds = new Set<string>();
  for (const [index, field] of metadata.inputFields.entries()) {
    if (!field.labelKey.startsWith(`${templateNamespace}fields.`)) {
      context.addIssue({ code: 'custom', path: ['inputFields', index, 'labelKey'], message: 'Field labels must use their template namespace.' });
    }
    if (duplicateFieldIds.has(field.id)) continue;
    if (fieldIds.has(field.id)) {
      duplicateFieldIds.add(field.id);
      context.addIssue({ code: 'custom', path: ['inputFields', index, 'id'], message: 'Input field ids must be unique.' });
    } else {
      fieldIds.add(field.id);
    }
  }
  if (duplicateFieldIds.size > 0) return;
  for (const field of metadata.inputFields) {
    const hasSample = Object.hasOwn(metadata.sampleInputs, field.id);
    if (field.required && !hasSample) {
      context.addIssue({ code: 'custom', path: ['sampleInputs', field.id], message: 'Required sample input is missing.' });
    }
    if (hasSample && !sampleMatchesFieldType(metadata.sampleInputs[field.id], field.valueType)) {
      context.addIssue({ code: 'custom', path: ['sampleInputs', field.id], message: 'Sample input does not match its declared field type.' });
    }
  }
  for (const sampleKey of Object.keys(metadata.sampleInputs)) {
    if (!fieldIds.has(sampleKey)) {
      context.addIssue({ code: 'custom', path: ['sampleInputs', sampleKey], message: 'Sample input has no declared field.' });
    }
  }
  const testKeys = new Set<string>();
  for (const [index, testCase] of metadata.testCases.entries()) {
    if (testKeys.has(testCase.key)) {
      context.addIssue({ code: 'custom', path: ['testCases', index, 'key'], message: 'Test case keys must be unique.' });
    }
    testKeys.add(testCase.key);
    if (!metadata.outcomes.includes(testCase.expectedOutcome)) {
      context.addIssue({ code: 'custom', path: ['testCases', index, 'expectedOutcome'], message: 'Expected outcome must be declared by the template.' });
    }
  }
});

export type WorkflowTemplateMetadata = z.infer<typeof WorkflowTemplateMetadataSchema>;
export type WorkflowTemplateAvailability =
  | { status: 'available'; missingRequirements: [] }
  | { status: 'unavailable'; missingRequirements: string[] };

const deepFreeze = <T>(value: T): T => {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const child of Object.values(value)) deepFreeze(child);
  return value;
};

const template = (metadata: WorkflowTemplateMetadata): WorkflowTemplateMetadata =>
  deepFreeze(WorkflowTemplateMetadataSchema.parse(metadata));

export const WorkflowTemplateCatalog: readonly WorkflowTemplateMetadata[] = deepFreeze([
  template({
    id: 'order-confirmation',
    version: 1,
    nameKey: 'workflowTemplates.order-confirmation.name',
    descriptionKey: 'workflowTemplates.order-confirmation.description',
    instructionKey: 'workflowTemplates.order-confirmation.instructions',
    inputFields: [
      { id: 'orderReference', valueType: 'string', labelKey: 'workflowTemplates.order-confirmation.fields.orderReference', required: true },
      { id: 'item', valueType: 'string', labelKey: 'workflowTemplates.order-confirmation.fields.item', required: true },
      { id: 'amount', valueType: 'money', labelKey: 'workflowTemplates.order-confirmation.fields.amount', required: true },
      { id: 'quantity', valueType: 'integer', labelKey: 'workflowTemplates.order-confirmation.fields.quantity', required: true },
      { id: 'deliveryArea', valueType: 'string', labelKey: 'workflowTemplates.order-confirmation.fields.deliveryArea', required: true },
    ],
    sampleInputs: { orderReference: 'SAMPLE-204', item: 'Linen tablecloth', amount: { amount_minor: 325000, currency: 'DZD' }, quantity: 2, deliveryArea: 'Bir Mourad Rais' },
    outcomes: ['confirmed', 'cancelled', 'correction_requested', 'uncertain', 'no_answer', 'wrong_recipient', 'opt_out', 'technical_failure', 'stopped'],
    instructionPolicy: { factSource: 'provided-inputs-only', onAmbiguity: 'uncertain', onOptOut: 'stop', externalMutation: 'none', prohibitedTopicKeys: ['medical-advice', 'unapproved-offer'] },
    testCases: [
      { key: 'confirm-explicit', expectedOutcome: 'confirmed' },
      { key: 'cancel-explicit', expectedOutcome: 'cancelled' },
      { key: 'correction-requested', expectedOutcome: 'correction_requested' },
      { key: 'ambiguous-assent', expectedOutcome: 'uncertain' },
      { key: 'no-answer', expectedOutcome: 'no_answer' },
      { key: 'wrong-recipient', expectedOutcome: 'wrong_recipient' },
      { key: 'opt-out', expectedOutcome: 'opt_out' },
      { key: 'technical-failure', expectedOutcome: 'technical_failure' },
      { key: 'stopped', expectedOutcome: 'stopped' },
    ],
    disclosureKeys: ['fictional-data', 'ai-call', 'carrier-charges', 'no-order-system-write'].map((key) => `workflowTemplates.order-confirmation.disclosures.${key}`),
    requiredCapabilities: ['cloudflareApi', 'outboundTelephony', 'voiceAgent', 'workflowExecution'],
  }),
  template({
    id: 'appointment-confirmation',
    version: 1,
    nameKey: 'workflowTemplates.appointment-confirmation.name',
    descriptionKey: 'workflowTemplates.appointment-confirmation.description',
    instructionKey: 'workflowTemplates.appointment-confirmation.instructions',
    inputFields: [
      { id: 'clinicLabel', valueType: 'string', labelKey: 'workflowTemplates.appointment-confirmation.fields.clinicLabel', required: true },
      { id: 'appointmentTime', valueType: 'string', labelKey: 'workflowTemplates.appointment-confirmation.fields.appointmentTime', required: true },
      { id: 'appointmentReference', valueType: 'string', labelKey: 'workflowTemplates.appointment-confirmation.fields.appointmentReference', required: true },
    ],
    sampleInputs: { clinicLabel: 'Sample Family Clinic', appointmentTime: '2026-12-03T09:30:00+01:00', appointmentReference: 'SYNTH-APPT-17' },
    outcomes: ['attendance_confirmed', 'reschedule_requested', 'cancelled', 'uncertain', 'no_answer', 'wrong_recipient', 'opt_out', 'technical_failure', 'stopped'],
    instructionPolicy: { factSource: 'provided-inputs-only', onAmbiguity: 'uncertain', onOptOut: 'stop', externalMutation: 'none', prohibitedTopicKeys: ['medical-advice', 'health-data', 'diagnosis', 'prescription'] },
    testCases: [
      { key: 'confirm-attendance', expectedOutcome: 'attendance_confirmed' },
      { key: 'reschedule', expectedOutcome: 'reschedule_requested' },
      { key: 'cancel', expectedOutcome: 'cancelled' },
      { key: 'uncertain', expectedOutcome: 'uncertain' },
      { key: 'wrong-recipient', expectedOutcome: 'wrong_recipient' },
      { key: 'opt-out', expectedOutcome: 'opt_out' },
      { key: 'technical-failure', expectedOutcome: 'technical_failure' },
    ],
    disclosureKeys: ['fictional-data', 'ai-call', 'carrier-charges', 'no-health-data', 'no-medical-advice', 'no-real-booking'].map((key) => `workflowTemplates.appointment-confirmation.disclosures.${key}`),
    requiredCapabilities: ['cloudflareApi', 'outboundTelephony', 'voiceAgent', 'workflowExecution'],
  }),
  template({
    id: 'delivery-coordination',
    version: 1,
    nameKey: 'workflowTemplates.delivery-coordination.name',
    descriptionKey: 'workflowTemplates.delivery-coordination.description',
    instructionKey: 'workflowTemplates.delivery-coordination.instructions',
    inputFields: [
      { id: 'parcelReference', valueType: 'string', labelKey: 'workflowTemplates.delivery-coordination.fields.parcelReference', required: true },
      { id: 'proposedWindow', valueType: 'string', labelKey: 'workflowTemplates.delivery-coordination.fields.proposedWindow', required: true },
      { id: 'sampleLocation', valueType: 'string', labelKey: 'workflowTemplates.delivery-coordination.fields.sampleLocation', required: true },
    ],
    sampleInputs: { parcelReference: 'SYNTH-PARCEL-8', proposedWindow: '2026-12-04 14:00-16:00', sampleLocation: 'Hydra' },
    outcomes: ['available', 'alternative_window_requested', 'unavailable', 'correction_requested', 'uncertain', 'no_answer', 'wrong_recipient', 'opt_out', 'technical_failure', 'stopped'],
    instructionPolicy: { factSource: 'provided-inputs-only', onAmbiguity: 'uncertain', onOptOut: 'stop', externalMutation: 'none', prohibitedTopicKeys: ['courier-dispatch', 'external-shipment-update'] },
    testCases: [
      { key: 'accept-window', expectedOutcome: 'available' },
      { key: 'alternative-window', expectedOutcome: 'alternative_window_requested' },
      { key: 'unavailable', expectedOutcome: 'unavailable' },
      { key: 'correction', expectedOutcome: 'correction_requested' },
      { key: 'uncertain', expectedOutcome: 'uncertain' },
      { key: 'wrong-recipient', expectedOutcome: 'wrong_recipient' },
      { key: 'opt-out', expectedOutcome: 'opt_out' },
    ],
    disclosureKeys: ['fictional-data', 'ai-call', 'carrier-charges', 'no-courier-dispatch'].map((key) => `workflowTemplates.delivery-coordination.disclosures.${key}`),
    requiredCapabilities: ['cloudflareApi', 'outboundTelephony', 'voiceAgent', 'workflowExecution'],
  }),
  template({
    id: 'customer-satisfaction',
    version: 1,
    nameKey: 'workflowTemplates.customer-satisfaction.name',
    descriptionKey: 'workflowTemplates.customer-satisfaction.description',
    instructionKey: 'workflowTemplates.customer-satisfaction.instructions',
    inputFields: [
      { id: 'serviceLabel', valueType: 'string', labelKey: 'workflowTemplates.customer-satisfaction.fields.serviceLabel', required: true },
      { id: 'transactionReference', valueType: 'string', labelKey: 'workflowTemplates.customer-satisfaction.fields.transactionReference', required: true },
    ],
    sampleInputs: { serviceLabel: 'Sample repair service', transactionReference: 'SYNTH-TXN-62' },
    outcomes: ['rated', 'declined', 'needs_followup', 'uncertain', 'no_answer', 'wrong_recipient', 'opt_out', 'technical_failure', 'stopped'],
    instructionPolicy: { factSource: 'provided-inputs-only', onAmbiguity: 'uncertain', onOptOut: 'stop', externalMutation: 'none', prohibitedTopicKeys: ['outbound-sales', 'unrequested-marketing'] },
    testCases: [
      { key: 'rating-1', expectedOutcome: 'rated' },
      { key: 'rating-5', expectedOutcome: 'rated' },
      { key: 'declined', expectedOutcome: 'declined' },
      { key: 'follow-up-requested', expectedOutcome: 'needs_followup' },
      { key: 'out-of-range-rating', expectedOutcome: 'uncertain' },
      { key: 'uncertain', expectedOutcome: 'uncertain' },
      { key: 'opt-out', expectedOutcome: 'opt_out' },
    ],
    disclosureKeys: ['fictional-data', 'ai-call', 'carrier-charges', 'no-outbound-sales', 'bounded-rating-1-to-5'].map((key) => `workflowTemplates.customer-satisfaction.disclosures.${key}`),
    requiredCapabilities: ['cloudflareApi', 'outboundTelephony', 'voiceAgent', 'workflowExecution'],
  }),
]);

export const findWorkflowTemplateVersion = (
  catalog: readonly WorkflowTemplateMetadata[],
  id: string,
  version: number,
): { status: 'found'; template: WorkflowTemplateMetadata } | { status: 'missing' | 'duplicate' } => {
  const matches = catalog.filter((entry) => entry.id === id && entry.version === version);
  if (matches.length === 0) return { status: 'missing' };
  if (matches.length > 1) return { status: 'duplicate' };
  return { status: 'found', template: matches[0] as WorkflowTemplateMetadata };
};

export const getWorkflowTemplateAvailability = (
  metadata: WorkflowTemplateMetadata,
  readiness: {
    outboundRoute: 'verified' | 'unverified';
    workflowExecutors: 'verified' | 'unverified';
    capabilities: Readonly<Record<string, 'verified' | 'unavailable'>>;
  },
): WorkflowTemplateAvailability => {
  const missingRequirements = metadata.requiredCapabilities.filter((capability) => readiness.capabilities[capability] !== 'verified');
  if (readiness.outboundRoute !== 'verified') missingRequirements.push('outboundRoute');
  if (readiness.workflowExecutors !== 'verified') missingRequirements.push('workflowExecutors');
  return missingRequirements.length === 0
    ? { status: 'available', missingRequirements: [] }
    : { status: 'unavailable', missingRequirements };
};
