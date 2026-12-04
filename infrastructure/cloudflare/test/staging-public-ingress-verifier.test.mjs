import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyStagingPublicIngress } from '../scripts/verify-staging-public-ingress.mjs';

const fixture = () => ({
  accountId: 'a'.repeat(32),
  apiToken: 'cloudflare-read-token',
  hostname: 'staging.ksarjs.com',
  workerNames: ['djaveb-dashboard-staging', 'djaveb-api-staging'],
  applications: [
    { id: 'public-app', type: 'self_hosted', domain: 'djaveb.ksarjs.com' },
    { id: 'other-app', type: 'self_hosted', domain: 'admin.example.test' },
  ],
});

const response = (result, { totalPages } = {}) => new Response(JSON.stringify({
  success: true,
  result,
  ...(totalPages ? { result_info: { total_pages: totalPages } } : {}),
}), { status: 200, headers: { 'content-type': 'application/json' } });

const fetchFixture = (data, seen = []) => async (url, options) => {
  const parsed = new URL(url);
  seen.push({ url: parsed, options });
  assert.equal(options.method, 'GET');
  assert.equal(options.redirect, 'error');
  assert.equal(options.headers.Accept, 'application/json');
  assert.equal(options.headers.Authorization, `Bearer ${data.apiToken}`);
  assert.equal(parsed.pathname, `/client/v4/accounts/${data.accountId}/access/apps`);
  const page = Number(parsed.searchParams.get('page') ?? '1');
  if (data.pages) return response(data.pages[page - 1] ?? [], { totalPages: data.pages.length });
  return response(data.applications);
};

test('public ingress verifier allows unrelated Access apps and pagination', async () => {
  const data = fixture();
  data.pages = [[data.applications[0]], [data.applications[1]]];
  const seen = [];
  const result = await verifyStagingPublicIngress({ ...data, fetchImpl: fetchFixture(data, seen) });

  assert.deepEqual(result, { verified: true, applicationCount: 2 });
  assert.deepEqual(seen.map(({ url }) => url.searchParams.get('page')), ['1', '2']);
});

const coveringApplications = [
  ['exact host', { domain: 'staging.ksarjs.com' }],
  ['path overlay', { destinations: [{ type: 'public', uri: 'staging.ksarjs.com/api/*' }] }],
  ['subdomain wildcard', { self_hosted_domains: ['*.ksarjs.com'] }],
  ['wildcard path overlay', { destinations: [{ public: { uri: '*.ksarjs.com/api/*' } }] }],
  ['staging Worker destination', { destinations: [{ type: 'worker', worker_id: 'djaveb-api-staging' }] }],
  ['all Workers destination', { destinations: [{ type: 'all_workers' }] }],
];

for (const [label, fields] of coveringApplications) {
  test(`public ingress verifier rejects an Access application with ${label}`, async () => {
    const data = fixture();
    data.applications.push({ id: label, type: 'self_hosted', ...fields });
    await assert.rejects(
      verifyStagingPublicIngress({ ...data, fetchImpl: fetchFixture(data) }),
      /one or more Access applications cover the staging hostname/,
    );
  });
}

test('public ingress verifier fails closed on missing inputs and Access API errors', async () => {
  const data = fixture();
  await assert.rejects(verifyStagingPublicIngress({ ...data, hostname: 'djaveb.ksarjs.com', fetchImpl: fetchFixture(data) }), /does not match the approved hostname/);
  await assert.rejects(verifyStagingPublicIngress({ ...data, apiToken: '', fetchImpl: fetchFixture(data) }), /read token is missing/);
  await assert.rejects(verifyStagingPublicIngress({ ...data, fetchImpl: async () => new Response('{}', { status: 403 }) }), /HTTP 403/);
});
