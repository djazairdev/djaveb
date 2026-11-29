import { MoneySchema } from '@djaveb/core';
import { z } from 'zod';
import { OrderStateSchema } from '../orders/schema.ts';
import type { WorkflowNodeContract } from './validation.ts';
import type { WorkflowPort } from './schema.ts';

const workflowPathSchema = z.string().regex(/^(?:input|steps\.[a-z][A-Za-z0-9_-]*\.output)\.[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/);
const readConfigSchema = z.object({ recordIdRef: workflowPathSchema }).strict();
const updateConfigSchema = z.object({
  recordIdRef: workflowPathSchema,
  expectedVersionRef: workflowPathSchema,
  state: OrderStateSchema.refine((state) => state !== 'NEW'),
}).strict();
const recordSchema = z.object({
  id: z.string().min(1).max(128),
  reference: z.string().min(1).max(48),
  productName: z.string().min(1).max(120),
  quantity: z.number().int().min(1).max(99),
  total: MoneySchema,
  state: OrderStateSchema,
  version: z.number().int().positive(),
  createdAt: z.number().int().nonnegative(),
}).strict();
const readResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('found'), record: recordSchema }).strict(),
  z.object({ status: z.literal('not_found') }).strict(),
]);
const updateResultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.enum(['updated', 'replayed']), record: recordSchema }).strict(),
  z.object({ status: z.enum(['not_found', 'version_conflict', 'idempotency_conflict', 'unavailable']) }).strict(),
]);
const port = (id: string, valueType: WorkflowPort['valueType']): WorkflowPort => ({ id, valueType });
const recordOutputSchema = z.toJSONSchema(readResultSchema) as Record<string, unknown>;

export const WorkflowRecordReadConfigSchema = readConfigSchema;
export const WorkflowRecordUpdateConfigSchema = updateConfigSchema;
export const WorkflowRecordReadResultSchema = readResultSchema;
export const WorkflowRecordUpdateResultSchema = updateResultSchema;

export const WorkflowRecordNodeRegistry: readonly WorkflowNodeContract[] = [
  {
    type: 'data.read_record',
    version: 1,
    isTrigger: false,
    isTerminal: false,
    configSchema: readConfigSchema,
    inputs: [port('context', 'object')],
    outputs: [port('record', 'object')],
    mutuallyExclusiveOutputPorts: [],
    outputSchema: recordOutputSchema,
    pathConfigKeys: [],
    pathConfigValueTypes: {},
    resourceUsage: { aiCalls: 0, calls: 0 },
    resolvePathConfigs: (config) => [{
      key: 'recordIdRef',
      path: readConfigSchema.parse(config).recordIdRef,
      valueTypes: ['string'],
    }],
  },
  {
    type: 'data.update_record',
    version: 1,
    isTrigger: false,
    isTerminal: false,
    configSchema: updateConfigSchema,
    inputs: [port('context', 'object')],
    outputs: [port('result', 'object')],
    mutuallyExclusiveOutputPorts: [],
    outputSchema: z.toJSONSchema(updateResultSchema) as Record<string, unknown>,
    pathConfigKeys: [],
    pathConfigValueTypes: {},
    resourceUsage: { aiCalls: 0, calls: 0 },
    hasSideEffects: true,
    resolvePathConfigs: (config) => {
      const parsed = updateConfigSchema.parse(config);
      return [
        { key: 'recordIdRef', path: parsed.recordIdRef, valueTypes: ['string'] },
        { key: 'expectedVersionRef', path: parsed.expectedVersionRef, valueTypes: ['number'] },
      ];
    },
  },
];
