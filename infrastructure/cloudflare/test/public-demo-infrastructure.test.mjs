import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { ensureStagingDemoSmsQueues } from '../scripts/ensure-staging-demo-sms-queues.mjs';
import { smokePublicDemo } from '../scripts/smoke-public-demo.mjs';

const manifest = JSON.parse(readFileSync(new URL('../staging/manifest.json', import.meta.url), 'utf8'));

test('idempotent Queue provisioning creates only approved demo SMS queues and never deletes', async () => {
  const requests = [];
  const names = new Set(['djaveb-demo-sms-staging']);
  const fetchImpl = async (url, init = {}) => {
    requests.push({ url: new URL(url), init });
    if (!init.method) return Response.json({ success: true, result: [...names].map((queue_name) => ({ queue_name })) });
    const { queue_name: queueName } = JSON.parse(init.body);
    names.add(queueName);
    return Response.json({ success: true, result: { queue_name: queueName } }, { status: 200 });
  };
  const result = await ensureStagingDemoSmsQueues({
    manifest,
    env: { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'secret-test-token' },
    fetchImpl,
  });
  assert.deepEqual(result.sort(), ['djaveb-demo-sms-staging', 'djaveb-demo-sms-staging-dlq']);
  assert.equal(requests.filter(({ init }) => init.method === 'POST').length, 1);
  assert.equal(requests.some(({ init }) => init.method === 'DELETE'), false);
  assert.ok(requests.every(({ url }) => url.pathname.endsWith('/accounts/' + 'a'.repeat(32) + '/queues')));
  assert.ok(requests.every(({ init }) => init.headers.authorization === 'Bearer secret-test-token'));
});

test('Queue provisioning fails closed if the manifest attempts to enable call-job Queue resources', async () => {
  const altered = structuredClone(manifest);
  altered.resources.find((resource) => resource.binding === 'CALL_JOBS').status = 'enabled';
  await assert.rejects(ensureStagingDemoSmsQueues({
    manifest: altered,
    env: { CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32), CLOUDFLARE_API_TOKEN: 'secret-test-token' },
    fetchImpl: async () => { throw new Error('must not call Cloudflare'); },
  }), /Call-job Queue resources must remain planned/);
});

test('public demo smoke accepts the exact OTP configuration and requires internal paths to return 404', async () => {
  const seen = [];
  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname;
    seen.push(pathname);
    if (pathname === '/') return new Response('landing', { status: 200 });
    if (pathname === '/api/v1/demo-verification-config') {
      return Response.json({ siteKey: 'site-key', action: 'demo_phone_verification' });
    }
    return new Response(null, { status: 404 });
  };
  const result = await smokePublicDemo({ origin: 'https://djaveb.ksarjs.com', fetchImpl });
  assert.deepEqual(result, { landingStatus: 200, configStatus: 200, internalPaths: 3 });
  assert.deepEqual(seen, [
    '/', '/api/v1/demo-verification-config', '/api/v1/devices/control', '/api/v1/trial/sms', '/api/v1/workflow-runs',
  ]);
});

test('public demo smoke rejects a public internal API response', async () => {
  await assert.rejects(smokePublicDemo({
    origin: 'https://djaveb.ksarjs.com',
    fetchImpl: async (url) => new URL(url).pathname === '/api/v1/demo-verification-config'
      ? Response.json({ siteKey: 'site-key', action: 'demo_phone_verification' })
      : new Response(null, { status: 200 }),
  }), /exposed internal path/);
});
