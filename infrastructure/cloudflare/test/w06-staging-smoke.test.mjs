import assert from 'node:assert/strict';
import { test } from 'node:test';

import { smokeW06Staging } from '../scripts/smoke-w06-staging.mjs';

const catalog = () => ({
  templates: [
    { availability: { status: 'unavailable', missingRequirements: ['outboundRoute', 'workflowExecutors'] } },
    { availability: { status: 'unavailable', missingRequirements: ['outboundRoute', 'workflowExecutors'] } },
    { availability: { status: 'unavailable', missingRequirements: ['outboundRoute', 'workflowExecutors'] } },
    { availability: { status: 'unavailable', missingRequirements: ['outboundRoute', 'workflowExecutors'] } },
  ],
  trialAllowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
});

const response = (status, body, headers = {}) => new Response(body, { status, headers });
const environment = () => ({
  phase: 'postdeploy',
  origin: 'https://staging.example.test',
  clientId: 'access-id',
  clientSecret: 'access-secret',
  baselineRequests: 2,
});

const fetchForCompleteFlow = (seen = []) => async (url, options) => {
  const path = new URL(url).pathname;
  const hasToken = Boolean(options.headers);
  seen.push({ path, options });
  if (path === '/api/v1/workflow-templates' && hasToken) {
    return response(200, JSON.stringify(catalog()), { 'content-type': 'application/json; charset=utf-8' });
  }
  if (path === '/' && hasToken) return response(307, null, { location: '/login' });
  if (path === '/api/health' && hasToken) return response(200);
  if (path === '/api/v1/session' && hasToken) return response(401);
  if (path === '/api/v1/workflow-templates') return response(403);
  if (path === '/api/v1/session') return response(401);
  return response(404);
};

test('W06 baseline and postdeploy smokes fit exactly within the eight-request per-attempt cap', async () => {
  const baselineRequests = [];
  const baseline = await smokeW06Staging({
    ...environment(),
    phase: 'baseline',
    baselineRequests: 0,
    fetchImpl: async (url, options) => {
      baselineRequests.push({ path: new URL(url).pathname, options });
      if (options.headers) return response(200);
      return response(403);
    },
  });
  assert.equal(baseline.requestCount, 2);
  assert.equal(baseline.totalRequestCount, 2);

  const postdeployRequests = [];
  const postdeploy = await smokeW06Staging({
    ...environment(),
    fetchImpl: fetchForCompleteFlow(postdeployRequests),
  });
  assert.equal(postdeploy.requestCount, 6);
  assert.equal(postdeploy.totalRequestCount, 8);
  assert.equal(baselineRequests.length + postdeployRequests.length, 8);
  assert.deepEqual(postdeployRequests.map(({ path }) => path), [
    '/api/v1/workflow-templates', '/api/v1/session', '/', '/api/health', '/api/v1/session', '/api/v1/workflow-templates',
  ]);
  assert.ok([...baselineRequests, ...postdeployRequests].every(({ options }) => options.redirect === 'manual'));
  assert.ok(baselineRequests.slice(0, 1).every(({ options }) => options.headers === undefined));
  assert.ok(postdeployRequests.slice(0, 2).every(({ options }) => options.headers === undefined));
  assert.ok(postdeployRequests.slice(2).every(({ options }) => options.headers['CF-Access-Client-Secret'] === 'access-secret'));
});

test('W06 smoke fails before making requests when the per-attempt budget would be exceeded or baseline is absent', async () => {
  let requests = 0;
  const fetchImpl = async () => {
    requests += 1;
    return response(200);
  };
  await assert.rejects(smokeW06Staging({
    ...environment(), baselineRequests: 3, fetchImpl,
  }), /does not match the completed pre-deployment smoke/);
  await assert.rejects(smokeW06Staging({
    ...environment(), baselineRequests: 0, fetchImpl,
  }), /does not match the completed pre-deployment smoke/);
  assert.equal(requests, 0);
});

test('W06 smoke rejects missing Access, API health, session, or catalog availability invariants', async () => {
  await assert.rejects(smokeW06Staging({
    ...environment(),
    fetchImpl: async (url, options) => {
      const path = new URL(url).pathname;
      if (!options.headers && path === '/api/v1/workflow-templates') return response(200);
      return fetchForCompleteFlow()(url, options);
    },
  }), /anonymous \/api\/v1\/workflow-templates returned 200/);

  await assert.rejects(smokeW06Staging({
    ...environment(),
    fetchImpl: async (url, options) => {
      const path = new URL(url).pathname;
      if (options.headers && path === '/api/v1/workflow-templates') {
        const availableCatalog = catalog();
        availableCatalog.templates[0].availability = { status: 'available', missingRequirements: [] };
        return response(200, JSON.stringify(availableCatalog), { 'content-type': 'application/json' });
      }
      return fetchForCompleteFlow()(url, options);
    },
  }), /did not report all templates and quota unavailable/);
});

test('W06 smoke rejects unsafe origin and absent Access credentials', async () => {
  await assert.rejects(smokeW06Staging({
    ...environment(), origin: 'http://staging.example.test', fetchImpl: fetchForCompleteFlow(),
  }), /canonical HTTPS origin/);
  await assert.rejects(smokeW06Staging({
    ...environment(), clientSecret: '', fetchImpl: fetchForCompleteFlow(),
  }), /Access smoke credentials are required/);
});
