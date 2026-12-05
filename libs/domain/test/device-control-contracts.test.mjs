import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import {
  CallAckSchema,
  callLifecycleTransitions,
  CallCommandSchema,
  CallDeviceMessageSchema,
  CallLifecycleSchema,
  CallReadinessAckSchema,
  CallReadinessSchema,
  CallReportAckSchema,
  isAllowedCallTransition,
  isCallCleanupEvidence,
  isCallQuarantineEvidence,
  isTerminalCallEvidence,
} from '../src/device-control/index.ts';

const readiness = {
  type: 'call_readiness',
  protocolVersion: 1,
  sequence: 3,
  shizukuReady: true,
  simReady: true,
  cellularService: true,
  idleNoActiveCall: true,
  controllerIdle: true,
  quarantined: false,
};

const ack = {
  type: 'call_ack',
  protocolVersion: 1,
  commandId: 'cmd-1',
  runId: 'run-1',
  leaseId: 'lease-1',
  leaseGeneration: 2,
  sessionGeneration: 1,
  outcome: 'accepted',
  observedState: 'idle',
};

const lifecycle = {
  type: 'call_lifecycle',
  protocolVersion: 1,
  commandId: 'cmd-1',
  runId: 'run-1',
  leaseId: 'lease-1',
  leaseGeneration: 2,
  sessionGeneration: 1,
  fromState: 'idle',
  toState: 'dialing',
  observedAt: 1_730_000_000_000,
};

test('call command requires an end cause only for end commands', () => {
  const dial = {
    type: 'call_command',
    protocolVersion: 1,
    command: 'dial',
    commandId: 'cmd-1',
    runId: 'run-1',
    expiresAt: 1_730_000_001_000,
    sessionGeneration: 1,
    leaseId: 'lease-1',
    leaseGeneration: 2,
  };
  assert.equal(CallCommandSchema.safeParse(dial).success, true);
  assert.equal(CallCommandSchema.safeParse({ ...dial, endCause: 'REMOTE_STOP' }).success, false);
  assert.equal(CallCommandSchema.safeParse({ ...dial, protocolVersion: 2 }).success, false);
  const end = { ...dial, command: 'end', endCause: 'LEASE_LOST' };
  assert.equal(CallCommandSchema.safeParse(end).success, true);
  assert.equal(CallCommandSchema.safeParse({ ...dial, command: 'end' }).success, false);
  assert.equal(CallCommandSchema.safeParse({ ...dial, commandId: 'bad id!' }).success, false);
  assert.equal(CallCommandSchema.safeParse({ ...dial, expiresAt: 0 }).success, false);
  assert.equal(CallCommandSchema.safeParse({ ...dial, extra: true }).success, false);
});

test('call readiness keeps every boolean explicit and versioned', () => {
  assert.equal(CallReadinessSchema.safeParse(readiness).success, true);
  assert.equal(CallReadinessSchema.safeParse({ ...readiness, quarantined: true }).success, true);
  assert.equal(CallReadinessSchema.safeParse({ ...readiness, sequence: -1 }).success, false);
  assert.equal(CallReadinessSchema.safeParse({ ...readiness, protocolVersion: 1, extra: 1 }).success, false);
  const { controllerIdle, ...missing } = readiness;
  assert.equal(controllerIdle, true);
  assert.equal(CallReadinessSchema.safeParse(missing).success, false);
});

test('call ack requires a reason code exactly for rejected-before-action outcomes', () => {
  assert.equal(CallAckSchema.safeParse(ack).success, true);
  assert.equal(CallAckSchema.safeParse({ ...ack, outcome: 'ambiguous' }).success, true);
  assert.equal(CallAckSchema.safeParse({ ...ack, outcome: 'rejected_before_action' }).success, false);
  const rejected = { ...ack, outcome: 'rejected_before_action', reasonCode: 'NOT_READY' };
  assert.equal(CallAckSchema.safeParse(rejected).success, true);
  for (const reasonCode of ['EXPIRED', 'STALE_SESSION', 'STALE_LEASE', 'SCOPE_MISMATCH', 'NOT_READY',
    'BUSY_ACTIVE_CALL', 'INVALID_TRANSITION', 'QUARANTINED', 'M20_REJECTED', 'INTERNAL_ERROR']) {
    assert.equal(CallAckSchema.safeParse({ ...ack, outcome: 'rejected_before_action', reasonCode }).success,
      true, reasonCode);
  }
  assert.equal(CallAckSchema.safeParse({ ...rejected, reasonCode: 'UNKNOWN' }).success, false);
  assert.equal(CallAckSchema.safeParse({ ...ack, observedState: 'answered', outcome: 'accepted' }).success, true);
});

