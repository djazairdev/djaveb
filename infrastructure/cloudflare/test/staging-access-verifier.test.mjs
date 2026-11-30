import assert from 'node:assert/strict';
import { test } from 'node:test';
import { verifyStagingAccess } from '../scripts/verify-staging-access.mjs';

const fixture = () => ({
  accountId: 'a'.repeat(32),
  apiToken: 'cloudflare-read-token',
  applicationId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  hostname: 'staging.ksarjs.com',
  allowedEmail: 'founder@example.test',
  serviceTokenId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  app: {
    id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    type: 'self_hosted',
    domain: 'staging.ksarjs.com',
    self_hosted_domains: ['staging.ksarjs.com'],
    enabled: true,
    allowed_idps: ['cccccccc-cccc-4ccc-8ccc-cccccccccccc'],
  },
  identityProviders: [{ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', type: 'onetimepin' }],
  policies: [
    {
      id: 'founder-policy',
      decision: 'allow',
      include: [{ email: { email: 'founder@example.test' } }],
      require: [{ login_method: { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' } }],
    },
    {
      id: 'smoke-policy',
      decision: 'non_identity',
      include: [{ service_token: { token_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' } }],
    },
  ],
});

function cloudflareResponse(result, { totalPages } = {}) {
  return new Response(JSON.stringify({ success: true, result, ...(totalPages ? { result_info: { total_pages: totalPages } } : {}) }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

function fetchFixture(data, seen = []) {
  return async (url, options) => {
    const parsed = new URL(url);
    seen.push({ url: parsed, options });
    assert.equal(options.method, 'GET');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Accept, 'application/json');
    assert.equal(options.headers.Authorization, `Bearer ${data.apiToken}`);
    const path = parsed.pathname;
    if (path.endsWith(`/apps/${data.applicationId}`)) return cloudflareResponse(data.app);
    if (path.endsWith('/identity_providers')) return cloudflareResponse(data.identityProviders);
    if (path.endsWith(`/apps/${data.applicationId}/policies`)) {
      const page = Number(parsed.searchParams.get('page') ?? '1');
      if (data.policyPages) return cloudflareResponse(data.policyPages[page - 1] ?? [], { totalPages: data.policyPages.length });
      return cloudflareResponse(data.policies);
    }
    assert.fail(`Unexpected Cloudflare API URL: ${parsed.pathname}`);
  };
}

test('Access verifier checks exact host, sole One-time PIN IdP, founder allow, and token-specific Service Auth', async () => {
  const data = fixture();
  const seen = [];
  const result = await verifyStagingAccess({ ...data, fetchImpl: fetchFixture(data, seen) });

  assert.deepEqual(result, { verified: true });
  assert.equal(seen.length, 3);
  assert.ok(seen.every(({ url }) => url.hostname === 'api.cloudflare.com'));
});

test('Access verifier accepts Cloudflare application responses that omit enabled', async () => {
  const data = fixture();
  delete data.app.enabled;
  await verifyStagingAccess({ ...data, fetchImpl: fetchFixture(data) });
});

test('Access verifier paginates app-specific policies before accepting the complete policy set', async () => {
  const data = fixture();
  data.policyPages = [[data.policies[0]], [data.policies[1]]];
  const seen = [];
  await verifyStagingAccess({ ...data, fetchImpl: fetchFixture(data, seen) });
  assert.deepEqual(seen.filter(({ url }) => url.pathname.endsWith('/policies')).map(({ url }) => url.searchParams.get('page')), ['1', '2']);
});

const rejectedConfigurations = [
  ['non-self-hosted application', (data) => { data.app.type = 'browser'; }],
  ['explicitly disabled application', (data) => { data.app.enabled = false; }],
  ['wrong Access hostname', (data) => { data.app.domain = 'other.example.test'; }],
  ['multiple identity providers', (data) => { data.app.allowed_idps.push('google-id'); }],
  ['non-OTP identity provider', (data) => { data.identityProviders[0].type = 'google'; }],
  ['Everyone policy selector', (data) => { data.policies.push({ decision: 'allow', include: [{ everyone: {} }] }); }],
  ['extra broad allow policy', (data) => { data.policies.push({ decision: 'allow', include: [{ email_domain: { domain: 'example.test' } }] }); }],
  ['wrong founder email', (data) => { data.policies[0].include[0].email.email = 'someone@example.test'; }],
  ['bypass policy', (data) => { data.policies.push({ decision: 'bypass', include: [{ everyone: {} }] }); }],
  ['wrong service token', (data) => { data.policies[1].include[0].service_token.token_id = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'; }],
  ['any-valid-service-token selector', (data) => { data.policies[1].include = [{ any_valid_service_token: {} }]; }],
];

for (const [label, mutate] of rejectedConfigurations) {
  test(`Access verifier rejects ${label}`, async () => {
    const data = fixture();
    mutate(data);
    await assert.rejects(verifyStagingAccess({ ...data, fetchImpl: fetchFixture(data) }), /Cloudflare Access preflight failed/);
  });
}

test('Access verifier fails closed when founder email is absent and does not echo the identity', async () => {
  const data = fixture();
  const email = data.allowedEmail;
  data.allowedEmail = '';
  await assert.rejects(
    verifyStagingAccess({ ...data, fetchImpl: fetchFixture(data) }),
    (error) => error.message.includes('missing or invalid') && !error.message.includes(email),
  );
});

test('Access verifier fails closed when Cloudflare denies the read-only token without exposing response details', async () => {
  const data = fixture();
  const fetchImpl = async () => new Response(JSON.stringify({ success: false, errors: [{ message: data.allowedEmail }] }), { status: 403 });
  await assert.rejects(verifyStagingAccess({ ...data, fetchImpl }), (error) => error.message.includes('HTTP 403') && !error.message.includes(data.allowedEmail));
});
