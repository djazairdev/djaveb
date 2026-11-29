import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CoreWorkflowNodeRegistry,
  WorkflowRunCommandSchema,
  runWorkflow as executeWorkflow,
} from '../src/workflows/index.ts';

const limits = {
  maxNodes: 10,
  maxEdges: 10,
  maxAiCalls: 1,
  maxCalls: 1,
  maxCallDurationSeconds: 180,
  maxRunLifetimeSeconds: 600,
};
const runWorkflow = (workflowCommand) => executeWorkflow(workflowCommand, limits);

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
const endNode = (id, result) => ({
  id,
  type: 'control.end',
  version: 1,
  config: { result: { status: result } },
  inputs: [{ id: 'result', valueType: 'object' }],
  outputs: [],
});
const definition = (nodes, edges) => ({
  schemaVersion: 1,
  workflowId: 'runtime-test',
  workflowVersion: 1,
  inputSchema,
  outputSchema,
  policy,
  nodes,
  edges,
});
const command = (workflow, input = { status: 'confirmed', confirmed: true }, extra = {}) => ({
  runId: 'run-test-001',
  definition: workflow,
  input,
  ...extra,
});

test('W04 manual trigger and end produce deterministic state transitions and step records', () => {
  const workflow = definition(
    [manualNode, endNode('finish', 'confirmed')],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const first = runWorkflow(command(workflow));
  const second = runWorkflow(command(workflow));
  assert.deepEqual(first, second);
  assert.equal(first.status, 'succeeded');
  assert.deepEqual(first.stateTransitions, ['created', 'validated', 'running', 'succeeded']);
  assert.deepEqual(first.steps.map((step) => [step.nodeType, step.status]), [
    ['trigger.manual', 'succeeded'], ['control.end', 'succeeded'],
  ]);
  assert.deepEqual(first.result, { status: 'confirmed' });
});

test('W04 maps the canonical terminal status and preserves a valid null status', () => {
  const statusDefinition = definition(
    [manualNode, { ...endNode('finish', 'confirmed'), config: { result: 'confirmed' } }],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  assert.deepEqual(runWorkflow(command(statusDefinition)).result, { status: 'confirmed' });
  const nullable = {
    ...statusDefinition,
    outputSchema: {
      type: 'object',
      properties: { status: { type: 'null' } },
      required: ['status'],
      additionalProperties: false,
    },
    nodes: [manualNode, { ...endNode('finish', 'confirmed'), config: { result: null } }],
  };
  const result = runWorkflow(command(nullable));
  assert.equal(result.status, 'succeeded');
  assert.deepEqual(result.result, { status: null });
});

test('W04 resolves a terminal status from a declared typed input path', () => {
  const workflow = definition(
    [manualNode, { ...endNode('finish', 'confirmed'), config: { resultRef: 'input.status' } }],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const result = runWorkflow(command(workflow));
  assert.equal(result.status, 'succeeded');
  assert.deepEqual(result.result, { status: 'confirmed' });
});

test('W04 rejects invalid input and records failure without executing nodes', () => {
  const workflow = definition(
    [manualNode, endNode('finish', 'confirmed')],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const result = runWorkflow(command(workflow, { status: 'confirmed' }));
  assert.equal(result.status, 'failed');
  assert.equal(result.failureCode, 'INVALID_INPUT');
  assert.deepEqual(result.steps, []);
});

test('W04 honors explicit stop after definition and input validation', () => {
  const workflow = definition(
    [manualNode, endNode('finish', 'confirmed')],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const result = runWorkflow(command(workflow, undefined, { stopRequested: true }));
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(result.stateTransitions, ['created', 'validated', 'cancelled']);
  assert.deepEqual(result.steps, []);
});

test('W04 rejects malformed definitions, unsupported executors, and invalid terminal results', () => {
  const workflow = definition(
    [manualNode, endNode('finish', 'confirmed')],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const unsupported = {
    ...workflow,
    nodes: [manualNode, { ...endNode('finish', 'confirmed'), type: 'voice.call' }],
  };
  assert.equal(runWorkflow(command({ ...workflow, nodes: [] })).failureCode, 'INVALID_DEFINITION');
  const unsupportedResult = runWorkflow(command(unsupported));
  assert.equal(unsupportedResult.failureCode, 'INVALID_DEFINITION');
  assert.deepEqual(unsupportedResult.steps, []);
  assert.equal(CoreWorkflowNodeRegistry.some((contract) => contract.type === 'voice.call'), false);
  const badResult = definition(
    [manualNode, { ...endNode('finish', 'wrong'), config: { result: { wrong: true } } }],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const result = runWorkflow(command(badResult));
  assert.equal(result.status, 'failed');
  assert.equal(result.failureCode, 'INVALID_RESULT');
  assert.equal(result.steps.at(-1).status, 'failed');
});

test('W04 rejects caller-supplied authorization claims from the pure runtime command', () => {
  const workflow = definition(
    [manualNode, endNode('finish', 'confirmed')],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  assert.equal(WorkflowRunCommandSchema.safeParse({ ...command(workflow), authorized: true }).success, false);
  assert.equal(WorkflowRunCommandSchema.safeParse({ ...command(workflow), authorization: { authorized: true } }).success, false);
});

test('W04 requires explicit valid limits and reports invalid runtime limits', () => {
  const workflow = definition(
    [manualNode, endNode('finish', 'confirmed')],
    [{ from: 'start', fromPort: 'next', to: 'finish', toPort: 'result' }],
  );
  const result = executeWorkflow(command(workflow), { ...limits, maxNodes: 0 });
  assert.equal(result.status, 'failed');
  assert.equal(result.failureCode, 'INVALID_LIMITS');
});

test('W05 condition selects exactly one typed boolean branch', () => {
  const condition = {
    id: 'condition',
    type: 'logic.condition',
    version: 1,
    config: { valueRef: 'input.confirmed' },
    inputs: [{ id: 'context', valueType: 'object' }],
    outputs: [{ id: 'true', valueType: 'object' }, { id: 'false', valueType: 'object' }],
  };
  const workflow = definition(
    [manualNode, condition, endNode('yes', 'confirmed'), endNode('no', 'cancelled')],
    [
      { from: 'start', fromPort: 'next', to: 'condition', toPort: 'context' },
      { from: 'condition', fromPort: 'true', to: 'yes', toPort: 'result' },
      { from: 'condition', fromPort: 'false', to: 'no', toPort: 'result' },
    ],
  );
  const result = runWorkflow(command(workflow, { status: 'confirmed', confirmed: false }));
  assert.equal(result.status, 'succeeded');
  assert.equal(result.steps[1].selectedPort, 'false');
  assert.deepEqual(result.steps.map((step) => step.nodeId), ['start', 'condition', 'no']);
  assert.deepEqual(result.result, { status: 'cancelled' });
  const trueBranch = runWorkflow(command(workflow, { status: 'confirmed', confirmed: true }));
  assert.equal(trueBranch.status, 'succeeded');
  assert.equal(trueBranch.steps[1].selectedPort, 'true');
  assert.deepEqual(trueBranch.steps.map((step) => step.nodeId), ['start', 'condition', 'yes']);
  assert.deepEqual(trueBranch.result, { status: 'confirmed' });
});

test('W05 switch routes an enum value and sends unknown values to its required fallback', () => {
  const switchNode = {
    id: 'route',
    type: 'logic.switch',
    version: 1,
    config: { valueRef: 'input.status', cases: ['confirmed', 'cancelled'], defaultPort: 'other' },
    inputs: [{ id: 'context', valueType: 'object' }],
    outputs: [
      { id: 'confirmed', valueType: 'object' },
      { id: 'cancelled', valueType: 'object' },
      { id: 'other', valueType: 'object' },
    ],
  };
  const workflow = definition(
    [manualNode, switchNode, endNode('yes', 'confirmed'), endNode('no', 'cancelled'), endNode('fallback', 'uncertain')],
    [
      { from: 'start', fromPort: 'next', to: 'route', toPort: 'context' },
      { from: 'route', fromPort: 'confirmed', to: 'yes', toPort: 'result' },
      { from: 'route', fromPort: 'cancelled', to: 'no', toPort: 'result' },
      { from: 'route', fromPort: 'other', to: 'fallback', toPort: 'result' },
    ],
  );
  const matched = runWorkflow(command(workflow, { status: 'confirmed', confirmed: true }));
  const fallback = runWorkflow(command(workflow, { status: 'unknown', confirmed: false }));
  assert.equal(matched.steps[1].selectedPort, 'confirmed');
  assert.deepEqual(matched.result, { status: 'confirmed' });
  assert.equal(fallback.steps[1].selectedPort, 'other');
  assert.deepEqual(fallback.result, { status: 'uncertain' });
});

const makeSwitchWorkflow = (config, outputs) => {
  const switchNode = {
    id: 'route',
    type: 'logic.switch',
    version: 1,
    config,
    inputs: [{ id: 'context', valueType: 'object' }],
    outputs,
  };
  return definition([manualNode, switchNode, endNode('finish', 'confirmed')], [
    { from: 'start', fromPort: 'next', to: 'route', toPort: 'context' },
    { from: 'route', fromPort: 'confirmed', to: 'finish', toPort: 'result' },
  ]);
};

test('W05 rejects a switch with no configured fallback', () => {
  const workflow = makeSwitchWorkflow(
    { valueRef: 'input.status', cases: ['confirmed'] },
    [{ id: 'confirmed', valueType: 'object' }],
  );
  assert.equal(runWorkflow(command(workflow)).failureCode, 'INVALID_DEFINITION');
});
test('W05 rejects duplicate enum cases independently of fallback validation', () => {
  const workflow = makeSwitchWorkflow(
    { valueRef: 'input.status', cases: ['confirmed', 'confirmed'], defaultPort: 'other' },
    [{ id: 'confirmed', valueType: 'object' }, { id: 'other', valueType: 'object' }],
  );
  assert.equal(runWorkflow(command(workflow)).failureCode, 'INVALID_DEFINITION');
});

test('W05 rejects unconnected switch branch paths', () => {
  const workflow = makeSwitchWorkflow(
    { valueRef: 'input.status', cases: ['confirmed'], defaultPort: 'other' },
    [{ id: 'confirmed', valueType: 'object' }, { id: 'other', valueType: 'object' }],
  );
  assert.equal(runWorkflow(command(workflow)).failureCode, 'INVALID_DEFINITION');
});
