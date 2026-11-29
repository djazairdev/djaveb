import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runWorkflow } from '../src/workflows/index.ts';

const limits = {
  maxNodes: 10,
  maxEdges: 10,
  maxAiCalls: 1,
  maxCalls: 1,
  maxCallDurationSeconds: 180,
  maxRunLifetimeSeconds: 600,
};
const inputSchema = {
  type: 'object',
  properties: { status: { type: 'string' }, confirmed: { type: 'boolean' } },
  required: ['status', 'confirmed'],
  additionalProperties: false,
};
const outputSchema = {
  type: 'object',
  properties: { status: { type: 'string' } },
  required: ['status'],
  additionalProperties: false,
};
const policy = { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600 };
const manualNode = { id: 'start', type: 'trigger.manual', version: 1, config: {}, inputs: [], outputs: [{ id: 'next', valueType: 'object' }] };
const transformNode = (config) => ({
  id: 'project',
  type: 'data.transform',
  version: 1,
  config,
  inputs: [{ id: 'context', valueType: 'object' }],
  outputs: [{ id: 'output', valueType: 'object' }],
});
const endNode = (config) => ({
  id: 'finish',
  type: 'control.end',
  version: 1,
  config,
  inputs: [{ id: 'result', valueType: 'object' }],
  outputs: [],
});
const definition = (config, terminalConfig = { resultRef: 'steps.project.output.status' }) => ({
  schemaVersion: 1,
  workflowId: 'transform-test',
  workflowVersion: 1,
  inputSchema,
  outputSchema,
  policy,
  nodes: [manualNode, transformNode(config), endNode(terminalConfig)],
  edges: [
    { from: 'start', fromPort: 'next', to: 'project', toPort: 'context' },
    { from: 'project', fromPort: 'output', to: 'finish', toPort: 'result' },
  ],
});
const command = (workflow) => ({
  runId: 'transform-run',
  definition: workflow,
  input: { status: 'confirmed', confirmed: true },
});
const config = (overrides = {}) => ({
  fields: [{ name: 'status', sourceRef: 'input.status', valueType: 'string' }],
  maxBytes: 128,
  ...overrides,
});

test('W07 projects a declared typed path and exposes only selected fields', () => {
  const result = runWorkflow(command(definition(config())), limits);
  assert.equal(result.status, 'succeeded');
  assert.deepEqual(result.steps[1].output, { status: 'confirmed' });
  assert.deepEqual(result.result, { status: 'confirmed' });
});

test('W07 rejects oversized output at execution time', () => {
  const result = runWorkflow(command(definition(config({ maxBytes: 3 }))), limits);
  assert.equal(result.status, 'failed');
  assert.equal(result.failureCode, 'OUTPUT_TOO_LARGE');
  assert.equal(result.steps.at(-1).failureCode, 'OUTPUT_TOO_LARGE');
});

test('W07 rejects unresolved paths, arbitrary expressions, and duplicate field names', () => {
  const unresolved = runWorkflow(command(definition(config({
    fields: [{ name: 'status', sourceRef: 'input.private', valueType: 'string' }],
  }))), limits);
  assert.equal(unresolved.failureCode, 'INVALID_DEFINITION');
  const expression = runWorkflow(command(definition(config({ expression: 'input.status' }))), limits);
  assert.equal(expression.failureCode, 'INVALID_DEFINITION');
  const duplicates = runWorkflow(command(definition(config({
    fields: [
      { name: 'status', sourceRef: 'input.status', valueType: 'string' },
      { name: 'status', sourceRef: 'input.status', valueType: 'string' },
    ],
  }))), limits);
  assert.equal(duplicates.failureCode, 'INVALID_DEFINITION');
});

test('W07 rejects declared types that do not match referenced JSON Schema types', () => {
  const result = runWorkflow(command(definition(config({
    fields: [{ name: 'status', sourceRef: 'input.confirmed', valueType: 'string' }],
  }))), limits);
  assert.equal(result.failureCode, 'INVALID_DEFINITION');
});
