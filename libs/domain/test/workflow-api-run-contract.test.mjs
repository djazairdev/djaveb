import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  isWorkflowApiRunTransitionAllowed,
  WorkflowApiRunSnapshotV1Schema,
  WorkflowCallAttemptStatusSchema,
} from '../src/workflows/index.ts';

const runSnapshot = (overrides = {}) => ({
  schemaVersion: 1,
  runId: 'run-123',
  workflowId: 'order-confirmation',
  workflowVersion: 1,
  status: 'created',
  ...overrides,
});

test('W10a validates versioned product run snapshots separately from executor records', () => {
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot()).success, true);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot({
    status: 'succeeded', result: { status: 'confirmed' },
  })).success, true);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot({
    status: 'uncertain', failure: { code: 'SIDE_EFFECT_OUTCOME_UNKNOWN' },
  })).success, true);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot({ schemaVersion: 2 })).success, false);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot({ status: 'running', result: { status: 'confirmed' } })).success, false);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot({ status: 'succeeded', failure: { code: 'FAILED' } })).success, false);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse(runSnapshot({ status: 'failed', result: { status: 'confirmed' } })).success, false);
  assert.equal(WorkflowApiRunSnapshotV1Schema.safeParse({ ...runSnapshot(), extra: true }).success, false);
});

test('W10a exposes call-attempt states as a separate contract', () => {
  for (const status of ['reserved', 'dial_requested', 'dialing', 'connected', 'ended', 'unknown']) {
    assert.equal(WorkflowCallAttemptStatusSchema.safeParse(status).success, true);
  }
  assert.equal(WorkflowCallAttemptStatusSchema.safeParse('awaiting_authorization').success, false);
  assert.equal(WorkflowCallAttemptStatusSchema.safeParse('succeeded').success, false);
});

test('W10a permits only explicit product lifecycle transitions', () => {
  assert.equal(isWorkflowApiRunTransitionAllowed('created', 'validated'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('validated', 'awaiting_authorization'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('awaiting_authorization', 'queued'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('queued', 'running'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('running', 'waiting'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('waiting', 'running'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('running', 'uncertain'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('uncertain', 'succeeded'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('uncertain', 'failed'), true);
  assert.equal(isWorkflowApiRunTransitionAllowed('created', 'running'), false);
  assert.equal(isWorkflowApiRunTransitionAllowed('queued', 'waiting'), false);
  assert.equal(isWorkflowApiRunTransitionAllowed('succeeded', 'failed'), false);
  assert.equal(isWorkflowApiRunTransitionAllowed('cancelled', 'running'), false);
  assert.equal(isWorkflowApiRunTransitionAllowed('uncertain', 'running'), false);
});
