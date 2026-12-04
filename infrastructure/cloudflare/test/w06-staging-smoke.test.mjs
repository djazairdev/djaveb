import assert from 'node:assert/strict';
import { test } from 'node:test';

import { smokeW06Staging } from '../scripts/smoke-w06-staging.mjs';

const catalog = () => ({
  templates: Array.from({ length: 4 }, () => ({ availability: { status: 'unavailable', missingRequirements: ['outboundRoute', 'workflowExecutors'] } })),
  trialAllowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
});

const response = (status, body, headers = {}) => new Response(body, { status, headers });
const environment = () => ({ phase: 'postdeploy', origin: 'https://staging.ksarjs.com', baselineRequests: 2 });

const fetchForCompleteFlow = (seen = []) => async (url, options) => {
  const path = new URL(url).pathname;
  seen.push({ path, options });
  if (options.headers !== undefined) assert.fail('public staging smoke must not send Access credentials');
  if (path === '/api/v1/workflow-templates') return response(200, JSON.stringify(catalog()), { 'content-type': 'application/json; charset=utf-8' });
  if (path === '/api/v1/session') return response(401);
  if (path === '/') return response(307, null, { location: '/login' });
  if (path === '/api/health') return response(200);
  if (path === '/login') return response(200);
  if (path === '/api/v1/turnstile-config') return response(200, JSON.stringify({ siteKey: 'site-key' }), { 'content-type': 'application/json' });
  return response(404);
};

test('W06 public ingress baseline and postdeploy smokes stay within eight requests without credentials', async () => {
  const baselineRequests = [];
  const baseline = await smokeW06Staging({
    ...environment(),
    phase: 'baseline',
    baselineRequests: 0,
    fetchImpl: async (url, options) => {
      baselineRequests.push({ path: new URL(url).pathname, options });
      if (options.headers !== undefined) assert.fail('baseline must not send credentials');
      return new URL(url).pathname === '/api/health' ? response(200) : response(401);
    },
  });
  assert.equal(baseline.requestCount, 2);
  assert.equal(baseline.totalRequestCount, 2);
  assert.deepEqual(baselineRequests.map(({ path }) => path), ['/api/health', '/api/v1/session']);

  const postdeployRequests = [];
  const postdeploy = await smokeW06Staging({ ...environment(), fetchImpl: fetchForCompleteFlow(postdeployRequests) });
  assert.equal(postdeploy.requestCount, 6);
  assert.equal(postdeploy.totalRequestCount, 8);
  assert.equal(baselineRequests.length + postdeployRequests.length, 8);
  assert.deepEqual(postdeployRequests.map(({ path }) => path), [
    '/api/v1/workflow-templates', '/api/v1/session', '/', '/api/health', '/login', '/api/v1/turnstile-config',
  ]);
  assert.ok([...baselineRequests, ...postdeployRequests].every(({ options }) => options.redirect === 'manual'));
  assert.ok([...baselineRequests, ...postdeployRequests].every(({ options }) => options.headers === undefined));
});

test('W06 smoke fails before making requests when budget baseline is absent or over its cap', async () => {
  let requests = 0;
  const fetchImpl = async () => { requests += 1; return response(200); };
  await assert.rejects(smokeW06Staging({ ...environment(), baselineRequests: 3, fetchImpl }), /does not match/);
  await assert.rejects(smokeW06Staging({ ...environment(), baselineRequests: 0, fetchImpl }), /does not match/);
  assert.equal(requests, 0);
});

test('W06 smoke rejects unsafe ingress, missing app authorization, and an available workflow catalog', async () => {
  await assert.rejects(smokeW06Staging({
    ...environment(), origin: 'http://staging.ksarjs.com', fetchImpl: fetchForCompleteFlow(),
  }), /canonical HTTPS staging origin/);
  await assert.rejects(smokeW06Staging({
    ...environment(),
    fetchImpl: async (url) => new URL(url).pathname === '/api/v1/session' ? response(200) : fetchForCompleteFlow()(url, {}),
  }), /public-ingress smoke failed.*session returned 200/);
  await assert.rejects(smokeW06Staging({
    ...environment(),
    fetchImpl: async (url, options) => {
      if (new URL(url).pathname === '/api/v1/workflow-templates') {
        const availableCatalog = catalog();
        availableCatalog.templates[0].availability = { status: 'available', missingRequirements: [] };
        return response(200, JSON.stringify(availableCatalog), { 'content-type': 'application/json' });
      }
      return fetchForCompleteFlow()(url, options);
    },
  }), /did not report all templates and quota unavailable/);
});
