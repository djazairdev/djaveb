import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  evaluateCallAck,
  evaluateCallAmbiguity,
  evaluateCallDispatchGate,
  evaluateCallLifecycle,
  evaluateLeaseExpiry,
  evaluateLeaseSession,
  evaluateReconnectCommand,
  isLeaseFenceMatch,
  leaseRenewalDueAt,
  mapDeviceStateToAttemptStatus,
  mayReleaseReservation,
  reconcileReservationAndLease,
  renewalScheduleForCallWindow,
} from '../src/device-control/index.ts';

const recorded = {
  commandId: 'cmd-1',
  runId: 'run-1',
  leaseId: 'lease-1',
  leaseGeneration: 2,
  state: 'idle',
  lastTransition: null,
  history: [],
  outcome: null,
  observedState: null,
  rejected: false,
  terminal: false,
};

const ackInput = {
  command: recorded,
  runId: 'run-1',
  leaseId: 'lease-1',
  leaseGeneration: 2,
  sessionGeneration: 1,
  currentSessionGeneration: 1,
  outcome: 'accepted',
  observedState: 'idle',
};

test('ack bindings reject unknown, mismatched, stale, and fenced-off reports', () => {
  assert.deepEqual(evaluateCallAck(ackInput), { recorded: true, reason: 'OK' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: null }), { recorded: false, reason: 'UNKNOWN_COMMAND' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, runId: 'run-2' }), { recorded: false, reason: 'SCOPE_MISMATCH' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, leaseId: 'lease-2' }), { recorded: false, reason: 'SCOPE_MISMATCH' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, sessionGeneration: 0 }), { recorded: false, reason: 'STALE_SESSION' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, leaseGeneration: 1 }), { recorded: false, reason: 'STALE_LEASE' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, leaseGeneration: 3 }), { recorded: false, reason: 'STALE_LEASE' });
});

test('late terminal acks are accepted with an older lease generation', () => {
  const ambiguous = { ...ackInput, outcome: 'ambiguous', observedState: 'ambiguous', leaseGeneration: 1 };
  assert.deepEqual(evaluateCallAck(ambiguous), { recorded: true, reason: 'OK' });
  const rejected = { ...ackInput, outcome: 'rejected_before_action', leaseGeneration: 1 };
  assert.deepEqual(evaluateCallAck(rejected), { recorded: true, reason: 'OK' });
});

test('identical acks re-ack while conflicting outcomes never overwrite', () => {
  const first = { ...recorded, outcome: 'accepted', observedState: 'idle' };
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: first }), { recorded: true, reason: 'OK' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: first, observedState: 'dialing' }),
    { recorded: false, reason: 'CONFLICT' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: first, outcome: 'ambiguous' }),
    { recorded: false, reason: 'CONFLICT' });
});

test('late no-action claims conflict with recorded action evidence', () => {
  const terminal = {
    ...recorded,
    state: 'cleanup_confirmed',
    lastTransition: { fromState: 'ended', toState: 'cleanup_confirmed' },
    history: [{ fromState: 'ended', toState: 'cleanup_confirmed' }],
    terminal: true,
  };
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: terminal }), { recorded: true, reason: 'OK' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: terminal, outcome: 'rejected_before_action' }),
    { recorded: false, reason: 'CONFLICT' });
  const progressed = {
    ...recorded,
    state: 'dialing',
    lastTransition: { fromState: 'idle', toState: 'dialing' },
    history: [{ fromState: 'idle', toState: 'dialing' }],
  };
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: progressed, outcome: 'rejected_before_action' }),
    { recorded: false, reason: 'CONFLICT' });
  assert.deepEqual(evaluateCallAck({ ...ackInput, command: progressed }), { recorded: true, reason: 'OK' });
});

