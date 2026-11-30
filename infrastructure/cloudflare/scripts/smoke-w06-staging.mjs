import { appendFileSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const manifest = JSON.parse(readFileSync(resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
const MAX_APPLICATION_REQUESTS = manifest.w06RunApiStaging?.maxApiRequestsPerAttempt;

const accessChallengePaths = ['/api/health', '/api/v1/workflow-templates', '/api/v1/session'];

const isAccessChallenge = (response, base) => {
  if (response.status === 401 || response.status === 403) return true;
  if (response.status < 300 || response.status >= 400) return false;
  const location = response.headers.get('location');
  if (!location) return false;
  try {
    const target = new URL(location, base);
    return target.pathname.startsWith('/cdn-cgi/access/login')
      && (target.hostname === base.hostname || target.hostname.endsWith('.cloudflareaccess.com'));
  } catch {
    return false;
  }
};

const assertOrigin = (origin) => {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
    throw new Error('STAGING_APP_ORIGIN must be a canonical HTTPS origin');
  }
  return base;
};

const assertCredentials = (clientId, clientSecret) => {
  if (!clientId || !clientSecret) throw new Error('Cloudflare Access smoke credentials are required');
};

const request = async ({ base, path, clientId, clientSecret, fetchImpl }) => fetchImpl(new URL(path, base), {
  redirect: 'manual',
  signal: AbortSignal.timeout(15_000),
  ...(clientId && clientSecret ? {
    headers: { 'CF-Access-Client-Id': clientId, 'CF-Access-Client-Secret': clientSecret },
  } : {}),
});

const assertResponse = (valid, mode, path, status) => {
  if (!valid) throw new Error(`W06 staging smoke failed: ${mode} ${path} returned ${status}`);
};

const assertUnavailableCatalog = (catalog) => {
  if (!catalog || typeof catalog !== 'object'
    || !Array.isArray(catalog.templates)
    || catalog.templates.length === 0
    || catalog.templates.some((entry) => entry?.availability?.status !== 'unavailable')
    || catalog.templates.some((entry) => !Array.isArray(entry?.availability?.missingRequirements)
      || !entry.availability.missingRequirements.includes('outboundRoute')
      || !entry.availability.missingRequirements.includes('workflowExecutors'))
    || catalog.trialAllowance?.status !== 'unavailable'
    || catalog.trialAllowance.reason !== 'quota_source_unavailable') {
    throw new Error('W06 staging catalog did not report all templates and quota unavailable');
  }
};

const assertRequestBudget = (requestCount, baselineRequests, phase) => {
  if (!Number.isInteger(MAX_APPLICATION_REQUESTS) || MAX_APPLICATION_REQUESTS < 1 || MAX_APPLICATION_REQUESTS > 8) {
    throw new Error('W06 per-attempt application request cap must be between one and eight');
  }
  const combined = requestCount + baselineRequests;
  if (phase === 'baseline' && combined > MAX_APPLICATION_REQUESTS) {
    throw new Error('W06 baseline smoke exceeds the per-attempt application request cap');
  }
  if (phase === 'postdeploy' && combined > MAX_APPLICATION_REQUESTS) {
    throw new Error('W06 smoke exceeds the per-attempt application request cap');
  }
};

export const smokeW06Staging = async ({
  phase,
  origin,
  clientId,
  clientSecret,
  baselineRequests = 0,
  fetchImpl = fetch,
}) => {
  const base = assertOrigin(origin);
  assertCredentials(clientId, clientSecret);
  if (!['baseline', 'postdeploy'].includes(phase)) throw new Error('W06 smoke phase must be baseline or postdeploy');
  if (!Number.isInteger(baselineRequests) || baselineRequests < 0 || baselineRequests > MAX_APPLICATION_REQUESTS) {
    throw new Error('W06 baseline request count is missing or invalid');
  }
  if ((phase === 'baseline' && baselineRequests !== 0) || (phase === 'postdeploy' && baselineRequests !== 2)) {
    throw new Error('W06 baseline request count does not match the completed pre-deployment smoke');
  }
  const plannedRequests = phase === 'baseline' ? 2 : 6;
  assertRequestBudget(plannedRequests, baselineRequests, phase);

  const results = [];
  if (phase === 'baseline') {
    const anonymous = await request({ base, path: '/api/health', fetchImpl });
    const authenticated = await request({ base, path: '/api/health', clientId, clientSecret, fetchImpl });
    results.push({ path: '/api/health', mode: 'anonymous', status: anonymous.status, valid: isAccessChallenge(anonymous, base) });
    results.push({ path: '/api/health', mode: 'service-token', status: authenticated.status, valid: authenticated.status === 200 });
  } else {
    for (const path of ['/api/v1/workflow-templates', '/api/v1/session']) {
      const response = await request({ base, path, fetchImpl });
      results.push({ path, mode: 'anonymous', status: response.status, valid: isAccessChallenge(response, base) });
    }

    const dashboard = await request({ base, path: '/', clientId, clientSecret, fetchImpl });
    const location = dashboard.headers.get('location');
    let dashboardRedirectsToLogin = false;
    if (location) {
      try {
        dashboardRedirectsToLogin = new URL(location, base).pathname === '/login';
      } catch {
        dashboardRedirectsToLogin = false;
      }
    }
    results.push({ path: '/', mode: 'service-token', status: dashboard.status, valid: dashboard.status >= 300 && dashboard.status < 400 && dashboardRedirectsToLogin });

    const health = await request({ base, path: '/api/health', clientId, clientSecret, fetchImpl });
    results.push({ path: '/api/health', mode: 'service-token', status: health.status, valid: health.status === 200 });

    const session = await request({ base, path: '/api/v1/session', clientId, clientSecret, fetchImpl });
    results.push({ path: '/api/v1/session', mode: 'service-token', status: session.status, valid: session.status === 401 });

    const catalogResponse = await request({ base, path: '/api/v1/workflow-templates', clientId, clientSecret, fetchImpl });
    let catalog;
    if (catalogResponse.status === 200 && catalogResponse.headers.get('content-type')?.includes('application/json')) {
      try {
        catalog = await catalogResponse.json();
        assertUnavailableCatalog(catalog);
      } catch (error) {
        if (error instanceof SyntaxError) throw new Error('W06 staging catalog response was not valid JSON');
        throw error;
      }
    }
    results.push({ path: '/api/v1/workflow-templates', mode: 'service-token', status: catalogResponse.status, valid: catalogResponse.status === 200 && catalog !== undefined });
  }

  const failures = results.filter((result) => !result.valid);
  if (failures.length) {
    throw new Error(`W06 staging smoke failed: ${failures.map(({ path, mode, status }) => `${mode} ${path} returned ${status}`).join(', ')}`);
  }
  if (results.length !== plannedRequests) throw new Error('W06 smoke request plan did not complete');
  return { results, requestCount: results.length, totalRequestCount: results.length + baselineRequests };
};

const main = async () => {
  const result = await smokeW06Staging({
    phase: process.env.W06_SMOKE_PHASE,
    origin: process.env.STAGING_APP_ORIGIN,
    clientId: process.env.ACCESS_CLIENT_ID,
    clientSecret: process.env.ACCESS_CLIENT_SECRET,
    baselineRequests: Number(process.env.W06_BASELINE_REQUESTS ?? '0'),
  });
  process.stdout.write(`W06 ${process.env.W06_SMOKE_PHASE} smoke passed (${result.totalRequestCount}/${MAX_APPLICATION_REQUESTS} application requests this attempt).\n`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `request_count=${result.requestCount}\n`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  });
}
