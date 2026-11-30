import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ACCOUNT_ID = /^[a-f0-9]{32}$/i;
const UUID = /^(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
const PAGE_SIZE = 1000;
const MAX_PAGES = 100;

function fail(message) {
  throw new Error(`Cloudflare Access preflight failed: ${message}`);
}

async function getJson({ fetchImpl, apiToken, path, label }) {
  let response;
  try {
    response = await fetchImpl(`https://api.cloudflare.com/client/v4${path}`, {
      method: 'GET',
      redirect: 'error',
      headers: { Authorization: `Bearer ${apiToken}`, Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    fail(`${label} could not be read`);
  }

  let body;
  try {
    body = await response.json();
  } catch {
    fail(`${label} returned an invalid response`);
  }
  if (!response.ok || body?.success !== true) fail(`${label} could not be read (HTTP ${response.status})`);
  return body;
}

async function listAll({ fetchImpl, apiToken, basePath, label }) {
  const entries = [];
  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const path = `${basePath}?page=${page}&per_page=${PAGE_SIZE}`;
    const body = await getJson({ fetchImpl, apiToken, path, label });
    if (!Array.isArray(body.result)) fail(`${label} returned an invalid list`);
    entries.push(...body.result);
    const totalPages = body.result_info?.total_pages;
    if (Number.isInteger(totalPages)) {
      if (page >= totalPages) return entries;
    } else if (body.result.length < PAGE_SIZE) {
      return entries;
    }
  }
  fail(`${label} exceeded the pagination safety limit`);
}

function onlyEmptyRules(policy, field) {
  return policy[field] === undefined || (Array.isArray(policy[field]) && policy[field].length === 0);
}

function isFounderAllowPolicy(policy, email, otpProviderId) {
  const includes = policy.include;
  if (!Array.isArray(includes) || includes.length !== 1) return false;
  const include = includes[0];
  if (!include || Object.keys(include).length !== 1 || typeof include.email?.email !== 'string') return false;
  if (include.email.email.trim().toLowerCase() !== email.trim().toLowerCase()) return false;
  if (!onlyEmptyRules(policy, 'exclude')) return false;
  if (!onlyEmptyRules(policy, 'require')) {
    const requirements = policy.require;
    if (requirements.length !== 1 || Object.keys(requirements[0] ?? {}).length !== 1 ||
        requirements[0]?.login_method?.id !== otpProviderId) return false;
  }
  return true;
}

function isExactServiceAuthPolicy(policy, serviceTokenId) {
  if (policy.decision !== 'non_identity' || !onlyEmptyRules(policy, 'require') || !onlyEmptyRules(policy, 'exclude')) return false;
  const includes = policy.include;
  if (!Array.isArray(includes) || includes.length !== 1) return false;
  const include = includes[0];
  return Boolean(include && Object.keys(include).length === 1 && include.service_token?.token_id === serviceTokenId);
}

function containsEveryoneRule(policy) {
  for (const field of ['include', 'require', 'exclude']) {
    if (!Array.isArray(policy[field])) continue;
    if (policy[field].some((rule) => rule && Object.hasOwn(rule, 'everyone'))) return true;
  }
  return false;
}

export async function verifyStagingAccess({
  accountId,
  apiToken,
  applicationId,
  hostname,
  allowedEmail,
  serviceTokenId,
  fetchImpl = fetch,
}) {
  if (!ACCOUNT_ID.test(accountId ?? '')) fail('the staging account ID is missing or invalid');
  if (typeof apiToken !== 'string' || apiToken.trim().length === 0) fail('the Cloudflare read token is missing');
  if (!UUID.test(applicationId ?? '')) fail('the configured staging application ID is missing or invalid');
  if (hostname !== 'staging.ksarjs.com') fail('the staging hostname does not match the approved hostname');
  if (typeof allowedEmail !== 'string' || !EMAIL.test(allowedEmail.trim())) fail('the protected founder Access email is missing or invalid');
  if (typeof serviceTokenId !== 'string' || !UUID.test(serviceTokenId)) fail('the protected staging service-token ID is missing or invalid');

  const accountPath = `/accounts/${encodeURIComponent(accountId)}/access`;
  const appBody = await getJson({
    fetchImpl,
    apiToken,
    path: `${accountPath}/apps/${encodeURIComponent(applicationId)}`,
    label: 'the configured Access application',
  });
  const app = appBody.result;
  if (!app || app.id !== applicationId || app.type !== 'self_hosted' || app.domain !== hostname ||
      (app.enabled !== undefined && app.enabled !== true)) {
    fail('the configured application must be a self-hosted app on the exact staging hostname and not explicitly disabled');
  }
  if (Array.isArray(app.self_hosted_domains) &&
      (app.self_hosted_domains.length !== 1 || app.self_hosted_domains[0] !== hostname)) {
    fail('the configured application contains an unapproved hostname');
  }
  if (!Array.isArray(app.allowed_idps) || app.allowed_idps.length !== 1 || typeof app.allowed_idps[0] !== 'string') {
    fail('the application must allow only the One-time PIN identity provider');
  }

  const [identityProviders, policies] = await Promise.all([
    listAll({ fetchImpl, apiToken, basePath: `${accountPath}/identity_providers`, label: 'Access identity providers' }),
    listAll({ fetchImpl, apiToken, basePath: `${accountPath}/apps/${encodeURIComponent(applicationId)}/policies`, label: 'Access application policies' }),
  ]);
  const otpProviderId = app.allowed_idps[0];
  const otpProviders = identityProviders.filter((provider) => provider.id === otpProviderId && provider.type === 'onetimepin');
  if (otpProviders.length !== 1) fail('the application allowed identity provider is not Cloudflare One-time PIN');

  if (policies.some(containsEveryoneRule)) fail('Everyone selectors are not allowed in staging policies');
  if (policies.some((policy) => policy.decision === 'bypass')) fail('Bypass policies are not allowed on the staging app');

  const allowPolicies = policies.filter((policy) => policy.decision === 'allow');
  if (allowPolicies.length !== 1 || !isFounderAllowPolicy(allowPolicies[0], allowedEmail, otpProviderId)) {
    fail('the app must have exactly one allow policy limited to the protected founder email');
  }

  const serviceAuthPolicies = policies.filter((policy) => policy.decision === 'non_identity');
  if (serviceAuthPolicies.length !== 1 || !isExactServiceAuthPolicy(serviceAuthPolicies[0], serviceTokenId)) {
    fail('the app must have exactly one Service Auth policy for the configured staging smoke token');
  }

  return { verified: true };
}

async function main() {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  await verifyStagingAccess({
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
    applicationId: manifest.deployment?.accessControl?.applicationId,
    hostname: process.env.STAGING_HOSTNAME,
    allowedEmail: process.env.STAGING_ACCESS_ALLOWED_EMAIL,
    serviceTokenId: process.env.STAGING_ACCESS_SERVICE_TOKEN_ID,
  });
  process.stdout.write('Cloudflare Access application and policies verified for staging.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    await main();
  } catch (error) {
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  }
}
