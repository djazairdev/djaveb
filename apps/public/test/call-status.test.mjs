import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DemoVerificationSnapshotSchema } from '@djaveb/api-client';

import {
  CALL_STATUS_MAX_POLL_DELAY_MS,
  CALL_STATUS_POLL_INTERVAL_MS,
  callElapsedSeconds,
  callGrantExpired,
  callPollDelayMs,
  callStateOrbState,
  callStatusServiceStatus,
  describeCallStatus,
  formatCallDuration,
  initialCallStatusPoll,
  reduceCallStatusPoll,
} from '../src/features/public/call-status.ts';

const snapshotFixture = () => DemoVerificationSnapshotSchema.parse({
  verificationId: 'ver_demo001',
  serverNowMs: 1_700_000_000_000,
  grantExpiresAtMs: 1_700_000_600_000,
  status: 'verified',
  callHandoff: { status: 'call_queued', callId: 'call_demo001' },
});

const reportFixture = (overrides = {}) => ({
  state: 'connected',
  serverNowMs: 1_700_000_100_000,
  connectedAtMs: 1_700_000_080_000,
  endedAtMs: null,
  cancelOffered: true,
  ...overrides,
});

const livePollFixture = (reportOverrides = {}, receivedAtMs = 1_700_000_101_000) => (
  reduceCallStatusPoll(
    initialCallStatusPoll(true),
    { type: 'report', report: reportFixture(reportOverrides), receivedAtMs },
  )
);

const describeFixture = (overrides = {}) => describeCallStatus({
  snapshot: snapshotFixture(),
  snapshotReceivedAtMs: 1_700_000_005_000,
  poll: initialCallStatusPoll(false),
  nowMs: 1_700_000_010_000,
  cancelRequested: false,
  ...overrides,
});

test('live call-status reads stay unavailable until the backend contract lands', () => {
  assert.equal(callStatusServiceStatus(), 'unavailable');
  assert.equal(CALL_STATUS_POLL_INTERVAL_MS, 2000);
  assert.equal(CALL_STATUS_MAX_POLL_DELAY_MS, 15000);
});

test('initial poll reflects whether a status reader exists', () => {
  assert.deepEqual(initialCallStatusPoll(false), {
    phase: 'unavailable',
    report: null,
    receivedAtMs: null,
    consecutiveFailures: 0,
  });
  assert.deepEqual(initialCallStatusPoll(true), {
    phase: 'loading',
    report: null,
    receivedAtMs: null,
    consecutiveFailures: 0,
  });
});

test('unavailable event resets the whole poll state', () => {
  const live = livePollFixture();
  assert.equal(live.phase, 'live');
  assert.deepEqual(reduceCallStatusPoll(live, { type: 'unavailable' }), initialCallStatusPoll(false));
});

test('reset recovers from unavailable and never leaks the previous call report', () => {
  const recovered = reduceCallStatusPoll(initialCallStatusPoll(false), { type: 'reset' });
  assert.deepEqual(recovered, initialCallStatusPoll(true));
  assert.deepEqual(reduceCallStatusPoll(livePollFixture(), { type: 'reset' }), initialCallStatusPoll(true));
  const revived = reduceCallStatusPoll(recovered, {
    type: 'report',
    report: reportFixture({ state: 'dialing' }),
    receivedAtMs: 1_700_000_140_000,
  });
  assert.equal(revived.phase, 'live');
  assert.equal(revived.report.state, 'dialing');
  assert.equal(revived.consecutiveFailures, 0);
});

test('fetching never leaves unavailable and keeps a live report visible', () => {
  assert.equal(reduceCallStatusPoll(initialCallStatusPoll(false), { type: 'fetching' }).phase, 'unavailable');
  assert.equal(reduceCallStatusPoll(initialCallStatusPoll(true), { type: 'fetching' }).phase, 'loading');
  const live = livePollFixture();
  assert.equal(reduceCallStatusPoll(live, { type: 'fetching' }), live);
});

