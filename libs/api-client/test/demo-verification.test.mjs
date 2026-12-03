import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createApiClient, DemoVerificationOperations } from '../src/index.ts';

const grant = 'A'.repeat(43);
const mutationHeaders = {
  'cf-turnstile-response': 'test-challenge',
  'idempotency-key': '05310df2-688e-4dc9-bcc4-90cb5030d817',
};
const authorization = `Bearer ${grant}`;
const baseSnapshot = { verificationId: 'verification_1', serverNowMs: 1_000, grantExpiresAtMs: 10_000 };
const challenge = {
  challengeVersion: 1,
  deliveryStatus: 'sent',
  codeExpiresAtMs: 3_000,
  resendAvailableAtMs: 1_500,
  canResend: false,
  attemptsRemaining: 2,
};

test('landing verification operations publish shared paths and validate mutation headers', () => {
  const { create, status, resend, confirm, invalidate } = DemoVerificationOperations;
  assert.deepEqual(Object.values({ create, status, resend, confirm, invalidate }).map(({ method, path }) => [method, path]), [
    ['POST', '/api/v1/demo-verifications'],
    ['GET', '/api/v1/demo-verifications/:verificationId'],
    ['POST', '/api/v1/demo-verifications/:verificationId/resend'],
    ['POST', '/api/v1/demo-verifications/:verificationId/confirm'],
    ['POST', '/api/v1/demo-verifications/:verificationId/invalidate'],
  ]);
  assert.equal(create.headers.safeParse(mutationHeaders).success, true);
  assert.equal(status.headers.safeParse({ authorization }).success, true);
  assert.equal(status.params.safeParse({ verificationId: '../verification_1' }).success, false);
  for (const operation of [resend, confirm, invalidate]) {
    assert.equal(operation.headers.safeParse({ authorization, ...mutationHeaders }).success, true);
    assert.equal(operation.headers.safeParse(mutationHeaders).success, false);
    assert.equal(operation.headers.safeParse({ authorization }).success, false);
  }
  assert.equal(create.headers.safeParse({ ...mutationHeaders, 'idempotency-key': 'predictable' }).success, false);
  assert.equal(status.headers.safeParse({ authorization: 'Bearer short' }).success, false);
});

test('start canonicalizes the phone and challenge mutations retain exact version and code', () => {
  const { create, resend, confirm, invalidate } = DemoVerificationOperations;
  const body = { phone: '٠٥٥٠١٢٣٤٥٦', callLanguage: 'darija', callType: 'order-confirmation', consent: true };
  assert.equal(create.body.parse(body).phone, '+213550123456');
  assert.equal(create.body.safeParse({ ...body, consent: false }).success, false);
  assert.equal(confirm.body.parse({ expectedChallengeVersion: 1, code: '012345' }).code, '012345');
  for (const code of [123456, '12345', '١٢٣٤٥٦', ' 123456', '123456 ']) {
    assert.equal(confirm.body.safeParse({ expectedChallengeVersion: 1, code }).success, false);
  }
  assert.equal(confirm.body.safeParse({ code: '012345' }).success, false);
  assert.equal(resend.body.safeParse({ expectedChallengeVersion: 0 }).success, false);
  assert.equal(resend.body.safeParse({ expectedChallengeVersion: 2 }).success, true);
  assert.equal(invalidate.body.safeParse({ phone: body.phone }).success, false);
});

test('status reads can recover a verified handoff without accepting premature call IDs or credentials', () => {
  const { create, status, confirm } = DemoVerificationOperations;
  const pending = { ...baseSnapshot, status: 'pending_delivery', challenge: { ...challenge, deliveryStatus: 'pending' } };
  assert.equal(create.response.safeParse({ grant, snapshot: pending }).success, true);
  assert.equal(status.response.safeParse({ grant, snapshot: pending }).success, false);
  const verified = { ...baseSnapshot, status: 'verified' };
  const queued = { status: 'call_queued', callId: 'call_1' };
  const unavailable = { status: 'call_unavailable', reasonCode: 'CALL_DISPATCH_DISABLED' };
  for (const callHandoff of [queued, unavailable]) {
    const snapshot = { ...verified, callHandoff };
    assert.deepEqual(confirm.response.parse({ snapshot }), status.response.parse({ snapshot }));
  }
  assert.equal(status.response.safeParse({ snapshot: { ...pending, callHandoff: queued } }).success, false);
  assert.equal(status.response.safeParse({ snapshot: { ...verified, callHandoff: { ...unavailable, callId: 'call_1' } } }).success, false);
  assert.equal(status.response.safeParse({ snapshot: { ...pending, code: '012345' } }).success, false);
  assert.equal(status.response.safeParse({ snapshot: { ...pending, phone: '+213550123456' } }).success, false);
  assert.equal(status.response.safeParse({ snapshot: { ...pending, challenge: { ...challenge, deliveryStatus: 'ambiguous' } } }).success, false);
  const noAttempts = { ...baseSnapshot, status: 'awaiting_code', challenge: { ...challenge, attemptsRemaining: 0 } };
  assert.equal(status.response.safeParse({ snapshot: noAttempts }).success, false);
  const exhausted = { ...baseSnapshot, status: 'exhausted', challenge: { ...challenge, attemptsRemaining: 0, canResend: false, resendAvailableAtMs: null } };
  assert.equal(status.response.safeParse({ snapshot: exhausted }).success, true);
  assert.equal(status.response.safeParse({ snapshot: { ...exhausted, challenge: { ...exhausted.challenge, canResend: true } } }).success, false);
});

test('typed confirmation client sends the grant, challenge version, code, Turnstile and idempotency key', async () => {
  const calls = [];
  const client = createApiClient({
    baseUrl: 'https://api.example.test',
    fetcher: async (input, init) => {
      calls.push({ url: new URL(input), init });
      return Response.json({ snapshot: { ...baseSnapshot, status: 'verified', callHandoff: {
        status: 'call_unavailable', reasonCode: 'CALL_DISPATCH_DISABLED',
      } } });
    },
  });
  const idempotencyKey = '05310df2-688e-4dc9-bcc4-90cb5030d817';
  await client.confirmDemoVerification('verification_1', grant,
    { expectedChallengeVersion: 1, code: '012345' }, 'fresh-turnstile-token', idempotencyKey);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url.pathname, '/api/v1/demo-verifications/verification_1/confirm');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.headers.authorization, `Bearer ${grant}`);
  assert.equal(calls[0].init.headers['cf-turnstile-response'], 'fresh-turnstile-token');
  assert.equal(calls[0].init.headers['idempotency-key'], idempotencyKey);
  assert.deepEqual(JSON.parse(calls[0].init.body), { expectedChallengeVersion: 1, code: '012345' });
});