test('lifecycle enforces the table, re-acks duplicates, and keeps terminal state on conflict', () => {
  const base = {
    command: recorded,
    runId: 'run-1',
    leaseId: 'lease-1',
    leaseGeneration: 2,
    sessionGeneration: 1,
    currentSessionGeneration: 1,
    fromState: 'idle',
    toState: 'dialing',
  };
  assert.deepEqual(evaluateCallLifecycle(base), { recorded: true, reason: 'OK' });
  assert.deepEqual(evaluateCallLifecycle({ ...base, fromState: 'idle', toState: 'answered' }),
    { recorded: false, reason: 'INVALID_TRANSITION' });
  assert.deepEqual(evaluateCallLifecycle({ ...base, fromState: 'ringing', toState: 'answered' }),
    { recorded: false, reason: 'INVALID_TRANSITION' });
  const progressed = {
    ...recorded,
    state: 'ringing',
    lastTransition: { fromState: 'dialing', toState: 'ringing' },
    history: [{ fromState: 'idle', toState: 'dialing' }, { fromState: 'dialing', toState: 'ringing' }],
  };
  assert.deepEqual(evaluateCallLifecycle({ ...base, command: progressed, fromState: 'dialing', toState: 'ringing' }),
    { recorded: true, reason: 'OK' });
  assert.deepEqual(evaluateCallLifecycle({ ...base, command: progressed, fromState: 'idle', toState: 'dialing' }),
    { recorded: true, reason: 'OK' });
  const terminal = { ...progressed, state: 'cleanup_confirmed', terminal: true };
  assert.deepEqual(evaluateCallLifecycle({ ...base, command: terminal, fromState: 'ended', toState: 'cleanup_confirmed' }),
    { recorded: true, reason: 'OK' });
  assert.deepEqual(evaluateCallLifecycle({ ...base, command: terminal, fromState: 'idle', toState: 'dialing' }),
    { recorded: false, reason: 'CONFLICT' });
  assert.deepEqual(evaluateCallLifecycle({ ...base, command: { ...recorded, rejected: true } }),
    { recorded: false, reason: 'CONFLICT' });
});

test('cleanup_confirmed reconciles from any recorded state including quarantine', () => {
  const base = {
    command: { ...recorded, state: 'quarantined', terminal: true },
    runId: 'run-1',
    leaseId: 'lease-1',
    leaseGeneration: 2,
    sessionGeneration: 1,
    currentSessionGeneration: 1,
    fromState: 'quarantined',
    toState: 'cleanup_confirmed',
  };
  assert.deepEqual(evaluateCallLifecycle(base), { recorded: true, reason: 'OK' });
  const late = { ...base, leaseGeneration: 1, toState: 'cleanup_unconfirmed', fromState: 'ambiguous' };
  assert.deepEqual(evaluateCallLifecycle({ ...late, command: { ...recorded, state: 'ambiguous' } }),
    { recorded: true, reason: 'OK' });
});

test('lease expiry enforces the 60-second ceiling', () => {
  const now = 1_730_000_000_000;
  assert.deepEqual(evaluateLeaseExpiry(now + 60_000, now), { valid: true, reason: 'OK' });
  assert.deepEqual(evaluateLeaseExpiry(now + 60_001, now), { valid: false, reason: 'CEILING_EXCEEDED' });
  assert.deepEqual(evaluateLeaseExpiry(now, now), { valid: false, reason: 'EXPIRED' });
  assert.deepEqual(evaluateLeaseExpiry(now - 1, now), { valid: false, reason: 'EXPIRED' });
});

test('lease sessions fence renew, release, and use to the bound generation', () => {
  assert.deepEqual(evaluateLeaseSession(3, 3), { current: true, reason: 'OK' });
  assert.deepEqual(evaluateLeaseSession(3, 2), { current: false, reason: 'STALE_SESSION' });
  assert.deepEqual(evaluateLeaseSession(2, 3), { current: false, reason: 'SESSION_MISMATCH' });
  const current = { leaseId: 'lease-1', runId: 'run-1', generation: 2, sessionGeneration: 1 };
  assert.equal(isLeaseFenceMatch({ ...current }, current), true);
  assert.equal(isLeaseFenceMatch({ ...current, generation: 3 }, current), false);
  assert.equal(isLeaseFenceMatch({ ...current, sessionGeneration: 2 }, current), false);
  assert.equal(isLeaseFenceMatch({ ...current, leaseId: 'lease-2' }, current), false);
});

test('renewal is due at half the TTL across the 120-second window', () => {
  assert.equal(leaseRenewalDueAt(1_000_060_000, 1_000_000_000), 1_000_030_000);
  const schedule = renewalScheduleForCallWindow({ windowStartMs: 1_000_000_000, leaseTtlMs: 60_000 });
  assert.deepEqual(schedule, [1_000_030_000, 1_000_060_000, 1_000_090_000]);
  assert.deepEqual(renewalScheduleForCallWindow({ windowStartMs: 1_000_000_000, leaseTtlMs: 0 }), []);
  for (const due of schedule) {
    assert.ok(due < 1_000_000_000 + 120_000);
  }
});

