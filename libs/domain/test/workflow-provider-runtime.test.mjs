import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  normalizeStructuredExtractionResponse,
  OrderConfirmationSampleInput,
  OrderConfirmationWorkflowDefinition,
  runWorkflowAsync,
  StructuredExtractionNodeConfigSchema,
} from '../src/workflows/index.ts';

const limits = {
  maxNodes: 20, maxEdges: 20, maxAiCalls: 1, maxCalls: 1,
  maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 600,
};

const callCommand = {
  runId: 'voice-run-1',
  definition: OrderConfirmationWorkflowDefinition,
  input: OrderConfirmationSampleInput,
};
const callLimits = { ...limits, maxNodes: 20, maxEdges: 20, maxRunLifetimeSeconds: 600 };
const normalizedCallResult = {
  runId: 'voice-run-1',
  attemptId: 'test-attempt-1',
  templateId: 'order-confirmation',
  templateVersion: 1,
  status: 'confirmed',
  reasonCode: 'completed',
  durationMs: 24_000,
  mode: 'outbound',
};

test('W06 test-only executor accepts only the normalized result and routes its outcome', async () => {
  const result = await runWorkflowAsync(callCommand, callLimits, {
    'voice.call@1': { timeoutMs: 1_000, execute: async () => normalizedCallResult },
  });
  assert.equal(result.status, 'succeeded');
  assert.deepEqual(result.steps.map((step) => step.nodeType), [
    'trigger.manual', 'voice.call', 'logic.switch', 'control.end',
  ]);
  assert.deepEqual(result.result, { status: 'confirmed' });
});

test('W10a routes uncertain results through its safe fallback outcome', async () => {
  const result = await runWorkflowAsync(callCommand, callLimits, {
    'voice.call@1': {
      timeoutMs: 1_000,
      execute: async () => ({ ...normalizedCallResult, status: 'uncertain', reasonCode: 'result_uncertain' }),
    },
  });
  assert.equal(result.status, 'succeeded');
  assert.equal(result.steps[2].selectedPort, 'uncertain');
  assert.deepEqual(result.result, { status: 'uncertain' });
});

