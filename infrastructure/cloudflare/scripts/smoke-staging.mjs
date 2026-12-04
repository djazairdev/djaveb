const isAccessChallenge = (response, base) => {
  if (response.status === 401 || response.status === 403) return false;
  if (response.status < 300 || response.status >= 400) return false;
  const location = response.headers.get('location');
  if (!location) return false;
  try {
    const target = new URL(location, base);
    return target.pathname.startsWith('/cdn-cgi/access/login') || target.hostname.endsWith('.cloudflareaccess.com');
  } catch {
    return false;
  }
};

const redirectsToLogin = (response, base) => {
  const location = response.headers.get('location');
  if (!location) return false;
  try {
    const target = new URL(location, base);
    return target.origin === base.origin && target.pathname === '/login' && !target.search && !target.hash;
  } catch {
    return false;
  }
};

export const smokeStaging = async ({ origin, fetchImpl = fetch }) => {
  const base = new URL(origin);
  if (base.origin !== 'https://staging.ksarjs.com' || base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
    throw new Error('STAGING_APP_ORIGIN must be the canonical HTTPS staging origin');
  }

  const checks = [
    { path: '/', valid: (response) => response.status >= 300 && response.status < 400 && redirectsToLogin(response, base) },
    { path: '/login', valid: (response) => response.status === 200 },
    { path: '/api/health', valid: (response) => response.status === 200 },
    { path: '/api/v1/session', valid: (response) => response.status === 401 },
  ];
  const results = [];
  for (const check of checks) {
    const response = await fetchImpl(new URL(check.path, base), { redirect: 'manual', signal: AbortSignal.timeout(15_000) });
    const valid = check.valid(response) && !isAccessChallenge(response, base);
    results.push({ path: check.path, status: response.status, valid });
  }

  const failures = results.filter((result) => !result.valid);
  if (failures.length) throw new Error(`Staging public-ingress smoke failed: ${failures.map(({ path, status }) => `${path} returned ${status}`).join(', ')}`);
  return results;
};

const main = async () => {
  const results = await smokeStaging({ origin: process.env.STAGING_APP_ORIGIN });
  for (const { path, status } of results) process.stdout.write(`public ${path} ${status}\n`);
};

if (process.argv[1]?.endsWith('/smoke-staging.mjs')) {
  try { await main(); } catch (error) { process.stderr.write(`BLOCKED: ${error.message}\n`); process.exitCode = 1; }
}