test('terminal reports stay sticky against late arrivals', () => {
  const completed = livePollFixture({ state: 'completed', endedAtMs: 1_700_000_120_000 });
  assert.equal(completed.phase, 'live');
  const late = reduceCallStatusPoll(completed, {
    type: 'report',
    report: reportFixture({ state: 'failed' }),
    receivedAtMs: 1_700_000_130_000,
  });
  assert.equal(late, completed);
  assert.equal(late.report.state, 'completed');
  const failed = livePollFixture({ state: 'failed', endedAtMs: 1_700_000_120_000 });
  const revived = reduceCallStatusPoll(failed, {
    type: 'report',
    report: reportFixture({ state: 'connected' }),
    receivedAtMs: 1_700_000_130_000,
  });
  assert.equal(revived, failed);
  assert.equal(
    reduceCallStatusPoll(completed, { type: 'transient-error' }),
    completed,
  );
});

test('transient errors keep loading before the first report and stale after it', () => {
  const loading = reduceCallStatusPoll(initialCallStatusPoll(true), { type: 'transient-error' });
  assert.equal(loading.phase, 'loading');
  assert.equal(loading.report, null);
  assert.equal(loading.consecutiveFailures, 1);
  const stale = reduceCallStatusPoll(livePollFixture(), { type: 'transient-error' });
  assert.equal(stale.phase, 'stale');
  assert.equal(stale.report.state, 'connected');
  assert.equal(stale.consecutiveFailures, 1);
  const recovered = reduceCallStatusPoll(stale, {
    type: 'report',
    report: reportFixture({ state: 'ringing' }),
    receivedAtMs: 1_700_000_140_000,
  });
  assert.equal(recovered.phase, 'live');
  assert.equal(recovered.report.state, 'ringing');
  assert.equal(recovered.consecutiveFailures, 0);
});

test('orb mapping follows the API-reported state with static terminal art', () => {
  assert.equal(callStateOrbState('queued', 'live'), 'idle');
  assert.equal(callStateOrbState('dialing', 'live'), 'connecting');
  assert.equal(callStateOrbState('ringing', 'live'), 'connecting');
  assert.equal(callStateOrbState('connected', 'live'), 'listening');
  assert.equal(callStateOrbState('completed', 'live'), 'disabled');
  assert.equal(callStateOrbState('failed', 'live'), 'disabled');
  assert.equal(callStateOrbState('connected', 'stale'), 'listening');
  assert.equal(callStateOrbState('queued', 'loading'), 'connecting');
  assert.equal(callStateOrbState('connected', 'unavailable'), 'disabled');
});

test('elapsed time derives from the server connected timestamp', () => {
  const report = reportFixture();
  assert.equal(callElapsedSeconds(report, 1_700_000_101_000, 1_700_000_106_000), 25);
  const reconnected = callElapsedSeconds(report, 1_700_000_111_000, 1_700_000_116_000);
  assert.equal(reconnected, 25);
  assert.equal(
    callElapsedSeconds(reportFixture({ endedAtMs: 1_700_000_095_000 }), 1_700_000_101_000, 1_700_000_200_000),
    15,
  );
  assert.equal(callElapsedSeconds(reportFixture({ connectedAtMs: null }), 1_700_000_101_000, 1_700_000_106_000), null);
  assert.equal(
    callElapsedSeconds(reportFixture({ connectedAtMs: 1_700_000_200_000 }), 1_700_000_101_000, 1_700_000_106_000),
    0,
  );
});

test('without a status report only the handoff queued fact renders', () => {
  const view = describeFixture();
  assert.equal(view.phase, 'unavailable');
  assert.equal(view.callState, 'queued');
  assert.equal(view.orbState, 'disabled');
  assert.equal(view.elapsedSeconds, null);
  assert.equal(view.finalDurationSeconds, null);
  assert.equal(view.canCancel, false);
  assert.equal(view.cancelPending, false);
  assert.equal(view.isTerminal, false);
  assert.equal(view.completedSuccessfully, false);
  assert.equal(view.grantExpired, false);
  for (const forbidden of ['dialing', 'ringing', 'connected', 'completed', 'failed']) {
    assert.notEqual(view.callState, forbidden);
  }
});

