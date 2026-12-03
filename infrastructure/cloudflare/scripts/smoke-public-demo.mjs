export const smokePublicDemo = async ({ origin, fetchImpl = fetch }) => {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.pathname !== '/' || base.search || base.hash || base.username || base.password) {
    throw new Error('PUBLIC_DEMO_ORIGIN must be a canonical HTTPS origin');
  }
  const landing = await fetchImpl(new URL('/', base), { redirect: 'manual' });
  if (landing.status !== 200) throw new Error(`Public demo landing returned ${landing.status}`);
  const config = await fetchImpl(new URL('/api/v1/demo-verification-config', base), { redirect: 'manual' });
  const payload = await config.json().catch(() => null);
  if (config.status !== 200 || payload?.action !== 'demo_phone_verification' || typeof payload.siteKey !== 'string') {
    throw new Error(`Public demo verification config returned ${config.status} or an invalid contract`);
  }
  for (const path of ['/api/v1/devices/control', '/api/v1/trial/sms', '/api/v1/workflow-runs']) {
    const response = await fetchImpl(new URL(path, base), { redirect: 'manual' });
    if (response.status !== 404) throw new Error(`Public demo exposed internal path ${path} with status ${response.status}`);
  }
  return { landingStatus: landing.status, configStatus: config.status, internalPaths: 3 };
};

const main = async () => {
  const result = await smokePublicDemo({ origin: process.env.PUBLIC_DEMO_ORIGIN });
  process.stdout.write(`Public demo smoke passed: landing ${result.landingStatus}, OTP config ${result.configStatus}, internal paths 404\n`);
};

if (process.argv[1]?.endsWith('/smoke-public-demo.mjs')) {
  try { await main(); } catch (error) {
    process.stderr.write(`BLOCKED: ${error instanceof Error ? error.message : 'Public demo smoke failed'}\n`);
    process.exitCode = 1;
  }
}