test('W06 marks an inconsistent provider result uncertain after possible call completion', async () => {
  const result = await runWorkflowAsync(callCommand, callLimits, {
    'voice.call@1': {
      timeoutMs: 1_000,
      execute: async () => ({ ...normalizedCallResult, status: 'technical_failure' }),
    },
  });
  assert.equal(result.status, 'uncertain');
  assert.equal(result.failureCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN');
  assert.equal(result.steps.at(-1).nodeType, 'voice.call');
  assert.equal(result.steps.at(-1).status, 'uncertain');
});

test('W06 marks run, template, and template-version identity mismatches uncertain', async () => {
  const mismatchedResults = [
    { ...normalizedCallResult, runId: 'another-run' },
    {
      ...normalizedCallResult,
      templateId: 'appointment-confirmation',
      status: 'attendance_confirmed',
    },
    { ...normalizedCallResult, templateVersion: 2 },
  ];
  for (const callResult of mismatchedResults) {
    const result = await runWorkflowAsync(callCommand, limits, {
      'voice.call@1': { timeoutMs: 1_000, execute: async () => callResult },
    });
    assert.equal(result.status, 'uncertain');
    assert.equal(result.failureCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN');
    assert.equal(result.steps.at(-1).nodeType, 'voice.call');
    assert.equal(result.steps.at(-1).status, 'uncertain');
  }
});

test('W06 async runtime fails closed without an adapter and times out test adapters', async () => {
  const missing = await runWorkflowAsync(callCommand, callLimits, {});
  assert.equal(missing.failureCode, 'EXECUTOR_MISSING');
  const timeout = await runWorkflowAsync(callCommand, callLimits, {
    'voice.call@1': {
      timeoutMs: 5,
      execute: (_context, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    },
  });
  assert.equal(timeout.status, 'uncertain');
  assert.equal(timeout.failureCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN');
  assert.equal(timeout.steps.at(-1).status, 'uncertain');
});

test('W06 cancellation aborts only the injected test adapter and records no fabricated call result', async () => {
  const controller = new AbortController();
  let adapterSignal;
  const running = runWorkflowAsync(callCommand, callLimits, {
    'voice.call@1': {
      timeoutMs: 5_000,
      execute: (_context, signal) => {
        adapterSignal = signal;
        return new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
        });
      },
    },
  }, controller.signal);
  await new Promise((resolve) => setTimeout(resolve, 1));
  controller.abort();
  const result = await running;
  assert.equal(result.status, 'uncertain');
  assert.equal(result.failureCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN');
  assert.equal(result.steps.at(-1).nodeType, 'voice.call');
  assert.equal(result.steps.at(-1).status, 'uncertain');
  assert.equal(adapterSignal.aborted, true);
});

const extractionSchema = {
  type: 'object',
  properties: { intent: { type: 'string', enum: ['confirm', 'cancel'] } },
  required: ['intent'],
  additionalProperties: false,
};
const extractionDefinition = {
  schemaVersion: 1,
  workflowId: 'structured-extraction',
  workflowVersion: 1,
  inputSchema: {
    type: 'object', properties: { text: { type: 'string' } }, required: ['text'], additionalProperties: false,
  },
  outputSchema: {
    type: 'object', properties: { status: { type: 'string' } }, required: ['status'], additionalProperties: false,
  },
  policy: { mode: 'explicit_demo', maxCalls: 1, maxCallDurationSeconds: 180, maxRunLifetimeSeconds: 60 },
  nodes: [
    { id: 'start', type: 'trigger.manual', version: 1, config: {}, inputs: [], outputs: [{ id: 'next', valueType: 'object' }] },
    {
      id: 'extract', type: 'data.extract', version: 1,
      config: { sourceTextRef: 'input.text', outputSchema: extractionSchema },
      inputs: [{ id: 'context', valueType: 'object' }], outputs: [{ id: 'result', valueType: 'object' }],
    },
    {
      id: 'finish', type: 'control.end', version: 1, config: { result: { status: 'done' } },
      inputs: [{ id: 'result', valueType: 'object' }], outputs: [],
    },
  ],
  edges: [
    { from: 'start', fromPort: 'next', to: 'extract', toPort: 'context' },
    { from: 'extract', fromPort: 'result', to: 'finish', toPort: 'result' },
  ],
};
const extractionCommand = {
  runId: 'extract-run-1', definition: extractionDefinition, input: { text: 'The caller confirmed the order.' },
};
const extractionLimits = { ...limits, maxAiCalls: 1 };

test('W08 test-only executor schema-checks extraction and abstains on ambiguous or invalid responses', async () => {
  assert.equal(StructuredExtractionNodeConfigSchema.safeParse(extractionDefinition.nodes[1].config).success, true);
  const extracted = await runWorkflowAsync(extractionCommand, extractionLimits, {
    'data.extract@1': {
      timeoutMs: 1_000,
      execute: async (context) => normalizeStructuredExtractionResponse(
        { status: 'extracted', value: { intent: 'confirm' } }, context.node.config.outputSchema,
      ),
    },
  });
  assert.equal(extracted.status, 'succeeded');
  assert.deepEqual(extracted.steps[1].output, { status: 'extracted', value: { intent: 'confirm' } });
  const abstained = await runWorkflowAsync(extractionCommand, extractionLimits, {
    'data.extract@1': {
      timeoutMs: 1_000,
      execute: async (context) => normalizeStructuredExtractionResponse(
        { status: 'ambiguous', reasonCode: 'ambiguous' }, context.node.config.outputSchema,
      ),
    },
  });
  assert.deepEqual(abstained.steps[1].output, { status: 'abstained', reasonCode: 'ambiguous' });
  const invalid = await runWorkflowAsync(extractionCommand, extractionLimits, {
    'data.extract@1': {
      timeoutMs: 1_000,
      execute: async (context) => normalizeStructuredExtractionResponse(
        { status: 'extracted', value: { intent: 'maybe' } }, context.node.config.outputSchema,
      ),
    },
  });
  assert.deepEqual(invalid.steps[1].output, { status: 'abstained', reasonCode: 'invalid_extracted_value' });
});

test('W08 has no default provider executor and bounds test-only adapters', async () => {
  const missing = await runWorkflowAsync(extractionCommand, extractionLimits, {});
  assert.equal(missing.failureCode, 'EXECUTOR_MISSING');
  const timeout = await runWorkflowAsync(extractionCommand, extractionLimits, {
    'data.extract@1': {
      timeoutMs: 5,
      execute: (_context, signal) => new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
      }),
    },
  });
  assert.equal(timeout.status, 'uncertain');
  assert.equal(timeout.failureCode, 'SIDE_EFFECT_OUTCOME_UNKNOWN');
});
