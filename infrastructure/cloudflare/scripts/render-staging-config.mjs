import { readFileSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStagingEnvironment } from './staging-env.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ID = /^[a-f0-9]{32}$/i;

export function buildStagingConfigs(manifest, env) {
  const errors = [];
  const decision = manifest.task2Staging;
  const host = decision?.hostname;
  const sender = decision?.emailSender;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const zoneId = decision?.zoneId;
  const databaseId = decision?.d1DatabaseId;
  const turnstileSiteKey = env.TURNSTILE_SITE_KEY;
  const turnstileSecret = env.TURNSTILE_SECRET_KEY;
  if (decision?.status !== 'authorized' || manifest.deployment?.enabled !== true) errors.push('Task 2 staging authorization is missing');
  if (env.STAGING_HOSTNAME && env.STAGING_HOSTNAME !== host) errors.push('STAGING_HOSTNAME conflicts with the Task 2 decision');
  if (!ID.test(accountId ?? '')) errors.push('A Cloudflare account ID from local staging vars or protected workflow vars is required');
  if (env.STAGING_ZONE_ID && env.STAGING_ZONE_ID !== zoneId) errors.push('STAGING_ZONE_ID conflicts with the Task 2 decision');
  if (env.STAGING_D1_DATABASE_ID && env.STAGING_D1_DATABASE_ID !== databaseId) errors.push('STAGING_D1_DATABASE_ID conflicts with the Task 2 decision');
  if (!EMAIL.test(sender ?? '')) errors.push('A valid authorized Email Sending sender is required');
  if (!Number.isSafeInteger(decision?.maxEmailMessagesPerDay) || decision.maxEmailMessagesPerDay < 1) errors.push('A positive Task 2 daily email cap is required');
  if (decision?.recipientPolicy !== 'all') errors.push('Task 2 recipient policy must be explicitly recorded');
  if (!manifest.resources?.some((resource) => resource.binding === 'EMAIL')) errors.push('EMAIL resource is missing from the manifest');
  if (!manifest.resources?.some((resource) => resource.binding === 'DB' && resource.status === 'enabled' && resource.resourceId === databaseId)) errors.push('Existing D1 resource must be enabled with its verified ID');
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) errors.push('A Better Auth secret of at least 32 characters is required');
  if (typeof turnstileSiteKey !== 'string' || !turnstileSiteKey.trim()) errors.push('A Turnstile site key is required');
  if (typeof turnstileSecret !== 'string' || turnstileSecret.length < 1) errors.push('A Turnstile secret key is required');
  if (errors.length) throw new Error(errors.join('\n'));

  const routes = manifest.deployment.routes;
  const apiWorker = manifest.workers.find((worker) => worker.serviceName === 'djaveb-api-staging');
  const dashboardWorker = manifest.workers.find((worker) => worker.serviceName === 'djaveb-dashboard-staging');
  if (!apiWorker || !dashboardWorker || !routes.includes(`${host}/api/*`) || !routes.includes(host)) {
    throw new Error('Approved API and dashboard ingress routes are required');
  }
  const common = { account_id: accountId, workers_dev: false, compatibility_date: '2026-11-26' };
  const apiBase = {
    $schema: './node_modules/wrangler/config-schema.json', name: apiWorker.serviceName, main: apiWorker.entrypoint,
    ...common, secrets: { required: ['BETTER_AUTH_SECRET', 'TURNSTILE_SECRET_KEY'] },
    d1_databases: [{ binding: 'DB', database_name: decision.d1DatabaseName, database_id: databaseId, migrations_dir: 'migrations' }],
    send_email: [{ name: 'EMAIL', allowed_sender_addresses: [sender] }],
    vars: { APP_ORIGIN: `https://${host}`, AUTH_EMAIL_FROM: sender, AUTH_EMAIL_ALLOWED_RECIPIENTS: '*', AUTH_EMAIL_DAILY_LIMIT: String(decision.maxEmailMessagesPerDay), TURNSTILE_SITE_KEY: turnstileSiteKey },
  };
  const apiBootstrap = { ...apiBase };
  const api = { ...apiBase, routes: [{ pattern: `${host}/api/*`, zone_id: zoneId }] };
  const dashboard = {
    $schema: './node_modules/wrangler/config-schema.json', name: dashboardWorker.serviceName, main: dashboardWorker.entrypoint,
    ...common, secrets: { required: [] }, routes: [{ pattern: host, custom_domain: true }],
    services: [{ binding: 'API', service: apiWorker.serviceName }], vars: { APP_ORIGIN: `https://${host}` },
  };
  return { api, apiBootstrap, dashboard };
}

export function renderStagingConfigs({ manifest, env = process.env, root = ROOT }) {
  const configs = buildStagingConfigs(manifest, loadStagingEnvironment({ env, root }));
  /* Only write after every approval/input check passes. Outputs are ignored, runtime configs. */
  writeFileSync(resolve(root, 'apps/api/wrangler.staging.generated.jsonc'), `${JSON.stringify(configs.api, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(resolve(root, 'apps/api/wrangler.staging.bootstrap.generated.jsonc'), `${JSON.stringify(configs.apiBootstrap, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(resolve(root, 'apps/dashboard/wrangler.staging.generated.jsonc'), `${JSON.stringify(configs.dashboard, null, 2)}\n`, { mode: 0o600 });
}

function main() {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  renderStagingConfigs({ manifest });
  process.stdout.write('Task 2 staging configs rendered locally. No Cloudflare request was made.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { process.stderr.write(`BLOCKED: ${error.message}\n`); process.exitCode = 1; }
}
