import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  DemoVerificationIdempotencyKeySchema,
  DemoVerificationSnapshotSchema,
} from '@djaveb/api-client';
import {
  OTP_CODE_LENGTH,
  buildConfirmSubmission,
  buildInvalidateSubmission,
  buildResendSubmission,
  buildSessionHeaders,
  createIdempotencyKey,
  emptyOtpCode,
  intentKeyFor,
  isOtpCodeComplete,
  isolateLtr,
  reduceOtpCode,
  verificationSessionPath,
} from '../src/features/public/api.ts';

const verificationId = 'ver_demo001';

const challengeFixture = (overrides = {}) => ({
  challengeVersion: 2,
  deliveryStatus: 'sent',
  codeExpiresAtMs: 1_700_000_300_000,
  resendAvailableAtMs: null,
  canResend: true,
  attemptsRemaining: 4,
  ...overrides,
});

const snapshotFixture = (status = 'awaiting_code', challengeOverrides = {}) => (
  DemoVerificationSnapshotSchema.parse({
    verificationId,
    serverNowMs: 1_700_000_000_000,
    grantExpiresAtMs: 1_700_000_600_000,
    status,
    challenge: challengeFixture(challengeOverrides),
  })
);

const verifiedFixture = (handoff = { status: 'call_queued', callId: 'call_demo001' }) => (
  DemoVerificationSnapshotSchema.parse({
    verificationId,
    serverNowMs: 1_700_000_000_000,
    grantExpiresAtMs: 1_700_000_600_000,
    status: 'verified',
    callHandoff: handoff,
  })
);

const invalidatedFixture = () => DemoVerificationSnapshotSchema.parse({
  verificationId,
  serverNowMs: 1_700_000_000_000,
  grantExpiresAtMs: 1_700_000_600_000,
  status: 'invalidated',
  invalidatedAtMs: 1_700_000_010_000,
});

const verificationFixture = (snapshot = snapshotFixture(), overrides = {}) => ({
  phone: '+213550123456',
  verificationId,
  grant: 'g'.repeat(43),
  snapshot,
  receivedAtMs: 1_700_000_005_000,
  confirmIntent: null,
  resendIntent: null,
  invalidateIntent: null,
  ...overrides,
});

test('otp reducer keeps typed digits and truncates pasted input to six', () => {
  assert.equal(OTP_CODE_LENGTH, 6);
  assert.deepEqual(emptyOtpCode(), { digits: '' });
  const typed = reduceOtpCode(emptyOtpCode(), { type: 'change', value: '42' });
  assert.equal(typed.digits, '42');
  const pasted = reduceOtpCode(typed, { type: 'change', value: '7319460852' });
  assert.equal(pasted.digits, '731946');
  assert.deepEqual(reduceOtpCode(pasted, { type: 'clear' }), { digits: '' });
});

test('otp reducer strips separators and normalizes localized digits', () => {
  assert.equal(reduceOtpCode(emptyOtpCode(), { type: 'change', value: '12-34 56' }).digits, '123456');
  assert.equal(reduceOtpCode(emptyOtpCode(), { type: 'change', value: 'call 739201 now' }).digits, '739201');
  assert.equal(reduceOtpCode(emptyOtpCode(), { type: 'change', value: '٠١٢٣٤٥٦٧' }).digits, '012345');
  assert.equal(reduceOtpCode(emptyOtpCode(), { type: 'change', value: '۰۱۲۳۴۵' }).digits, '012345');
  assert.equal(reduceOtpCode(emptyOtpCode(), { type: 'change', value: 'no digits' }).digits, '');
});

test('otp reducer reuses state when normalized input is unchanged', () => {
  const state = { digits: '123456' };
  assert.equal(reduceOtpCode(state, { type: 'change', value: '123456' }), state);
  assert.equal(reduceOtpCode(state, { type: 'change', value: '123456789' }), state);
});

test('otp completeness follows the shared six-digit schema', () => {
  assert.equal(isOtpCodeComplete({ digits: '123456' }), true);
  assert.equal(isOtpCodeComplete({ digits: '000000' }), true);
  for (const digits of ['', '12345', '1234567', 'abcdef', '12345a', ' 123456']) {
    assert.equal(isOtpCodeComplete({ digits }), false);
  }
});

