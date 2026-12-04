import { appendFileSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const manifest = JSON.parse(readFileSync(resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
const MAX_APPLICATION_REQUESTS = manifest.w06RunApiStaging?.maxApiRequestsPerAttempt;

const assertOrigin = (origin) => {
  const base = new URL(origin);
  if (base.origin !== 'https://staging.ksarjs.com' || base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
    throw new Error('STAGING_APP_ORIGIN must be the canonical HTTPS staging origin');
  }
  return base;
};

const request = async ({ base, path, fetchImpl }) => fetchImpl(new URL(path, base), {
  redirect: 'manual',
  signal: AbortSignal.timeout(15_000),
});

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
  if (combined > MAX_APPLICATION_REQUESTS) throw new Error('W06 smoke exceeds the per-attempt application request cap');
  if (phase === 'baseline' && combined > MAX_APPLICATION_REQUESTS) throw new Error('W06 baseline smoke exceeds the per-attempt application request cap');
};

export const smokeW06Staging = async ({
  phase,
  origin,
  baselineRequests = 0,
  fetchImpl = fetch,
}) => {
  const base = assertOrigin(origin);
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
    const health = await request({ base, path: '/api/health', fetchImpl });
    const session = await request({ base, path: '/api/v1/session', fetchImpl });
    results.push({ path: '/api/health', status: health.status, valid: health.status === 200 });
    results.push({ path: '/api/v1/session', status: session.status, valid: session.status === 401 });
  } else {
    const catalogResponse = await request({ base, path: '/api/v1/workflow-templates', fetchImpl });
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
    results.push({ path: '/api/v1/workflow-templates', status: catalogResponse.status, valid: catalogResponse.status === 200 && catalog !== undefined });

    const session = await request({ base, path: '/api/v1/session', fetchImpl });
    results.push({ path: '/api/v1/session', status: session.status, valid: session.status === 401 });

    const dashboard = await request({ base, path: '/', fetchImpl });
    const location = dashboard.headers.get('location');
    let dashboardRedirectsToLogin = false;
    if (location) {
      try {
        const target = new URL(location, base);
        dashboardRedirectsToLogin = target.origin === base.origin && target.pathname === '/login' && !target.search && !target.hash;
      } catch {
        dashboardRedirectsToLogin = false;
      }
    }
    results.push({ path: '/', status: dashboard.status, valid: dashboard.status >= 300 && dashboard.status < 400 && dashboardRedirectsToLogin });

    const health = await request({ base, path: '/api/health', fetchImpl });
    results.push({ path: '/api/health', status: health.status, valid: health.status === 200 });

    const login = await request({ base, path: '/login', fetchImpl });
    results.push({ path: '/login', status: login.status, valid: login.status === 200 });

    const turnstile = await request({ base, path: '/api/v1/turnstile-config', fetchImpl });
    let turnstileConfig;
    if (turnstile.status === 200 && turnstile.headers.get('content-type')?.includes('application/json')) {
      try {
        turnstileConfig = await turnstile.json();
      } catch {
        throw new Error('W06 Turnstile configuration was not valid JSON');
      }
    }
    results.push({
      path: '/api/v1/turnstile-config',
      status: turnstile.status,
      valid: turnstile.status === 200 && typeof turnstileConfig?.siteKey === 'string' && turnstileConfig.siteKey.length > 0,
    });
  }

  const failures = results.filter((result) => !result.valid);
  if (failures.length) throw new Error(`W06 public-ingress smoke failed: ${failures.map(({ path, status }) => `${path} returned ${status}`).join(', ')}`);
  if (results.length !== plannedRequests) throw new Error('W06 smoke request plan did not complete');
  return { results, requestCount: results.length, totalRequestCount: results.length + baselineRequests };
};

const main = async () => {
  const result = await smokeW06Staging({
    phase: process.env.W06_SMOKE_PHASE,
    origin: process.env.STAGING_APP_ORIGIN,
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
