const unauthenticatedPaths = ['/', '/api/health'];
const serviceTokenPaths = ['/', '/login', '/api/health', '/api/v1/session'];

function isAccessChallenge(response, base) {
  if (response.status === 401 || response.status === 403) return true;
  if (response.status < 300 || response.status >= 400) return false;
  const location = response.headers.get('location');
  if (!location) return false;
  try {
    const target = new URL(location, base);
    return target.pathname.startsWith('/cdn-cgi/access/login') &&
      (target.hostname === base.hostname || target.hostname.endsWith('.cloudflareaccess.com'));
  } catch {
    return false;
  }
}

export async function smokeStaging({ origin, clientId, clientSecret, fetchImpl = fetch }) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
    throw new Error('STAGING_APP_ORIGIN must be a canonical HTTPS origin');
  }
  if (!clientId || !clientSecret) throw new Error('Cloudflare Access smoke credentials are required');
  const results = [];
  for (const path of unauthenticatedPaths) {
    const response = await fetchImpl(new URL(path, base), { redirect: 'manual' });
    results.push({ path, mode: 'anonymous', status: response.status, valid: isAccessChallenge(response, base) });
  }
  for (const path of serviceTokenPaths) {
    const response = await fetchImpl(new URL(path, base), {
      redirect: 'manual',
      headers: { 'CF-Access-Client-Id': clientId, 'CF-Access-Client-Secret': clientSecret },
    });
    const valid = path === '/' ? response.status >= 300 && response.status < 400 && response.headers.get('location')?.endsWith('/login')
      : path === '/api/v1/session' ? response.status === 401
        : response.status === 200;
    results.push({ path, mode: 'service-token', status: response.status, valid });
  }
  const failures = results.filter((result) => !result.valid);
  if (failures.length) throw new Error(`Staging smoke failed: ${failures.map(({ path, mode, status }) => `${mode} ${path} returned ${status}`).join(', ')}`);
  return results;
}

async function main() {
  const results = await smokeStaging({
    origin: process.env.STAGING_APP_ORIGIN,
    clientId: process.env.ACCESS_CLIENT_ID,
    clientSecret: process.env.ACCESS_CLIENT_SECRET,
  });
  for (const { path, mode, status } of results) process.stdout.write(`${mode} ${path} ${status}\n`);
}

if (process.argv[1]?.endsWith('/smoke-staging.mjs')) {
  try { await main(); } catch (error) { process.stderr.write(`BLOCKED: ${error.message}\n`); process.exitCode = 1; }
}
