import assert from 'node:assert/strict';
import { test } from 'node:test';

import app from '../src/index.ts';
import { isEmailRecipientAllowed } from '@djaveb/auth';

test('API exposes only the approved auth, tenant workspace, and synthetic-order boundaries', async () => {
  const response = await app.request('https://example.test/');

  assert.equal(response.status, 404);
});

test('cookie-auth mutation rejects missing and foreign origins before invoking auth or D1', async () => {
  const env = { DB: {}, APP_ORIGIN: 'https://dashboard.example.test', BETTER_AUTH_SECRET: 'x'.repeat(32) };
  for (const origin of [undefined, 'https://attacker.example']) {
    const headers = { 'content-type': 'application/json' };
    if (origin) headers.origin = origin;
    const response = await app.request('https://dashboard.example.test/api/auth/email-otp/send-verification-otp', {
      method: 'POST', headers, body: JSON.stringify({ email: 'merchant@example.test', type: 'sign-in' }),
    }, env);
    assert.equal(response.status, 403);
    assert.equal((await response.json()).error.code, 'ORIGIN_NOT_ALLOWED');
  }
});

test('same-origin email sign-in fails closed when the approved email service binding is absent', async () => {
  const env = { DB: {}, APP_ORIGIN: 'https://dashboard.example.test', BETTER_AUTH_SECRET: 'x'.repeat(32) };
  const response = await app.request('https://dashboard.example.test/api/auth/email-otp/send-verification-otp', {
    method: 'POST',
    headers: { origin: env.APP_ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'merchant@example.test', type: 'sign-in' }),
  }, env);
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, 'EMAIL_DELIVERY_UNAVAILABLE');
});

test('Task 2 allow-all OTP policy permits any recipient and rejects malformed wildcard mixtures', () => {
  assert.equal(isEmailRecipientAllowed('*', 'customer@example.com'), true);
  assert.equal(isEmailRecipientAllowed('*', 'founder@example.com'), true);
  assert.equal(isEmailRecipientAllowed('founder@example.com', 'customer@example.com'), false);
  assert.equal(isEmailRecipientAllowed('*,founder@example.com', 'customer@example.com'), false);
  assert.equal(isEmailRecipientAllowed('', 'customer@example.com'), false);
});

test('tenant mutation rejects an untrusted origin before membership or storage access', async () => {
  const env = { DB: {}, APP_ORIGIN: 'https://dashboard.example.test', BETTER_AUTH_SECRET: 'x'.repeat(32) };
  const response = await app.request('https://dashboard.example.test/api/v1/orders', {
    method: 'POST',
    headers: { origin: 'https://attacker.example', 'content-type': 'application/json' },
    body: JSON.stringify({ reference: 'SYN-1', productName: 'test', quantity: 1, totalMinor: 0 }),
  }, env);
  assert.equal(response.status, 403);
  assert.equal((await response.json()).error.code, 'ORIGIN_NOT_ALLOWED');
});