test('call lifecycle and receipts carry the frozen bindings', () => {
  assert.equal(CallLifecycleSchema.safeParse(lifecycle).success, true);
  assert.equal(CallLifecycleSchema.safeParse({ ...lifecycle, fromState: 'idle', toState: 'answered' }).success, true);
  assert.equal(CallReportAckSchema.safeParse({
    type: 'call_ack_ack', protocolVersion: 1, commandId: 'cmd-1', recorded: true, reason: 'OK',
  }).success, true);
  assert.equal(CallReportAckSchema.safeParse({
    type: 'call_lifecycle_ack', protocolVersion: 1, commandId: 'cmd-1', recorded: false, reason: 'CONFLICT',
  }).success, true);
  assert.equal(CallReadinessAckSchema.safeParse({
    type: 'call_readiness_ack', protocolVersion: 1, sequence: 3, ready: true,
  }).success, true);
  assert.equal(CallDeviceMessageSchema.safeParse(readiness).success, true);
  assert.equal(CallDeviceMessageSchema.safeParse(ack).success, true);
  assert.equal(CallDeviceMessageSchema.safeParse(lifecycle).success, true);
  assert.equal(CallDeviceMessageSchema.safeParse({ type: 'heartbeat', sequence: 1 }).success, false);
});

test('frozen transition table allows exactly the specified device-observed moves', () => {
  const allowed = [
    ['idle', 'dialing'], ['idle', 'failed'],
    ['dialing', 'ringing'], ['dialing', 'busy'], ['dialing', 'unanswered'],
    ['dialing', 'failed'], ['dialing', 'ambiguous'],
    ['ringing', 'answered'], ['ringing', 'busy'], ['ringing', 'unanswered'],
    ['ringing', 'failed'], ['ringing', 'ambiguous'],
    ['answered', 'terminating'],
    ['busy', 'cleanup_confirmed'], ['busy', 'cleanup_unconfirmed'],
    ['unanswered', 'cleanup_confirmed'], ['unanswered', 'cleanup_unconfirmed'],
    ['failed', 'cleanup_confirmed'], ['failed', 'cleanup_unconfirmed'],
    ['terminating', 'ended'], ['terminating', 'cleanup_unconfirmed'], ['terminating', 'ambiguous'],
    ['ended', 'cleanup_confirmed'], ['ended', 'cleanup_unconfirmed'],
    ['ambiguous', 'cleanup_confirmed'], ['ambiguous', 'cleanup_unconfirmed'], ['ambiguous', 'quarantined'],
    ['cleanup_unconfirmed', 'quarantined'], ['cleanup_unconfirmed', 'cleanup_confirmed'],
  ];
  for (const [fromState, toState] of allowed) {
    assert.equal(isAllowedCallTransition(fromState, toState), true, `${fromState}->${toState}`);
  }
  assert.equal(Object.keys(callLifecycleTransitions).length, 13);
  let count = 0;
  for (const targets of Object.values(callLifecycleTransitions)) count += targets.length;
  assert.equal(count, allowed.length);
  for (const forbidden of [['idle', 'answered'], ['answered', 'ended'], ['dialing', 'idle'],
    ['ended', 'idle'], ['quarantined', 'idle'], ['cleanup_confirmed', 'idle'],
    ['ringing', 'ringing'], ['idle', 'idle']]) {
    assert.equal(isAllowedCallTransition(forbidden[0], forbidden[1]), false, forbidden.join('->'));
  }
});

test('terminal, cleanup, and quarantine evidence sets match the frozen rules', () => {
  for (const state of ['cleanup_confirmed', 'cleanup_unconfirmed', 'ambiguous', 'quarantined']) {
    assert.equal(isTerminalCallEvidence(state), true, state);
  }
  for (const state of ['idle', 'dialing', 'ringing', 'answered', 'ended']) {
    assert.equal(isTerminalCallEvidence(state), false, state);
  }
  assert.equal(isCallCleanupEvidence('cleanup_confirmed'), true);
  assert.equal(isCallCleanupEvidence('cleanup_unconfirmed'), false);
  assert.equal(isCallQuarantineEvidence('cleanup_unconfirmed'), true);
  assert.equal(isCallQuarantineEvidence('ambiguous'), true);
  assert.equal(isCallQuarantineEvidence('quarantined'), true);
  assert.equal(isCallQuarantineEvidence('ended'), false);
  assert.equal(isCallQuarantineEvidence('cleanup_confirmed'), false);
});

test('v1 messages fit the 512-byte channel cap for generated identifiers', () => {
  const generatedId = `cmd_${randomUUID()}`;
  const messages = [
    { ...readiness },
    { ...ack, commandId: generatedId, runId: generatedId, leaseId: generatedId },
    { ...lifecycle, commandId: generatedId, runId: generatedId, leaseId: generatedId },
  ];
  for (const message of messages) {
    assert.ok(Buffer.byteLength(JSON.stringify(message), 'utf8') <= 512);
  }
});

test('maximum-length identifiers stay schema-valid while the transport cap rejects oversize frames', () => {
  const longId = `a${'b'.repeat(126)}c`;
  const oversized = { ...ack, commandId: longId, runId: longId, leaseId: longId };
  assert.equal(CallAckSchema.safeParse(oversized).success, true);
  assert.ok(Buffer.byteLength(JSON.stringify(oversized), 'utf8') > 512);
});
