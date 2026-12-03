import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createApiClient } from '@djaveb/api-client';
import {
  buildVerificationSubmission,
  demoVerificationServiceStatus,
  initialTurnstileStatus,
  reduceTurnstileStatus,
  toNationalDisplay,
} from '../src/features/public/api.ts';

const draft = {
  callType: 'order-confirmation',
  callLanguage: 'darija',
  phone: '0550123456',
  consent: true,
};

test('valid draft with a challenge token builds a normalized ready submission', () => {
  const submission = buildVerificationSubmission(draft, 'turnstile-token-value');
  assert.equal(submission.status, 'ready');
  assert.equal(submission.request.phone, '+213550123456');
  assert.equal(submission.request.callType, 'order-confirmation');
  assert.equal(submission.request.callLanguage, 'darija');
  assert.equal(submission.request.consent, true);
  assert.equal(submission.turnstileToken, 'turnstile-token-value');
});

test('phone variants normalize through the shared contract', () => {
  const variants = [
    ['0550123456', '+213550123456'],
    ['+213 550 12 34 56', '+213550123456'],
    ['00213650123456', '+213650123456'],
    ['213770123456', '+213770123456'],
    ['٠٦٥٠١٢٣٤٥٦', '+213650123456'],
  ];
  for (const [phone, expected] of variants) {
    const submission = buildVerificationSubmission({ ...draft, phone }, 'token');
    assert.equal(submission.status, 'ready');
    assert.equal(submission.request.phone, expected);
  }
});

test('invalid destination blocks with a phone issue and no normalized number', () => {
  for (const phone of ['0412345678', '055012345', '+33612345678', '', 'call me']) {
    const submission = buildVerificationSubmission({ ...draft, phone }, 'token');
    assert.equal(submission.status, 'blocked');
    assert.equal(submission.phoneIssue, true);
    assert.equal(submission.consentIssue, false);
    assert.equal(submission.normalizedPhone, null);
  }
});

test('missing consent blocks while still reporting the normalized number', () => {
  const submission = buildVerificationSubmission({ ...draft, consent: false }, 'token');
  assert.equal(submission.status, 'blocked');
  assert.equal(submission.phoneIssue, false);
  assert.equal(submission.consentIssue, true);
  assert.equal(submission.turnstileIssue, false);
  assert.equal(submission.normalizedPhone, '+213550123456');
});

test('missing or malformed challenge token blocks with a turnstile issue', () => {
  for (const token of ['', '   ', 'x'.repeat(2049)]) {
    const submission = buildVerificationSubmission(draft, token);
    assert.equal(submission.status, 'blocked');
    assert.equal(submission.phoneIssue, false);
    assert.equal(submission.consentIssue, false);
    assert.equal(submission.turnstileIssue, true);
  }
});

test('combined failures report every blocking requirement', () => {
  const submission = buildVerificationSubmission({ ...draft, phone: '0412345678', consent: false }, '');
  assert.equal(submission.status, 'blocked');
  assert.equal(submission.phoneIssue, true);
  assert.equal(submission.consentIssue, true);
  assert.equal(submission.turnstileIssue, true);
  assert.equal(submission.normalizedPhone, null);
});

test('national display strips the Algerian prefix beside the +213 addon', () => {
  const prefixed = [
    ['+213550123456', '550123456'],
    ['+213 550 12 34 56', '550123456'],
    ['+2130550123456', '550123456'],
    ['00213650123456', '650123456'],
    ['213770123456', '770123456'],
  ];
  for (const [phone, expected] of prefixed) {
    assert.equal(toNationalDisplay(phone), expected);
  }
  assert.equal(`+213${toNationalDisplay('+213550123456')}`, '+213550123456');
});

test('national display leaves unprefixed and invalid input untouched for editing', () => {
  for (const phone of ['0550123456', '550123456', '٠٦٥٠١٢٣٤٥٦', '0412345678', '+33612345678', '', 'call me']) {
    assert.equal(toNationalDisplay(phone), phone);
  }
});

test('turnstile starts unavailable without a site key and loading with one', () => {
  assert.equal(initialTurnstileStatus(null), 'unavailable');
  assert.equal(initialTurnstileStatus(''), 'unavailable');
  assert.equal(initialTurnstileStatus('site-key'), 'loading');
});

test('turnstile machine covers load, verify, expiry, failure, reset, and retry', () => {
  assert.equal(reduceTurnstileStatus('loading', 'loaded'), 'ready');
  assert.equal(reduceTurnstileStatus('loading', 'failed'), 'error');
  assert.equal(reduceTurnstileStatus('ready', 'verified'), 'verified');
  assert.equal(reduceTurnstileStatus('verified', 'expired'), 'expired');
  assert.equal(reduceTurnstileStatus('ready', 'expired'), 'expired');
  assert.equal(reduceTurnstileStatus('verified', 'errored'), 'error');
  assert.equal(reduceTurnstileStatus('loading', 'errored'), 'error');
  assert.equal(reduceTurnstileStatus('verified', 'reset'), 'ready');
  assert.equal(reduceTurnstileStatus('expired', 'retry'), 'loading');
  assert.equal(reduceTurnstileStatus('error', 'retry'), 'loading');
});

test('turnstile machine ignores stale events and never leaves unavailable', () => {
  for (const event of ['start', 'loaded', 'failed', 'verified', 'expired', 'errored', 'reset', 'retry']) {
    assert.equal(reduceTurnstileStatus('unavailable', event), 'unavailable');
  }
  assert.equal(reduceTurnstileStatus('ready', 'loaded'), 'ready');
  assert.equal(reduceTurnstileStatus('error', 'loaded'), 'error');
  assert.equal(reduceTurnstileStatus('loading', 'expired'), 'loading');
  assert.equal(reduceTurnstileStatus('error', 'expired'), 'error');
});

test('typed client exposes only the landed admission methods while submission stays unavailable', () => {
  assert.equal(demoVerificationServiceStatus(), 'unavailable');
  const client = createApiClient({ baseUrl: 'http://localhost' });
  const names = Object.keys(client);
  const landed = [
    'getDemoVerificationTurnstileConfig',
    'createDemoVerification',
    'getDemoVerification',
    'resendDemoVerification',
    'invalidateDemoVerification',
  ];
  for (const name of landed) {
    assert.ok(names.includes(name));
  }
  for (const name of names) {
    if (/demo/i.test(name) || /verification/i.test(name)) {
      assert.ok(landed.includes(name));
    }
  }
});
