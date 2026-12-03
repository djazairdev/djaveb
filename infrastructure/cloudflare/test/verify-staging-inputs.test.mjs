import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { missingStagingInputs } from '../scripts/verify-staging-inputs.mjs';

const scriptPath = fileURLToPath(new URL('../scripts/verify-staging-inputs.mjs', import.meta.url));

const populated = () => Object.fromEntries([
  'CLOUDFLARE_ACCOUNT_ID',
  'STAGING_HOSTNAME',
  'STAGING_ACCESS_SERVICE_TOKEN_ID',
  'TURNSTILE_SITE_KEY',
  'CLOUDFLARE_API_TOKEN',
  'BETTER_AUTH_SECRET',
  'TURNSTILE_SECRET_KEY',
  'STAGING_ACCESS_ALLOWED_EMAIL',
  'STAGING_ACCESS_CLIENT_ID',
  'STAGING_ACCESS_CLIENT_SECRET',
  'DEMO_SMS_GATEWAY_ORGANIZATION_ID',
  'DEMO_SMS_GATEWAY_DEVICE_ID',
  'DEMO_SMS_ENCRYPTION_KEY',
].map((name) => [name, `test-${name}`]));

test('protected staging input check accepts all required nonempty names', () => {
  assert.deepEqual(missingStagingInputs(populated()), []);
});

test('protected staging input check reports only missing and blank names', () => {
  const env = populated();
  delete env.CLOUDFLARE_API_TOKEN;
  env.STAGING_ACCESS_CLIENT_SECRET = '   ';
  assert.deepEqual(missingStagingInputs(env), ['CLOUDFLARE_API_TOKEN', 'STAGING_ACCESS_CLIENT_SECRET']);
});

test('protected staging input CLI never prints provided values', () => {
  const env = populated();
  delete env.CLOUDFLARE_API_TOKEN;
  const result = spawnSync(process.execPath, [scriptPath], { env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /test-(?:CLOUDFLARE_API_TOKEN|BETTER_AUTH_SECRET)/);
});
