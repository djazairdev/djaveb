import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DemoVerificationIdempotencyKeySchema, DemoVerificationSnapshotSchema } from '@djaveb/api-client';
import {
  changeNumberDraft,
  describeVerificationCode,
  detectInvalidAttempt,
  planChangeNumber,
  refreshVerificationSnapshot,
  secondsUntilServerMoment,
  stepForVerification,
} from '../src/features/public/api.ts';

const verificationId = 'ver_demo001';
const serverNowMs = 1_700_000_000_000;
const receivedAtMs = 1_700_000_005_000;

const challengeFixture = (overrides = {}) => ({
  challengeVersion: 1,
  deliveryStatus: 'sent',
  codeExpiresAtMs: serverNowMs + 300_000,
  resendAvailableAtMs: null,
  canResend: true,
  attemptsRemaining: 5,
  ...overrides,
});

const snapshotFixture = (status, challengeOverrides = {}) => DemoVerificationSnapshotSchema.parse({
  verificationId,
  serverNowMs,
  grantExpiresAtMs: serverNowMs + 600_000,
  status,
  challenge: challengeFixture(challengeOverrides),
});

const verifiedFixture = (handoff) => DemoVerificationSnapshotSchema.parse({
  verificationId,
  serverNowMs,
  grantExpiresAtMs: serverNowMs + 600_000,
  status: 'verified',
  callHandoff: handoff,
});

const invalidatedFixture = () => DemoVerificationSnapshotSchema.parse({
  verificationId,
  serverNowMs,
  grantExpiresAtMs: serverNowMs + 600_000,
  status: 'invalidated',
  invalidatedAtMs: serverNowMs + 10_000,
});

const verificationFixture = (snapshot, overrides = {}) => ({
  phone: '+213550123456',
  verificationId,
  grant: 'g'.repeat(43),
  snapshot,
  receivedAtMs,
  confirmIntent: null,
  resendIntent: null,
  invalidateIntent: null,
  ...overrides,
});

test('server countdowns honor elapsed client time and clamp the past to zero', () => {
  assert.equal(secondsUntilServerMoment(serverNowMs + 60_000, serverNowMs, receivedAtMs, receivedAtMs), 60);
  assert.equal(secondsUntilServerMoment(serverNowMs + 60_000, serverNowMs, receivedAtMs, receivedAtMs + 10_000), 50);
  assert.equal(secondsUntilServerMoment(serverNowMs + 1_500, serverNowMs, receivedAtMs, receivedAtMs), 2);
  assert.equal(secondsUntilServerMoment(serverNowMs - 5_000, serverNowMs, receivedAtMs, receivedAtMs), 0);
  assert.equal(secondsUntilServerMoment(serverNowMs + 60_000, serverNowMs, receivedAtMs, receivedAtMs + 90_000), 0);
});

test('code view exposes delivery, attempts, and version without overriding them', () => {
  const view = describeVerificationCode(
    verificationFixture(snapshotFixture('awaiting_code', { deliveryStatus: 'sent', attemptsRemaining: 3 })),
    receivedAtMs,
  );
  assert.equal(view.status, 'awaiting_code');
  assert.equal(view.delivery, 'sent');
  assert.equal(view.challengeVersion, 1);
  assert.equal(view.attemptsRemaining, 3);
  assert.equal(view.codeExpired, false);
  assert.equal(view.grantExpired, false);
});

