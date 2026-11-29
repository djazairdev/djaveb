import { z } from 'zod';
import { readWorkflowPath } from './paths.ts';
import type { WorkflowPortValueType } from './schema.ts';

const dangerousFieldNames = new Set(['__proto__', 'constructor', 'prototype']);
const workflowReferenceSchema = z.string().regex(/^(?:input|steps\.[a-z][A-Za-z0-9_-]*\.output)\.[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/);

export const WorkflowTransformValueTypeSchema = z.enum([
  'string', 'number', 'boolean', 'object', 'array', 'null',
]);

export const WorkflowTransformConfigSchema = z.object({
  fields: z.array(z.object({
    name: z.string().regex(/^[a-z][a-zA-Z0-9]{0,63}$/).refine((name) => !dangerousFieldNames.has(name)),
    sourceRef: workflowReferenceSchema,
    valueType: WorkflowTransformValueTypeSchema,
  }).strict()).min(1).max(32),
  maxBytes: z.number().int().positive().max(16_384),
}).strict().superRefine((config, context) => {
  const fieldNames = config.fields.map((field) => field.name);
  if (new Set(fieldNames).size !== fieldNames.length) {
    context.addIssue({ code: 'custom', message: 'Transform output field names must be unique.', path: ['fields'] });
  }
});

const jsonSchemaType = (valueType: z.infer<typeof WorkflowTransformValueTypeSchema>): Record<string, unknown> => ({ type: valueType });

export const getWorkflowTransformOutputSchema = (config: Record<string, unknown>): Record<string, unknown> => {
  const parsed = WorkflowTransformConfigSchema.parse(config);
  return {
    type: 'object',
    properties: Object.fromEntries(parsed.fields.map((field) => [field.name, jsonSchemaType(field.valueType)])),
    required: parsed.fields.map((field) => field.name),
    additionalProperties: false,
  };
};

export const getWorkflowTransformPaths = (config: Record<string, unknown>) => {
  const parsed = WorkflowTransformConfigSchema.parse(config);
  return parsed.fields.map((field, index) => ({
    key: `fields.${index}.sourceRef`,
    path: field.sourceRef,
    valueTypes: [field.valueType as WorkflowPortValueType],
  }));
};

export const executeWorkflowTransform = (
  config: Record<string, unknown>,
  input: unknown,
  stepOutputs: ReadonlyMap<string, unknown>,
): { ok: true; output: unknown } | { ok: false; failureCode: 'INVALID_REFERENCE' | 'INVALID_RESULT' | 'OUTPUT_TOO_LARGE' } => {
  const parsed = WorkflowTransformConfigSchema.safeParse(config);
  if (!parsed.success) return { ok: false, failureCode: 'INVALID_RESULT' };
  const output: Record<string, unknown> = {};
  for (const field of parsed.data.fields) {
    const resolved = readWorkflowPath(field.sourceRef, input, stepOutputs);
    if (!resolved.ok) return { ok: false, failureCode: 'INVALID_REFERENCE' };
    const valueType = resolved.value === null ? 'null' : Array.isArray(resolved.value) ? 'array' : typeof resolved.value;
    if (valueType !== field.valueType) return { ok: false, failureCode: 'INVALID_REFERENCE' };
    Object.defineProperty(output, field.name, { value: resolved.value, enumerable: true, configurable: false, writable: false });
  }
  const serialized = JSON.stringify(output);
  if (serialized === undefined || new TextEncoder().encode(serialized).byteLength > parsed.data.maxBytes) {
    return { ok: false, failureCode: 'OUTPUT_TOO_LARGE' };
  }
  return { ok: true, output };
};
