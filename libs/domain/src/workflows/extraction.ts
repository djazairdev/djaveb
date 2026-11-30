import { z } from 'zod';
import type { WorkflowNodeContract } from './validation.ts';
import type { WorkflowPort } from './schema.ts';

export const StructuredExtractionRequestSchema = z.object({
  sourceText: z.string().min(1).max(8_192),
  outputSchema: z.record(z.string(), z.json()),
}).strict().superRefine((request, context) => {
  if (new TextEncoder().encode(JSON.stringify(request.outputSchema)).byteLength > 8_192) {
    context.addIssue({ code: 'custom', path: ['outputSchema'], message: 'Extraction schema exceeds its size limit.' });
  }
});

export const StructuredExtractionProviderResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('extracted'), value: z.json() }).strict(),
  z.object({ status: z.literal('ambiguous'), reasonCode: z.literal('ambiguous') }).strict(),
  z.object({ status: z.literal('unavailable'), reasonCode: z.literal('provider_unavailable') }).strict(),
]);

export const StructuredExtractionResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('extracted'), value: z.json() }).strict(),
  z.object({
    status: z.literal('abstained'),
    reasonCode: z.enum(['ambiguous', 'provider_unavailable', 'invalid_provider_response', 'invalid_extracted_value']),
  }).strict(),
]);

export type StructuredExtractionResult = z.infer<typeof StructuredExtractionResultSchema>;

const workflowPathSchema = z.string().regex(/^(?:input|steps\.[a-z][A-Za-z0-9_-]*\.output)\.[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/);

export const StructuredExtractionNodeConfigSchema = z.object({
  sourceTextRef: workflowPathSchema,
  outputSchema: z.record(z.string(), z.json()),
}).strict().superRefine((config, context) => {
  if (new TextEncoder().encode(JSON.stringify(config.outputSchema)).byteLength > 8_192) {
    context.addIssue({ code: 'custom', path: ['outputSchema'], message: 'Extraction schema exceeds its size limit.' });
  }
  if (config.outputSchema.type !== 'object') {
    context.addIssue({ code: 'custom', path: ['outputSchema', 'type'], message: 'Extraction output schema must describe an object.' });
  }
  try {
    z.fromJSONSchema(config.outputSchema);
  } catch {
    context.addIssue({ code: 'custom', path: ['outputSchema'], message: 'Extraction output schema is unsupported.' });
  }
});

const port = (id: string, valueType: WorkflowPort['valueType']): WorkflowPort => ({ id, valueType });

const extractionOutputSchema = (config: Record<string, unknown>): Record<string, unknown> => {
  const parsed = StructuredExtractionNodeConfigSchema.parse(config);
  return {
    anyOf: [
      {
        type: 'object',
        properties: { status: { const: 'extracted' }, value: parsed.outputSchema },
        required: ['status', 'value'],
        additionalProperties: false,
      },
      {
        type: 'object',
        properties: {
          status: { const: 'abstained' },
          reasonCode: { enum: ['ambiguous', 'provider_unavailable', 'invalid_provider_response', 'invalid_extracted_value'] },
        },
        required: ['status', 'reasonCode'],
        additionalProperties: false,
      },
    ],
  };
};

export const StructuredExtractionNodeRegistry: readonly WorkflowNodeContract[] = [{
  type: 'data.extract',
  version: 1,
  isTrigger: false,
  isTerminal: false,
  configSchema: StructuredExtractionNodeConfigSchema,
  inputs: [port('context', 'object')],
  outputs: [port('result', 'object')],
  mutuallyExclusiveOutputPorts: [],
  outputSchema: { type: 'object', additionalProperties: false },
  pathConfigKeys: [],
  pathConfigValueTypes: {},
  resourceUsage: { aiCalls: 1, calls: 0 },
  hasSideEffects: true,
  resolvePathConfigs: (config) => [{
    key: 'sourceTextRef',
    path: StructuredExtractionNodeConfigSchema.parse(config).sourceTextRef,
    valueTypes: ['string'],
  }],
  resolveOutputSchema: extractionOutputSchema,
}];

export const normalizeStructuredExtractionResponse = (
  response: unknown,
  outputSchema: Record<string, unknown>,
): StructuredExtractionResult => {
  try {
    if (new TextEncoder().encode(JSON.stringify(response)).byteLength > 16_384) {
      return { status: 'abstained', reasonCode: 'invalid_provider_response' };
    }
  } catch {
    return { status: 'abstained', reasonCode: 'invalid_provider_response' };
  }
  const parsed = StructuredExtractionProviderResponseSchema.safeParse(response);
  if (!parsed.success) return { status: 'abstained', reasonCode: 'invalid_provider_response' };
  if (parsed.data.status === 'ambiguous') return { status: 'abstained', reasonCode: 'ambiguous' };
  if (parsed.data.status === 'unavailable') return { status: 'abstained', reasonCode: 'provider_unavailable' };
  try {
    const valueSchema = z.fromJSONSchema(outputSchema);
    const value = valueSchema.safeParse(parsed.data.value);
    if (!value.success) return { status: 'abstained', reasonCode: 'invalid_extracted_value' };
    const jsonValue = z.json().safeParse(value.data);
    if (!jsonValue.success || new TextEncoder().encode(JSON.stringify(jsonValue.data)).byteLength > 16_384) {
      return { status: 'abstained', reasonCode: 'invalid_extracted_value' };
    }
    return { status: 'extracted', value: jsonValue.data };
  } catch {
    return { status: 'abstained', reasonCode: 'invalid_extracted_value' };
  }
};