test('dispatch gate denies every missing input and stays disabled when all pass', () => {
  const pass = {
    sessionCurrent: true, presenceFresh: true, quarantined: false,
    ready: true, quotaReserved: true, leaseValid: true,
  };
  assert.deepEqual(evaluateCallDispatchGate(pass), { allowed: false, reason: 'CALL_DISPATCH_DISABLED' });
  const cases = [
    [{ ...pass, sessionCurrent: false }, 'STALE_SESSION'],
    [{ ...pass, presenceFresh: false }, 'DEVICE_OFFLINE'],
    [{ ...pass, quarantined: true }, 'DEVICE_QUARANTINED'],
    [{ ...pass, ready: false }, 'DEVICE_NOT_READY'],
    [{ ...pass, quotaReserved: false }, 'QUOTA_RESERVATION_MISSING'],
    [{ ...pass, leaseValid: false }, 'LEASE_MISSING_OR_STALE'],
  ];
  for (const [input, reason] of cases) {
    assert.deepEqual(evaluateCallDispatchGate(input), { allowed: false, reason });
  }
  assert.deepEqual(evaluateCallDispatchGate({
    sessionCurrent: false, presenceFresh: false, quarantined: true,
    ready: false, quotaReserved: false, leaseValid: false,
  }), { allowed: false, reason: 'DEVICE_OFFLINE' });
});

test('device states map onto server attempt opinions without inventing progress', () => {
  assert.deepEqual(mapDeviceStateToAttemptStatus('idle'), { attempt: 'reserved', quota: 'reserved' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('ringing'), { attempt: 'dialing', quota: 'dispatched' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('answered'), { attempt: 'connected', quota: 'connected' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('busy'), { attempt: 'ended', quota: 'unknown' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('ended'), { attempt: 'ended', quota: 'unknown' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('cleanup_confirmed'), { attempt: 'ended', quota: 'unknown' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('cleanup_unconfirmed'), { attempt: 'unknown', quota: 'unknown' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('ambiguous'), { attempt: 'unknown', quota: 'unknown' });
  assert.deepEqual(mapDeviceStateToAttemptStatus('quarantined'), { attempt: 'unknown', quota: 'unknown' });
});

test('ambiguity matrix retains every reservation and never redials', () => {
  for (const situation of ['lost_ack_after_possible_action', 'crash_after_claim', 'end_cleanup_unconfirmed',
    'renew_heartbeat_readiness_lost_in_call', 'dial_expired_no_ack', 'conflicting_duplicate']) {
    const decision = evaluateCallAmbiguity(situation);
    assert.equal(decision.retainReservation, true, situation);
    assert.equal(decision.redialAllowed, false, situation);
  }
  assert.equal(evaluateCallAmbiguity('renew_heartbeat_readiness_lost_in_call').requestLocalStop, true);
  assert.equal(evaluateCallAmbiguity('crash_after_claim').requestLocalStop, true);
  assert.equal(evaluateCallAmbiguity('lost_ack_after_possible_action').requestLocalStop, false);
  assert.equal(evaluateCallAmbiguity('dial_expired_no_ack').quarantine, false);
  assert.equal(evaluateCallAmbiguity('end_cleanup_unconfirmed').quarantine, true);
  assert.equal(mayReleaseReservation('rejected_before_action'), true);
  assert.equal(mayReleaseReservation('accepted'), false);
  assert.equal(mayReleaseReservation('ambiguous'), false);
});

test('reconnect never resumes and cross-system reconciliation never claims atomicity', () => {
  assert.deepEqual(evaluateReconnectCommand({
    terminal: true, rejected: false, sessionGeneration: 1, currentSessionGeneration: 2,
  }), { action: 'retain_terminal', resume: false });
  assert.deepEqual(evaluateReconnectCommand({
    terminal: false, rejected: false, sessionGeneration: 1, currentSessionGeneration: 2,
  }), { action: 'mark_unknown_quarantine', resume: false });
  assert.deepEqual(evaluateReconnectCommand({
    terminal: false, rejected: true, sessionGeneration: 1, currentSessionGeneration: 2,
  }), { action: 'retain_terminal', resume: false });
  assert.deepEqual(reconcileReservationAndLease({ reservation: 'uncertain', lease: 'uncertain' }),
    { releaseReservation: false, releaseLease: false });
  assert.deepEqual(reconcileReservationAndLease({ reservation: 'certain_released', lease: 'uncertain' }),
    { releaseReservation: true, releaseLease: false });
  assert.deepEqual(reconcileReservationAndLease({ reservation: 'certain_released', lease: 'certain_released' }),
    { releaseReservation: true, releaseLease: true });
});