test('resend stays gated until the server cooldown elapses', () => {
  const waiting = describeVerificationCode(
    verificationFixture(snapshotFixture('awaiting_code', { canResend: true, resendAvailableAtMs: serverNowMs + 30_000 })),
    receivedAtMs,
  );
  assert.equal(waiting.resendInSeconds, 30);
  assert.equal(waiting.canResendNow, false);
  const ready = describeVerificationCode(
    verificationFixture(snapshotFixture('awaiting_code', { canResend: true, resendAvailableAtMs: serverNowMs - 1_000 })),
    receivedAtMs,
  );
  assert.equal(ready.resendInSeconds, 0);
  assert.equal(ready.canResendNow, true);
  const unscheduled = describeVerificationCode(
    verificationFixture(snapshotFixture('pending_delivery', {
      deliveryStatus: 'pending',
      canResend: true,
      resendAvailableAtMs: null,
    })),
    receivedAtMs,
  );
  assert.equal(unscheduled.resendInSeconds, null);
  assert.equal(unscheduled.canResendNow, true);
});

test('resend veto survives favorable timestamps and exhausted challenges', () => {
  const vetoed = describeVerificationCode(
    verificationFixture(snapshotFixture('awaiting_code', { canResend: false, resendAvailableAtMs: serverNowMs - 60_000 })),
    receivedAtMs,
  );
  assert.equal(vetoed.canResendNow, false);
  const exhausted = describeVerificationCode(
    verificationFixture(DemoVerificationSnapshotSchema.parse({
      verificationId,
      serverNowMs,
      grantExpiresAtMs: serverNowMs + 600_000,
      status: 'exhausted',
      challenge: challengeFixture({ attemptsRemaining: 0, canResend: false, resendAvailableAtMs: null }),
    })),
    receivedAtMs,
  );
  assert.equal(exhausted.status, 'exhausted');
  assert.equal(exhausted.attemptsRemaining, 0);
  assert.equal(exhausted.canResendNow, false);
  assert.equal(exhausted.resendInSeconds, null);
});

test('code view flags expired codes, deliveries, and grants', () => {
  const expiredStatus = describeVerificationCode(verificationFixture(snapshotFixture('expired')), receivedAtMs);
  assert.equal(expiredStatus.codeExpired, true);
  const expiredDelivery = describeVerificationCode(
    verificationFixture(snapshotFixture('awaiting_code', { deliveryStatus: 'expired' })),
    receivedAtMs,
  );
  assert.equal(expiredDelivery.codeExpired, true);
  const freshGrant = describeVerificationCode(verificationFixture(snapshotFixture('awaiting_code')), receivedAtMs);
  assert.equal(freshGrant.grantExpired, false);
  const staleGrant = describeVerificationCode(
    verificationFixture(snapshotFixture('awaiting_code')),
    receivedAtMs + 601_000,
  );
  assert.equal(staleGrant.grantExpired, true);
});

test('verified and invalidated snapshots clear the code view', () => {
  for (const snapshot of [
    verifiedFixture({ status: 'call_queued', callId: 'call_demo001' }),
    verifiedFixture({ status: 'call_unavailable', reasonCode: 'GATEWAY_UNAVAILABLE' }),
    invalidatedFixture(),
  ]) {
    const view = describeVerificationCode(verificationFixture(snapshot), receivedAtMs);
    assert.equal(view.delivery, null);
    assert.equal(view.challengeVersion, null);
    assert.equal(view.attemptsRemaining, null);
    assert.equal(view.codeExpired, false);
    assert.equal(view.canResendNow, false);
    assert.equal(view.resendInSeconds, null);
  }
});

test('invalid attempts are detected only from a server-reported drop', () => {
  assert.equal(detectInvalidAttempt(5, 4), true);
  assert.equal(detectInvalidAttempt(1, 0), true);
  assert.equal(detectInvalidAttempt(5, 5), false);
  assert.equal(detectInvalidAttempt(3, 5), false);
  assert.equal(detectInvalidAttempt(null, 4), false);
  assert.equal(detectInvalidAttempt(4, null), false);
  assert.equal(detectInvalidAttempt(null, null), false);
});