test('ltr isolation wraps values in directional isolates without changing them', () => {
  assert.equal(isolateLtr('+213550123456'), '\u2066+213550123456\u2069');
  assert.equal(isolateLtr('+213550123456').replace(/[\u2066\u2069]/g, ''), '+213550123456');
});

test('idempotency keys are unique uuidv4 values accepted by the contract', () => {
  const first = createIdempotencyKey();
  const second = createIdempotencyKey();
  assert.equal(DemoVerificationIdempotencyKeySchema.safeParse(first).success, true);
  assert.equal(DemoVerificationIdempotencyKeySchema.safeParse(second).success, true);
  assert.notEqual(first, second);
});

test('intent keys stay stable for identical retries and rotate for new intents', () => {
  const created = intentKeyFor(null, 'ver_demo001:2:123456');
  assert.equal(created.fingerprint, 'ver_demo001:2:123456');
  assert.equal(intentKeyFor(created, 'ver_demo001:2:123456'), created);
  const rotated = intentKeyFor(created, 'ver_demo001:2:654321');
  assert.notEqual(rotated.key, created.key);
  assert.equal(rotated.fingerprint, 'ver_demo001:2:654321');
});

test('confirm submission binds the code to the snapshot challenge version', () => {
  const submission = buildConfirmSubmission(verificationFixture(), '482916');
  assert.ok(submission !== null);
  assert.deepEqual(submission.body, { expectedChallengeVersion: 2, code: '482916' });
  assert.equal(submission.intent.fingerprint, 'ver_demo001:2:482916');
});

test('confirm submission reuses the key for a retry and mints one for a new code', () => {
  const verification = verificationFixture();
  const first = buildConfirmSubmission(verification, '482916');
  assert.ok(first !== null);
  const retry = buildConfirmSubmission({ ...verification, confirmIntent: first.intent }, '482916');
  assert.ok(retry !== null);
  assert.equal(retry.intent, first.intent);
  const changed = buildConfirmSubmission({ ...verification, confirmIntent: first.intent }, '000001');
  assert.ok(changed !== null);
  assert.notEqual(changed.intent.key, first.intent.key);
});

test('confirm submission rejects malformed codes and terminal snapshots', () => {
  const verification = verificationFixture();
  for (const code of ['', '12345', 'abcdef', '1234567']) {
    assert.equal(buildConfirmSubmission(verification, code), null);
  }
  assert.equal(buildConfirmSubmission(verificationFixture(verifiedFixture()), '482916'), null);
  assert.equal(buildConfirmSubmission(verificationFixture(invalidatedFixture()), '482916'), null);
});

test('resend submission binds to the challenge version with a stable retry key', () => {
  const verification = verificationFixture();
  const first = buildResendSubmission(verification);
  assert.ok(first !== null);
  assert.deepEqual(first.body, { expectedChallengeVersion: 2 });
  const retry = buildResendSubmission({ ...verification, resendIntent: first.intent });
  assert.ok(retry !== null);
  assert.equal(retry.intent, first.intent);
  assert.equal(buildResendSubmission(verificationFixture(verifiedFixture())), null);
  assert.equal(buildResendSubmission(verificationFixture(invalidatedFixture())), null);
});

test('invalidate submission keeps one stable key per verification', () => {
  const verification = verificationFixture();
  const first = buildInvalidateSubmission(verification);
  assert.equal(first.fingerprint, 'ver_demo001:invalidate');
  assert.equal(buildInvalidateSubmission({ ...verification, invalidateIntent: first }), first);
});

test('session path derives from the contract and rejects unknown ids', () => {
  assert.equal(verificationSessionPath('ver_demo001'), '/api/v1/demo-verifications/ver_demo001');
  assert.throws(() => verificationSessionPath('not an id!'));
  assert.throws(() => verificationSessionPath(''));
});

test('session headers validate the grant, challenge token, and key together', () => {
  const grant = 'g'.repeat(43);
  const headers = buildSessionHeaders(grant, 'turnstile-token', createIdempotencyKey());
  assert.ok(headers !== null);
  assert.equal(headers.authorization, `Bearer ${grant}`);
  assert.equal(buildSessionHeaders('short-grant', 'turnstile-token', createIdempotencyKey()), null);
  assert.equal(buildSessionHeaders(grant, '   ', createIdempotencyKey()), null);
  assert.equal(buildSessionHeaders(grant, 'turnstile-token', 'not-a-uuid'), null);
});
