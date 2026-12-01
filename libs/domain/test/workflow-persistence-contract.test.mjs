import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateWorkflowPersistenceEvent } from '../src/workflows/index.ts';

const callOutput = (runId) => ({
  runId,
  attemptId: 'attempt-1',
  templateId: 'order-confirmation',
  templateVersion: 1,
  status: 'confirmed',
  reasonCode: 'completed',
  durationMs: 12_000,
  mode: 'outbound',
});

const eventWithCallOutput = (output) => ({
  organizationId: 'org-1',
  runId: 'run-1',
  eventId: 'finish-call',
  expectedVersion: 3,
  snapshot: {
    runId: 'run-1',
    workflowId: 'order-confirmation',
    workflowVersion: 1,
    status: 'running',
    stateTransitions: ['created', 'validated', 'running'],
    steps: [{ nodeId: 'call', nodeType: 'voice.call', status: 'succeeded', output }],
  },
  step: {
    nodeId: 'call',
    nodeType: 'voice.call',
    status: 'succeeded',
    sideEffecting: true,
    idempotencyKey: 'call-once',
    output,
  },
  updatedAt: 1_730_000_000_003,
});

test('W11 persistence boundary accepts the normalized W06 voice result', () => {
  const result = validateWorkflowPersistenceEvent(eventWithCallOutput(callOutput('run-1')));
  assert.equal(result.ok, true);
});

test('W11 persistence boundary rejects transcript, audio, and arbitrary voice-call payload fields', () => {
  const normalized = callOutput('run-1');
  assert.equal(validateWorkflowPersistenceEvent(eventWithCallOutput({ ...normalized, transcript: 'private words' })).ok, false);
  assert.equal(validateWorkflowPersistenceEvent(eventWithCallOutput({ ...normalized, audioBase64: 'private audio' })).ok, false);
  assert.equal(validateWorkflowPersistenceEvent(eventWithCallOutput({ status: 'confirmed', extra: 'untyped' })).ok, false);
  assert.equal(validateWorkflowPersistenceEvent(eventWithCallOutput({ ...normalized, runId: 'another-run' })).ok, false);
});

test('W11 persistence boundary rejects sensitive fields in non-call outputs too', () => {
  const event = eventWithCallOutput(callOutput('run-1'));
  event.snapshot.result = { status: 'confirmed', nested: { transcriptText: 'private words' } };
  assert.equal(validateWorkflowPersistenceEvent(event).ok, false);
});