test('snapshot refresh keeps intents for the same challenge version', () => {
  const confirmIntent = { fingerprint: 'ver_demo001:1:482916', key: 'key-confirm' };
  const resendIntent = { fingerprint: 'ver_demo001:1:resend', key: 'key-resend' };
  const verification = verificationFixture(
    snapshotFixture('awaiting_code', { attemptsRemaining: 5 }),
    { confirmIntent, resendIntent },
  );
  const next = refreshVerificationSnapshot(
    verification,
    snapshotFixture('awaiting_code', { attemptsRemaining: 4 }),
    receivedAtMs + 20_000,
  );
  assert.equal(next.snapshot.challenge.attemptsRemaining, 4);
  assert.equal(next.receivedAtMs, receivedAtMs + 20_000);
  assert.equal(next.confirmIntent, confirmIntent);
  assert.equal(next.resendIntent, resendIntent);
});

test('snapshot refresh drops code intents when the challenge version advances', () => {
  const invalidateIntent = { fingerprint: 'ver_demo001:invalidate', key: 'key-invalidate' };
  const verification = verificationFixture(
    snapshotFixture('awaiting_code', { challengeVersion: 1 }),
    {
      confirmIntent: { fingerprint: 'ver_demo001:1:482916', key: 'key-confirm' },
      resendIntent: { fingerprint: 'ver_demo001:1:resend', key: 'key-resend' },
      invalidateIntent,
    },
  );
  const next = refreshVerificationSnapshot(
    verification,
    snapshotFixture('awaiting_code', { challengeVersion: 2, attemptsRemaining: 5 }),
    receivedAtMs + 40_000,
  );
  assert.equal(next.snapshot.challenge.challengeVersion, 2);
  assert.equal(next.confirmIntent, null);
  assert.equal(next.resendIntent, null);
  assert.equal(next.invalidateIntent, invalidateIntent);
});

test('modal routing follows the snapshot lifecycle', () => {
  assert.equal(stepForVerification(null), 'confirm');
  assert.equal(stepForVerification(invalidatedFixture()), 'confirm');
  for (const status of ['pending_delivery', 'awaiting_code', 'expired', 'exhausted']) {
    const deliveryStatus = status === 'pending_delivery' ? 'pending' : 'sent';
    const challenge = status === 'exhausted'
      ? { deliveryStatus, attemptsRemaining: 0, canResend: false, resendAvailableAtMs: null }
      : { deliveryStatus };
    assert.equal(stepForVerification(snapshotFixture(status, challenge)), 'code');
  }
  assert.equal(stepForVerification(verifiedFixture({ status: 'call_queued', callId: 'call_demo001' })), 'call');
  assert.equal(
    stepForVerification(verifiedFixture({ status: 'call_unavailable', reasonCode: 'CALL_DISPATCH_DISABLED' })),
    'call',
  );
});

test('change number drops the consent binding and keeps the destination editable', () => {
  const draft = { callType: 'order-confirmation', callLanguage: 'darija', phone: '+213550123456', consent: true };
  assert.deepEqual(changeNumberDraft(draft), { ...draft, consent: false });
  assert.equal(draft.consent, true);
});

test('change number retains the pending invalidation before the verification is dropped', () => {
  const verification = verificationFixture(snapshotFixture('awaiting_code'));
  const pending = planChangeNumber(verification);
  assert.ok(pending !== null);
  assert.equal(pending.verificationId, verificationId);
  assert.equal(pending.phone, '+213550123456');
  assert.equal(pending.intent.fingerprint, `${verificationId}:invalidate`);
  assert.equal(DemoVerificationIdempotencyKeySchema.safeParse(pending.intent.key).success, true);
});

test('change number reuses the stored invalidate key and keeps nothing without a verification', () => {
  assert.equal(planChangeNumber(null), null);
  const intent = { fingerprint: `${verificationId}:invalidate`, key: '123e4567-e89b-12d3-a456-426614174000' };
  const pending = planChangeNumber(
    verificationFixture(snapshotFixture('awaiting_code'), { invalidateIntent: intent }),
  );
  assert.ok(pending !== null);
  assert.equal(pending.intent, intent);
});
