import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { buildStagingConfigs } from '../scripts/render-staging-config.mjs';
import { smokeStaging } from '../scripts/smoke-staging.mjs';

const baseManifest = JSON.parse(readFileSync(new URL('../staging/manifest.json', import.meta.url), 'utf8'));
const manifestForTest = () => {
  const manifest = structuredClone(baseManifest);
  Object.assign(manifest.task2Staging, {
    hostname: 'staging.example.test', zoneId: 'c'.repeat(32), d1DatabaseId: 'b'.repeat(32),
    emailSender: 'staging@example.test', maxEmailMessagesPerDay: 3,
  });
  Object.assign(manifest.deployment, {
    enabled: true, routes: [
      'staging.example.test', 'staging.example.test/api/*', 'djaveb.ksarjs.com',
      'djaveb.ksarjs.com/api/v1/demo-verification-config*', 'djaveb.ksarjs.com/api/v1/demo-verifications*',
    ],
  });
  manifest.workers[0].route = 'staging.example.test';
  manifest.workers[0].status = 'ready';
  manifest.workers[1].route = 'staging.example.test/api/*';
  manifest.workers[1].status = 'ready';
  const db = manifest.resources.find(({ binding }) => binding === 'DB');
  Object.assign(db, { status: 'enabled', resourceId: 'b'.repeat(32) });
  return manifest;
};
const envForTest = () => ({
  CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
  BETTER_AUTH_SECRET: 's'.repeat(40),
  DEMO_SMS_ENCRYPTION_KEY: 'e'.repeat(40),
  DEMO_SMS_GATEWAY_ORGANIZATION_ID: 'gateway-org-test',
  DEMO_SMS_GATEWAY_DEVICE_ID: 'gateway-device-test',
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  TURNSTILE_SECRET_KEY: 'turnstile-secret-test-only',
});

test('generated configs bind the protected staging stack and path-limited public OTP ingress', () => {
  const configs = buildStagingConfigs(manifestForTest(), envForTest());
  assert.deepEqual(configs.api.routes, [
    { pattern: 'staging.example.test/api/*', zone_id: 'c'.repeat(32) },
    { pattern: 'djaveb.ksarjs.com/api/v1/demo-verification-config*', zone_id: 'c'.repeat(32) },
    { pattern: 'djaveb.ksarjs.com/api/v1/demo-verifications*', zone_id: 'c'.repeat(32) },
  ]);
  assert.equal('routes' in configs.apiBootstrap, false);
  assert.deepEqual(configs.api.d1_databases, [{ binding: 'DB', database_name: 'djaveb-staging', database_id: 'b'.repeat(32), migrations_dir: 'migrations' }]);
  assert.deepEqual(configs.api.send_email, [{ name: 'EMAIL', allowed_sender_addresses: ['staging@example.test'] }]);
  assert.equal(configs.api.vars.APP_ORIGIN, 'https://staging.example.test');
  assert.equal(configs.api.vars.DEMO_VERIFICATION_ORIGIN, 'https://djaveb.ksarjs.com');
  assert.equal(configs.api.vars.DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS, 2_592_000);
  assert.equal(configs.apiBootstrap.vars.DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS, 2_592_000);
  assert.equal(configs.api.vars.STAGING_CUSTOM_PAIRING_CODE_ENABLED, true);
  assert.equal(configs.apiBootstrap.vars.STAGING_CUSTOM_PAIRING_CODE_ENABLED, true);
  assert.equal('DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS' in configs.dashboard.vars, false);
  assert.equal('DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS' in configs.public.vars, false);
  assert.equal('STAGING_CUSTOM_PAIRING_CODE_ENABLED' in configs.dashboard.vars, false);
  assert.equal('STAGING_CUSTOM_PAIRING_CODE_ENABLED' in configs.public.vars, false);
  assert.deepEqual(configs.api.queues.producers, [{ binding: 'DEMO_SMS_QUEUE', queue: 'djaveb-demo-sms-staging' }]);
  assert.deepEqual(configs.api.durable_objects.bindings, [{ name: 'DEVICE_COORDINATOR', class_name: 'DeviceCoordinator' }]);
  assert.equal(configs.api.vars.DEMO_SMS_GATEWAY_DEVICE_ID, 'gateway-device-test');
  assert.equal(configs.api.queues.producers.some((binding) => binding.binding === 'CALL_JOBS'), false);
  assert.equal(configs.api.vars.AUTH_EMAIL_ALLOWED_RECIPIENTS, '*');
  assert.equal(configs.api.vars.AUTH_EMAIL_DAILY_LIMIT, '3');
  assert.deepEqual(configs.dashboard.services, [{ binding: 'API', service: 'djaveb-api-staging' }]);
  assert.deepEqual(configs.api.secrets, { required: ['BETTER_AUTH_SECRET', 'TURNSTILE_SECRET_KEY', 'DEMO_SMS_ENCRYPTION_KEY'] });
  assert.deepEqual(configs.api.triggers, { crons: ['* * * * *'] });
  assert.equal(configs.api.vars.TURNSTILE_SITE_KEY, envForTest().TURNSTILE_SITE_KEY);
  assert.equal(JSON.stringify(configs.api).includes(envForTest().TURNSTILE_SECRET_KEY), false);
  assert.deepEqual(configs.dashboard.secrets, { required: [] });
  assert.deepEqual(configs.dashboard.routes, [{ pattern: 'staging.example.test', custom_domain: true }]);
  assert.deepEqual(configs.public.routes, [{ pattern: 'djaveb.ksarjs.com', custom_domain: true }]);
});

