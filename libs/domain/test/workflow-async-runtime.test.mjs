import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runWorkflowAsync, WorkflowRecordNodeRegistry } from '../src/workflows/index.ts';

const limits = {
  maxNodes: 10, maxEdges: 10, maxAiCalls: 1, maxCalls: 1,
  maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 60,
};
const definition = {
  schemaVersion: 1,
  workflowId: 'record-read',
  workflowVersion: 1,
  inputSchema: {
    type: 'object', properties: { recordId: { type: 'string' }, result: { type: 'string' } },
    required: ['recordId', 'result'], additionalProperties: false,
  },
  outputSchema: {
    type: 'object', properties: { status: { type: 'string' } }, required: ['status'], additionalProperties: false,
  },
  policy: { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 60 },
  nodes: [
    { id: 'start', type: 'trigger.manual', version: 1, config: {}, inputs: [], outputs: [{ id: 'next', valueType: 'object' }] },
    {
      id: 'read', type: 'data.read_record', version: 1, config: { recordIdRef: 'input.recordId' },
      inputs: [{ id: 'context', valueType: 'object' }], outputs: [{ id: 'record', valueType: 'object' }],
    },
    {
      id: 'finish', type: 'control.end', version: 1, config: { resultRef: 'input.result' },
      inputs: [{ id: 'result', valueType: 'object' }], outputs: [],
    },
  ],
  edges: [
    { from: 'start', fromPort: 'next', to: 'read', toPort: 'context' },
    { from: 'read', fromPort: 'record', to: 'finish', toPort: 'result' },
  ],
};
const command = { runId: 'run-record-1', definition, input: { recordId: 'order-1', result: 'done' } };

test('async runtime dispatches bounded record executors and validates their output', async () => {
  let captured;
  const result = await runWorkflowAsync(command, limits, {
    'data.read_record@1': {
      timeoutMs: 1_000,
      execute: async (context, signal) => {
        captured = { context, signal };
        return { status: 'not_found' };
      },
    },
  });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.steps[1].nodeType, 'data.read_record');
  assert.deepEqual(result.steps[1].output, { status: 'not_found' });
  assert.equal(captured.context.runId, 'run-record-1');
  assert.equal(captured.context.node.config.recordIdRef, 'input.recordId');
  assert.equal(captured.signal.aborted, false);
  assert.equal(WorkflowRecordNodeRegistry.length, 2);
});

test('async runtime fails closed when an executor is missing or returns an invalid result', async () => {
  const missing = await runWorkflowAsync(command, limits, {});
  assert.equal(missing.failureCode, 'EXECUTOR_MISSING');
  assert.equal(missing.steps.length, 2);
  const invalid = await runWorkflowAsync(command, limits, {
    'data.read_record@1': { timeoutMs: 1_000, execute: async () => ({ status: 'found', record: { id: 'bad' } }) },
  });
  assert.equal(invalid.failureCode, 'INVALID_RESULT');
  assert.equal(invalid.steps.at(-1).status, 'failed');
});

test('async runtime reports a bounded executor timeout and aborts its signal', async () => {
  let wasAborted = false;
  const result = await runWorkflowAsync(command, limits, {
    'data.read_record@1': {
      timeoutMs: 5,
      execute: (_context, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => {
          wasAborted = true;
          reject(new Error('aborted'));
        }, { once: true });
      }),
    },
  });
  assert.equal(result.failureCode, 'EXECUTOR_TIMEOUT');
  assert.equal(wasAborted, true);
});

test('async runtime honors a caller stop before any executor can run', async () => {
  const controller = new AbortController();
  controller.abort();
  const result = await runWorkflowAsync(command, limits, {}, controller.signal);
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(result.steps, []);
});

test('async runtime cancels an in-flight executor even when it does not settle on abort', async () => {
  const controller = new AbortController();
  let executorSignal;
  const running = runWorkflowAsync(command, limits, {
    'data.read_record@1': {
      timeoutMs: 5_000,
      execute: (_context, signal) => {
        executorSignal = signal;
        return new Promise(() => undefined);
      },
    },
  }, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 1));
  controller.abort();
  const result = await running;
  assert.equal(result.status, 'cancelled');
  assert.equal(executorSignal.aborted, true);
});

test('async runtime preserves a completed D1-like mutation before stopping at the next executor', async () => {
  const mutationDefinition = {
    ...definition,
    workflowId: 'record-update',
    inputSchema: {
      type: 'object',
      properties: { recordId: { type: 'string' }, version: { type: 'integer' }, result: { type: 'string' } },
      required: ['recordId', 'version', 'result'],
      additionalProperties: false,
    },
    nodes: [
      definition.nodes[0],
      {
        id: 'update', type: 'data.update_record', version: 1,
        config: { recordIdRef: 'input.recordId', expectedVersionRef: 'input.version', state: 'CONFIRMED' },
        inputs: [{ id: 'context', valueType: 'object' }], outputs: [{ id: 'result', valueType: 'object' }],
      },
      {
        id: 'read-after', type: 'data.read_record', version: 1,
        config: { recordIdRef: 'input.recordId' },
        inputs: [{ id: 'context', valueType: 'object' }], outputs: [{ id: 'record', valueType: 'object' }],
      },
      definition.nodes[2],
    ],
    edges: [
      { from: 'start', fromPort: 'next', to: 'update', toPort: 'context' },
      { from: 'update', fromPort: 'result', to: 'read-after', toPort: 'context' },
      { from: 'read-after', fromPort: 'record', to: 'finish', toPort: 'result' },
    ],
  };
  const controller = new AbortController();
  let committed = false;
  let readStarted = false;
  const result = await runWorkflowAsync({
    runId: 'run-update-1',
    definition: mutationDefinition,
    input: { recordId: 'order-1', version: 1, result: 'complete' },
  }, limits, {
    'data.update_record@1': {
      timeoutMs: 1_000,
      execute: async () => {
        committed = true;
        controller.abort();
        return {
          status: 'updated',
          record: {
            id: 'order-1', reference: 'SAMPLE-204', productName: 'Tablecloth', quantity: 1,
            total: { amount_minor: 1_000, currency: 'DZD' }, state: 'CONFIRMED', version: 2, createdAt: 1_000,
          },
        };
      },
    },
    'data.read_record@1': {
      timeoutMs: 1_000,
      execute: async () => {
        readStarted = true;
        return { status: 'not_found' };
      },
    },
  }, controller.signal);
  assert.equal(committed, true);
  assert.equal(readStarted, false);
  assert.equal(result.status, 'cancelled');
  assert.deepEqual(result.steps.map((step) => [step.nodeType, step.status]), [
    ['trigger.manual', 'succeeded'], ['data.update_record', 'succeeded'],
  ]);
  assert.equal(result.steps[1].output.status, 'updated');
});
