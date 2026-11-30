import { z } from 'zod';
import type { WorkflowNodeContract } from './validation.ts';
import type { WorkflowPort } from './schema.ts';
import {
  getWorkflowTransformOutputSchema,
  getWorkflowTransformPaths,
  WorkflowTransformConfigSchema,
} from './transform.ts';

const referenceSchema = z.string().regex(/^(?:input|steps\.[a-z][A-Za-z0-9_-]*\.output)\.[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)*$/);
const portSchema = z.string().regex(/^[a-z][a-zA-Z0-9_-]{0,63}$/);
const manualConfigSchema = z.object({}).strict();
const conditionConfigSchema = z.object({ valueRef: referenceSchema }).strict();
const switchConfigSchema = z.object({
  valueRef: referenceSchema,
  cases: z.array(portSchema).min(1).max(32),
  defaultPort: portSchema,
}).strict().superRefine((config, context) => {
  if (new Set(config.cases).size !== config.cases.length) {
    context.addIssue({ code: 'custom', message: 'Switch cases must be unique.', path: ['cases'] });
  }
  if (config.cases.includes(config.defaultPort)) {
    context.addIssue({ code: 'custom', message: 'The switch fallback cannot duplicate a case.', path: ['defaultPort'] });
  }
});
const endConfigSchema = z.union([
  z.object({ result: z.json() }).strict(),
  z.object({ resultRef: referenceSchema }).strict(),
]);

const port = (id: string, valueType: WorkflowPort['valueType']): WorkflowPort => ({ id, valueType });
const outputObjectSchema = (property: Record<string, unknown>): Record<string, unknown> => ({
  type: 'object',
  properties: { value: property },
  required: ['value'],
  additionalProperties: false,
});
const resourceUsage = { aiCalls: 0, calls: 0 };

const switchPorts = (config: Record<string, unknown>): {
  inputs: readonly WorkflowPort[];
  outputs: readonly WorkflowPort[];
  mutuallyExclusiveOutputPorts: readonly string[];
} => {
  const parsed = switchConfigSchema.parse(config);
  const branches = [...parsed.cases, parsed.defaultPort];
  return {
    inputs: [port('context', 'object')],
    outputs: branches.map((branch) => port(branch, 'object')),
    mutuallyExclusiveOutputPorts: branches,
  };
};

export const CoreWorkflowNodeRegistry: readonly WorkflowNodeContract[] = [
  {
    type: 'trigger.manual',
    version: 1,
    isTrigger: true,
    isTerminal: false,
    configSchema: manualConfigSchema,
    inputs: [],
    outputs: [port('next', 'object')],
    mutuallyExclusiveOutputPorts: [],
    outputSchema: { type: 'object', additionalProperties: true },
    pathConfigKeys: [],
    pathConfigValueTypes: {},
    resourceUsage,
  },
  {
    type: 'logic.condition',
    version: 1,
    isTrigger: false,
    isTerminal: false,
    configSchema: conditionConfigSchema,
    inputs: [port('context', 'object')],
    outputs: [port('true', 'object'), port('false', 'object')],
    mutuallyExclusiveOutputPorts: ['true', 'false'],
    outputSchema: outputObjectSchema({ type: 'boolean' }),
    pathConfigKeys: ['valueRef'],
    pathConfigValueTypes: { valueRef: 'boolean' },
    resourceUsage,
  },
  {
    type: 'logic.switch',
    version: 1,
    isTrigger: false,
    isTerminal: false,
    configSchema: switchConfigSchema,
    inputs: [port('context', 'object')],
    outputs: [],
    mutuallyExclusiveOutputPorts: [],
    outputSchema: outputObjectSchema({ type: 'string' }),
    pathConfigKeys: ['valueRef'],
    pathConfigValueTypes: { valueRef: 'string' },
    resourceUsage,
    resolvePorts: switchPorts,
  },
  {
    type: 'data.transform',
    version: 1,
    isTrigger: false,
    isTerminal: false,
    configSchema: WorkflowTransformConfigSchema,
    inputs: [port('context', 'object')],
    outputs: [port('output', 'object')],
    mutuallyExclusiveOutputPorts: [],
    outputSchema: { type: 'object', additionalProperties: false },
    pathConfigKeys: [],
    pathConfigValueTypes: {},
    resourceUsage,
    resolvePathConfigs: getWorkflowTransformPaths,
    resolveOutputSchema: getWorkflowTransformOutputSchema,
  },
  {
    type: 'control.end',
    version: 1,
    isTrigger: false,
    isTerminal: true,
    configSchema: endConfigSchema,
    inputs: [port('result', 'object')],
    outputs: [],
    mutuallyExclusiveOutputPorts: [],
    outputSchema: {},
    pathConfigKeys: ['resultRef'],
    pathConfigValueTypes: { resultRef: ['string', 'number', 'boolean', 'object', 'array', 'null'] },
    resourceUsage,
  },
];
