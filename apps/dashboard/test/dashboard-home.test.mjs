import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { DashboardHome } from '../src/dashboard-home.mjs';

test('dashboard renders an honest session-loading state without inventing tenant data', async () => {
  const html = renderToString(createElement(DashboardHome));
  assert.match(html, /<h1>Djaveb<\/h1>/);
  assert.match(html, /Checking your session/);
  assert.doesNotMatch(html, /confirmed|online|connected device/i);
});

test('dashboard calls only same-origin auth and tenant API paths and labels orders synthetic', async () => {
  const source = await readFile(new URL('../src/dashboard-home.mjs', import.meta.url), 'utf8');
  assert.match(source, /credentials: 'same-origin'/);
  for (const path of ['/api/auth/email-otp/send-verification-otp', '/api/auth/sign-in/email-otp', '/api/auth/organization/create', '/api/v1/orders', '/api/v1/devices', '/api/v1/outcomes', '/api/v1/reviews']) {
    assert.ok(source.includes(path), `missing dashboard integration: ${path}`);
  }
  assert.match(source, /fabricated test data/);
  assert.match(source, /No device is enrolled/);
  assert.match(source, /No calls or outcomes have been recorded/);
});
