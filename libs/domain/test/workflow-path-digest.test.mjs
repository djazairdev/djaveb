import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { canonicalWorkflowJson, publishWorkflow, resolveWorkflowPath, validateWorkflowDefinition } from '../src/workflows/index.ts';

const limits = { maxNodes: 4, maxEdges: 3, maxAiCalls: 1, maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600 };
const trigger = { id: 'start', type: 'trigger.manual', version: 1, config: {}, inputs: [], outputs: [{ id: 'next', valueType: 'string' }] };
const action = { id: 'action', type: 'workflow.action', version: 1, config: { reference: 'input.orderReference' }, inputs: [{ id: 'next', valueType: 'string' }], outputs: [{ id: 'result', valueType: 'object' }] };
const terminal = { id: 'finish', type: 'control.end', version: 1, config: {}, inputs: [{ id: 'result', valueType: 'object' }], outputs: [] };
const definition = {
  schemaVersion: 1,
  workflowId: 'sample-workflow',
  workflowVersion: 1,
  inputSchema: { type: 'object', properties: { orderReference: { type: 'string' } }, required: ['orderReference'], additionalProperties: false },
  outputSchema: { type: 'object', properties: { status: { type: 'string' } }, required: ['status'], additionalProperties: false },
  policy: { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600 },
  nodes: [trigger, action, terminal],
  edges: [
    { from: 'start', fromPort: 'next', to: 'action', toPort: 'next' },
    { from: 'action', fromPort: 'result', to: 'finish', toPort: 'result' },
  ],
};
const registry = [
  { type: 'trigger.manual', version: 1, isTrigger: true, isTerminal: false, configSchema: z.object({}).strict(), inputs: [], outputs: trigger.outputs, mutuallyExclusiveOutputPorts: [], outputSchema: {}, pathConfigKeys: [], pathConfigValueTypes: {}, resourceUsage: { aiCalls: 0, calls: 0 } },
  { type: 'workflow.action', version: 1, isTrigger: false, isTerminal: false, configSchema: z.object({ reference: z.string() }).strict(), inputs: action.inputs, outputs: action.outputs, mutuallyExclusiveOutputPorts: [], outputSchema: definition.outputSchema, pathConfigKeys: ['reference'], pathConfigValueTypes: { reference: 'string' }, resourceUsage: { aiCalls: 0, calls: 1 } },
  { type: 'control.end', version: 1, isTrigger: false, isTerminal: true, configSchema: z.object({}).strict(), inputs: terminal.inputs, outputs: [], mutuallyExclusiveOutputPorts: [], outputSchema: {}, pathConfigKeys: [], pathConfigValueTypes: {}, resourceUsage: { aiCalls: 0, calls: 0 } },
];

test('JSON Schema integer paths satisfy the workflow numeric port contract', () => {
  const inputSchema = {
    type: 'object',
    properties: { orderReference: { type: 'string' }, quantity: { type: 'integer' } },
    required: ['orderReference', 'quantity'],
    additionalProperties: false,
  };
  assert.deepEqual(resolveWorkflowPath('input.quantity', inputSchema, new Map()), { ok: true, valueType: 'number' });
  const numericDefinition = {
    ...definition,
    inputSchema,
    nodes: [trigger, { ...action, config: { reference: 'input.quantity' } }, terminal],
  };
  const numericRegistry = registry.map((contract) => contract.type === 'workflow.action'
    ? { ...contract, pathConfigValueTypes: { reference: 'number' } }
    : contract);
  assert.equal(validateWorkflowDefinition(numericDefinition, numericRegistry, limits).valid, true);
});

test('each explicit graph and execution limit rejects its own overage', () => {
  const aiOverageRegistry = registry.map((contract) => contract.type === 'workflow.action'
    ? { ...contract, resourceUsage: { aiCalls: 2, calls: 1 } }
    : contract);
  const overages = [
    { name: 'maxNodes', definition, registry, limits: { ...limits, maxNodes: 2 } },
    { name: 'maxEdges', definition, registry, limits: { ...limits, maxEdges: 1 } },
    { name: 'maxAiCalls', definition, registry: aiOverageRegistry, limits: { ...limits, maxAiCalls: 1 } },
    { name: 'maxCalls', definition: { ...definition, policy: { ...definition.policy, maxCalls: 2 } }, registry, limits: { ...limits, maxCalls: 1 } },
    { name: 'maxCallDurationSeconds', definition: { ...definition, policy: { ...definition.policy, maxCallDurationSeconds: 181 } }, registry, limits },
    { name: 'maxRunLifetimeSeconds', definition: { ...definition, policy: { ...definition.policy, maxRunLifetimeSeconds: 601 } }, registry, limits },
  ];
  for (const overage of overages) {
    const result = validateWorkflowDefinition(overage.definition, overage.registry, overage.limits);
    assert.equal(result.valid, false, `${overage.name} must reject an overage`);
    if (!result.valid) assert.ok(result.issues.some((issue) => issue.code === 'LIMIT_EXCEEDED'), overage.name);
  }
});

test('publication digest sorts supplementary and BMP object keys by Unicode code point', async () => {
  const bmpKey = '\uE000';
  const supplementaryKey = '\u{1F600}';
  const inputSchema = {
    type: 'object',
    properties: {
      [supplementaryKey]: { type: 'string' },
      [bmpKey]: { type: 'string' },
      orderReference: { type: 'string' },
    },
    required: ['orderReference', bmpKey, supplementaryKey],
    additionalProperties: false,
  };
  const unicodeDefinition = { ...definition, inputSchema };
  const canonical = canonicalWorkflowJson(unicodeDefinition);
  const propertyBlockStart = canonical.indexOf('"properties":{');
  assert.ok(canonical.indexOf(bmpKey, propertyBlockStart) < canonical.indexOf(supplementaryKey, propertyBlockStart));
  const published = await publishWorkflow(unicodeDefinition, registry, limits);
  const reversedPropertyKeys = await publishWorkflow({
    ...unicodeDefinition,
    inputSchema: {
      ...inputSchema,
      properties: {
        [bmpKey]: { type: 'string' },
        [supplementaryKey]: { type: 'string' },
        orderReference: { type: 'string' },
      },
    },
  }, registry, limits);
  assert.equal(published.ok, true);
  assert.equal(reversedPropertyKeys.ok, true);
  if (published.ok && reversedPropertyKeys.ok) {
    assert.equal(published.snapshot.digest, reversedPropertyKeys.snapshot.digest);
  }
});
