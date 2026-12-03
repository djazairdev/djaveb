import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';

import { DemoVerificationSnapshotSchema } from '@djaveb/api-client';
import {
  buildConfirmSubmission,
  emptyOtpCode,
  reduceOtpCode,
  refreshVerificationSnapshot,
  shouldAutoSubmitOtpInput,
} from '../src/features/public/api.ts';

const verificationId = 'ver_demo001';
const serverNowMs = 1_700_000_000_000;
const receivedAtMs = 1_700_000_005_000;

const challengeFixture = (overrides = {}) => ({
  challengeVersion: 2,
  deliveryStatus: 'sent',
  codeExpiresAtMs: serverNowMs + 300_000,
  resendAvailableAtMs: null,
  canResend: true,
  attemptsRemaining: 4,
  ...overrides,
});

const snapshotFixture = (challengeOverrides = {}) => DemoVerificationSnapshotSchema.parse({
  verificationId,
  serverNowMs,
  grantExpiresAtMs: serverNowMs + 600_000,
  status: 'awaiting_code',
  challenge: challengeFixture(challengeOverrides),
});

const verificationFixture = (snapshot = snapshotFixture(), overrides = {}) => ({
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

const otpStepSourceUrl = new URL('../src/features/public/components/OtpCodeStep.tsx', import.meta.url);

const readOtpStepSource = () => readFile(otpStepSourceUrl, 'utf8');

const effectBodies = (source) => {
  const bodies = [];
  let cursor = 0;
  while (true) {
    const call = source.indexOf('useEffect(', cursor);
    if (call === -1) return bodies;
    const open = source.indexOf('{', call);
    let depth = 0;
    let index = open;
    while (index < source.length) {
      if (source[index] === '{') depth += 1;
      if (source[index] === '}') depth -= 1;
      if (depth === 0) break;
      index += 1;
    }
    bodies.push(source.slice(open, index + 1));
    cursor = index + 1;
  }
};

test('input auto-submit fires once per distinct complete code', () => {
  assert.equal(shouldAutoSubmitOtpInput(null, { digits: '' }), false);
  assert.equal(shouldAutoSubmitOtpInput(null, { digits: '48291' }), false);
  assert.equal(shouldAutoSubmitOtpInput(null, { digits: '482916' }), true);
  assert.equal(shouldAutoSubmitOtpInput('482916', { digits: '482916' }), false);
  assert.equal(shouldAutoSubmitOtpInput('482916', { digits: '000001' }), true);
  assert.equal(shouldAutoSubmitOtpInput('482916', { digits: 'abcdef' }), false);
});

test('separator paste normalizes to a submittable six-digit code', () => {
  const pasted = reduceOtpCode(emptyOtpCode(), { type: 'change', value: '12-34 56' });
  assert.equal(pasted.digits, '123456');
  assert.equal(shouldAutoSubmitOtpInput(null, pasted), true);
  const overlong = reduceOtpCode(emptyOtpCode(), { type: 'change', value: '12-34 56-78-90' });
  assert.equal(overlong.digits, '123456');
  assert.equal(shouldAutoSubmitOtpInput(null, overlong), true);
  const localized = reduceOtpCode(emptyOtpCode(), { type: 'change', value: '٠١٢-٣٤٥ ٦' });
  assert.equal(localized.digits, '012345');
  assert.equal(shouldAutoSubmitOtpInput('012345', localized), false);
  assert.equal(shouldAutoSubmitOtpInput(null, reduceOtpCode(emptyOtpCode(), { type: 'change', value: 'no digits' })), false);
});

test('attempts-drop reset never resubmits the rejected code but retype submits', () => {
  const first = buildConfirmSubmission(verificationFixture(), '482916');
  assert.ok(first !== null);
  const rejected = verificationFixture(snapshotFixture({ attemptsRemaining: 4 }), { confirmIntent: first.intent });
  const refreshed = refreshVerificationSnapshot(rejected, snapshotFixture({ attemptsRemaining: 3 }), receivedAtMs + 20_000);
  assert.equal(refreshed.confirmIntent, first.intent);
  const cleared = reduceOtpCode({ digits: '482916' }, { type: 'clear' });
  assert.deepEqual(cleared, { digits: '' });
  assert.equal(shouldAutoSubmitOtpInput(null, cleared), false);
  const retyped = reduceOtpCode(cleared, { type: 'change', value: '482916' });
  assert.equal(retyped.digits, '482916');
  assert.equal(shouldAutoSubmitOtpInput(null, retyped), true);
  const retry = buildConfirmSubmission(refreshed, '482916');
  assert.ok(retry !== null);
  assert.equal(retry.intent, first.intent);
});

test('version advance retires the stale code and binds the next submit to the new version', () => {
  const first = buildConfirmSubmission(verificationFixture(), '482916');
  assert.ok(first !== null);
  const retired = refreshVerificationSnapshot(
    verificationFixture(snapshotFixture({ challengeVersion: 2 }), { confirmIntent: first.intent }),
    snapshotFixture({ challengeVersion: 3, attemptsRemaining: 5 }),
    receivedAtMs + 40_000,
  );
  assert.equal(retired.confirmIntent, null);
  assert.equal(retired.resendIntent, null);
  assert.equal(shouldAutoSubmitOtpInput(null, emptyOtpCode()), false);
  const fresh = buildConfirmSubmission(retired, '482916');
  assert.ok(fresh !== null);
  assert.deepEqual(fresh.body, { expectedChallengeVersion: 3, code: '482916' });
  assert.equal(fresh.intent.fingerprint, `${verificationId}:3:482916`);
  assert.notEqual(fresh.intent.key, first.intent.key);
});

test('otp input carries no dom length cap so separator paste survives', async () => {
  const source = await readOtpStepSource();
  assert.ok(!source.includes('maxLength'));
  assert.ok(!source.includes('max-length'));
  assert.ok(source.includes('autoComplete="one-time-code"'));
  assert.ok(source.includes('inputMode="numeric"'));
  assert.ok(source.includes('data-testid="otp-code-input"'));
});

test('auto-submit fires only from input events, never from render effects', async () => {
  const source = await readOtpStepSource();
  const bodies = effectBodies(source);
  assert.equal(bodies.length, 3);
  for (const body of bodies) {
    assert.ok(!body.includes('submitCode'));
    assert.ok(!body.includes('shouldAutoSubmitOtpInput'));
    assert.ok(!body.includes('onStoreIntent'));
  }
  assert.ok(source.includes('shouldAutoSubmitOtpInput(submittedRef.current, next)'));
  assert.ok(source.includes('handleInput(event.target.value)'));
  assert.ok(source.includes('onChange={(event)'));
});

test('snapshot transitions reset the submit guard and clear the code', async () => {
  const source = await readOtpStepSource();
  const bodies = effectBodies(source);
  const transitions = bodies.filter((body) => body.includes('detectInvalidAttempt'));
  assert.equal(transitions.length, 1);
  assert.ok(transitions[0].includes('submittedRef.current = null'));
  assert.ok(transitions[0].includes("dispatchCode({ type: 'clear' })"));
  assert.ok(transitions[0].includes('view.challengeVersion'));
  assert.ok(transitions[0].includes('view.attemptsRemaining'));
});

test('code step submits through the typed handlers and requires Turnstile for mutations', async () => {
  const source = await readOtpStepSource();
  assert.ok(source.includes('onConfirm'));
  assert.ok(source.includes('onResend'));
  assert.ok(source.includes('onRefresh'));
  assert.ok(source.includes('TurnstileWidget'));
  assert.ok(source.includes('landingVerifyServiceUnavailableTitle'));
  assert.ok(source.includes('landingVerifyServiceUnavailableBody'));
  assert.ok(!source.includes('fetch('));
});
