import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { invalidStagingInputs, missingStagingInputs } from '../scripts/verify-staging-inputs.mjs';

const scriptPath = fileURLToPath(new URL('../scripts/verify-staging-inputs.mjs', import.meta.url));

const populated = () => ({ ...Object.fromEntries([
  'CLOUDFLARE_ACCOUNT_ID',
  'STAGING_HOSTNAME',
  'TURNSTILE_SITE_KEY',
  'CLOUDFLARE_API_TOKEN',
  'BETTER_AUTH_SECRET',
  'TURNSTILE_SECRET_KEY',
  'DEMO_SMS_GATEWAY_ORGANIZATION_ID',
  'DEMO_SMS_GATEWAY_DEVICE_ID',
  'DEMO_SMS_ENCRYPTION_KEY',
].map((name) => [name, `test-${name}`])), DEMO_SMS_ENCRYPTION_KEY: 'e'.repeat(32) });

test('protected staging input check accepts all required nonempty names', () => {
  assert.deepEqual(missingStagingInputs(populated()), []);
  assert.deepEqual(invalidStagingInputs(populated()), []);
});

test('protected staging input check reports only missing and blank names', () => {
  const env = populated();
  delete env.CLOUDFLARE_API_TOKEN;
  env.TURNSTILE_SECRET_KEY = '   ';
  assert.deepEqual(missingStagingInputs(env), ['CLOUDFLARE_API_TOKEN', 'TURNSTILE_SECRET_KEY']);
  assert.deepEqual(invalidStagingInputs(env), []);
});

test('protected staging inputs require both gateway selectors and reject half-configured or invalid pairs', () => {
  const env = populated();
  delete env.DEMO_SMS_GATEWAY_ORGANIZATION_ID;
  delete env.DEMO_SMS_GATEWAY_DEVICE_ID;
  assert.deepEqual(missingStagingInputs(env), ['DEMO_SMS_GATEWAY_ORGANIZATION_ID', 'DEMO_SMS_GATEWAY_DEVICE_ID']);
  assert.deepEqual(invalidStagingInputs(env), []);
  env.DEMO_SMS_GATEWAY_ORGANIZATION_ID = 'org';
  assert.deepEqual(invalidStagingInputs(env), ['DEMO_SMS_GATEWAY_ORGANIZATION_ID and DEMO_SMS_GATEWAY_DEVICE_ID must be configured together']);
  env.DEMO_SMS_GATEWAY_DEVICE_ID = 'device';
  env.DEMO_SMS_GATEWAY_ORGANIZATION_ID = 'bad/id';
  assert.deepEqual(invalidStagingInputs(env), ['DEMO_SMS_GATEWAY_ORGANIZATION_ID']);
});

test('protected staging input CLI never prints provided values', () => {
  const env = populated();
  delete env.CLOUDFLARE_API_TOKEN;
  const result = spawnSync(process.execPath, [scriptPath], { env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(`${result.stdout}\n${result.stderr}`, /test-(?:CLOUDFLARE_API_TOKEN|BETTER_AUTH_SECRET)/);
});