test('staging config generation fails closed without Turnstile site and secret keys', () => {
  const missingSiteKey = envForTest();
  delete missingSiteKey.TURNSTILE_SITE_KEY;
  assert.throws(() => buildStagingConfigs(manifestForTest(), missingSiteKey), /Turnstile site key is required/);
  const missingSecretKey = envForTest();
  delete missingSecretKey.TURNSTILE_SECRET_KEY;
  assert.throws(() => buildStagingConfigs(manifestForTest(), missingSecretKey), /Turnstile secret key is required/);
});

test('staging runtime config requires both gateway selectors and the SMS encryption secret', () => {
  const env = envForTest();
  delete env.DEMO_SMS_GATEWAY_DEVICE_ID;
  assert.throws(() => buildStagingConfigs(manifestForTest(), env), /must be configured together/);
  const gatewayless = envForTest();
  delete gatewayless.DEMO_SMS_GATEWAY_ORGANIZATION_ID;
  delete gatewayless.DEMO_SMS_GATEWAY_DEVICE_ID;
  assert.throws(() => buildStagingConfigs(manifestForTest(), gatewayless), /are required to render an OTP-capable deployment/);
  const secretless = envForTest();
  delete secretless.DEMO_SMS_ENCRYPTION_KEY;
  assert.throws(() => buildStagingConfigs(manifestForTest(), secretless), /demo SMS encryption secret/);
});

test('renderer accepts Task 2 authorization while D-03 remains pending and rejects conflicting resource IDs', () => {
  const manifest = manifestForTest();
  manifest.authorization.status = 'pending';
  assert.doesNotThrow(() => buildStagingConfigs(manifest, envForTest()));
  const badEnv = envForTest();
  badEnv.STAGING_D1_DATABASE_ID = 'd'.repeat(32);
  assert.throws(() => buildStagingConfigs(manifestForTest(), badEnv), /conflicts with the Task 2 decision/);
});

test('staging renderer rejects an out-of-range pairing-token lifetime', () => {
  const manifest = manifestForTest();
  manifest.task2Staging.devicePairingTokenLifetimeSeconds = 2_592_001;
  assert.throws(() => buildStagingConfigs(manifest, envForTest()), /pairing token lifetime between 600 and 2592000 seconds/);
});

test('post-deploy smoke checks public UI ingress and preserves application session authorization', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url: new URL(url).pathname, options });
    const path = new URL(url).pathname;
    if (path === '/') return new Response(null, { status: 307, headers: { location: '/login' } });
    if (path === '/api/v1/session') return new Response(null, { status: 401 });
    return new Response(null, { status: 200 });
  };
  const result = await smokeStaging({ origin: 'https://staging.ksarjs.com', fetchImpl });
  assert.deepEqual(result.map(({ status }) => status), [307, 200, 200, 401]);
  assert.ok(seen.every(({ options }) => options.redirect === 'manual'));
  assert.ok(seen.every(({ options }) => options.headers === undefined));
});

test('public dashboard, login, and health requests must be reachable without Access challenges', async () => {
  await assert.rejects(smokeStaging({
    origin: 'https://staging.ksarjs.com',
    fetchImpl: async () => new Response(null, { status: 200 }),
  }), /public-ingress smoke failed/);
  await assert.rejects(smokeStaging({
    origin: 'https://staging.ksarjs.com',
    fetchImpl: async (url) => new Response(null, {
      status: 302,
      headers: { location: new URL('/cdn-cgi/access/login/staging', url).toString() },
    }),
  }), /public-ingress smoke failed/);
});

test('smoke checks reject unsafe origins and missing app authorization', async () => {
  await assert.rejects(smokeStaging({ origin: 'http://staging.ksarjs.com' }), /canonical HTTPS staging origin/);
  await assert.rejects(smokeStaging({ origin: 'https://staging.ksarjs.com', fetchImpl: async () => new Response(null, { status: 200 }) }), /public-ingress smoke failed/);
});