test('live reports render their own state, orb, and server-derived duration', () => {
  const dialing = describeFixture({ poll: livePollFixture({ state: 'dialing', cancelOffered: true }) });
  assert.equal(dialing.callState, 'dialing');
  assert.equal(dialing.orbState, 'connecting');
  assert.equal(dialing.canCancel, true);
  const ringing = describeFixture({ poll: livePollFixture({ state: 'ringing', cancelOffered: false }) });
  assert.equal(ringing.callState, 'ringing');
  assert.equal(ringing.orbState, 'connecting');
  assert.equal(ringing.canCancel, false);
  const connected = describeFixture({
    poll: livePollFixture({ state: 'connected' }),
    nowMs: 1_700_000_106_000,
  });
  assert.equal(connected.callState, 'connected');
  assert.equal(connected.orbState, 'listening');
  assert.equal(connected.elapsedSeconds, 25);
  assert.equal(connected.finalDurationSeconds, null);
  assert.equal(connected.canCancel, true);
});

test('grant expiry is estimated from the last server timestamp', () => {
  assert.equal(callGrantExpired(1_700_000_000_000, 1_700_000_005_000, 1_700_000_010_000, 1_700_000_600_000), false);
  assert.equal(callGrantExpired(1_700_000_700_000, 1_700_000_101_000, 1_700_000_701_000, 1_700_000_600_000), true);
  assert.equal(callGrantExpired(1_700_000_600_000, 1_700_000_600_000, 1_700_000_600_000, 1_700_000_600_000), false);
});

test('cancel stays pending until the API confirms a terminal outcome', () => {
  const offered = describeFixture({ poll: livePollFixture({ state: 'connected' }) });
  assert.equal(offered.canCancel, true);
  assert.equal(offered.cancelPending, false);
  const pending = describeFixture({ poll: livePollFixture({ state: 'connected' }), cancelRequested: true });
  assert.equal(pending.canCancel, false);
  assert.equal(pending.cancelPending, true);
  const confirmed = describeFixture({
    poll: livePollFixture({ state: 'failed', endedAtMs: 1_700_000_120_000 }),
    cancelRequested: true,
  });
  assert.equal(confirmed.isTerminal, true);
  assert.equal(confirmed.cancelPending, false);
  assert.equal(confirmed.canCancel, false);
  assert.equal(confirmed.completedSuccessfully, false);
});

test('stale reads never enable cancellation', () => {
  const stale = reduceCallStatusPoll(livePollFixture({ state: 'connected' }), { type: 'transient-error' });
  const view = describeFixture({ poll: stale });
  assert.equal(view.phase, 'stale');
  assert.equal(view.callState, 'connected');
  assert.equal(view.canCancel, false);
});

test('confirmed successful completion triggers the feedback advance', () => {
  const view = describeFixture({
    poll: livePollFixture({ state: 'completed', endedAtMs: 1_700_000_120_000, cancelOffered: false }),
    nowMs: 1_700_000_200_000,
  });
  assert.equal(view.isTerminal, true);
  assert.equal(view.completedSuccessfully, true);
  assert.equal(view.finalDurationSeconds, 40);
  assert.equal(view.elapsedSeconds, null);
  assert.equal(view.orbState, 'disabled');
});

test('an expired grant stops polling and clears cancel affordances', () => {
  const view = describeFixture({
    poll: livePollFixture({ state: 'connected', serverNowMs: 1_700_000_700_000 }),
    nowMs: 1_700_000_701_000,
    cancelRequested: true,
  });
  assert.equal(view.grantExpired, true);
  assert.equal(view.canCancel, false);
  assert.equal(view.cancelPending, false);
});

test('poll delay backs off with a bounded ceiling', () => {
  assert.equal(callPollDelayMs(0), 2000);
  assert.equal(callPollDelayMs(1), 4000);
  assert.equal(callPollDelayMs(2), 8000);
  assert.equal(callPollDelayMs(3), 15000);
  assert.equal(callPollDelayMs(10), 15000);
});

test('call durations format as minutes and padded seconds', () => {
  assert.equal(formatCallDuration(0), '0:00');
  assert.equal(formatCallDuration(7), '0:07');
  assert.equal(formatCallDuration(65), '1:05');
  assert.equal(formatCallDuration(754), '12:34');
  assert.equal(formatCallDuration(-3), '0:00');
});
