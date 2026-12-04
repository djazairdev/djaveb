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
  const resourceByBinding = Object.fromEntries(manifest.resources.map((resource) => [resource.binding, resource]));
  const host = decision?.hostname;
  const sender = decision?.emailSender;
  const accountId = env.CLOUDFLARE_ACCOUNT_ID;
  const zoneId = decision?.zoneId;
  const databaseId = decision?.d1DatabaseId;
  const turnstileSiteKey = env.TURNSTILE_SITE_KEY;
  const turnstileSecret = env.TURNSTILE_SECRET_KEY;
  const publicHost = decision?.publicHostname;
  const gatewayOrganizationId = env.DEMO_SMS_GATEWAY_ORGANIZATION_ID;
  const gatewayDeviceId = env.DEMO_SMS_GATEWAY_DEVICE_ID;
  const smsEncryptionKey = env.DEMO_SMS_ENCRYPTION_KEY;
  const pairingLifetimeSeconds = decision?.devicePairingTokenLifetimeSeconds;
  const customPairingCodeEnabled = decision?.stagingCustomPairingCodeEnabled;
  if (decision?.status !== 'authorized' || manifest.deployment?.enabled !== true) errors.push('Task 2 staging authorization is missing');
  if (env.STAGING_HOSTNAME && env.STAGING_HOSTNAME !== host) errors.push('STAGING_HOSTNAME conflicts with the Task 2 decision');
  if (!ID.test(accountId ?? '')) errors.push('A Cloudflare account ID from local staging vars or protected workflow vars is required');
  if (env.STAGING_ZONE_ID && env.STAGING_ZONE_ID !== zoneId) errors.push('STAGING_ZONE_ID conflicts with the Task 2 decision');
  if (env.STAGING_D1_DATABASE_ID && env.STAGING_D1_DATABASE_ID !== databaseId) errors.push('STAGING_D1_DATABASE_ID conflicts with the Task 2 decision');
  if (!EMAIL.test(sender ?? '')) errors.push('A valid authorized Email Sending sender is required');
  if (!Number.isSafeInteger(decision?.maxEmailMessagesPerDay) || decision.maxEmailMessagesPerDay < 1) errors.push('A positive Task 2 daily email cap is required');
  if (decision?.recipientPolicy !== 'all') errors.push('Task 2 recipient policy must be explicitly recorded');
  if (!Number.isSafeInteger(pairingLifetimeSeconds) || pairingLifetimeSeconds < 600 || pairingLifetimeSeconds > 2_592_000) {
    errors.push('A staging device pairing token lifetime between 600 and 2592000 seconds is required');
  }
  if (customPairingCodeEnabled !== true) errors.push('Staging custom pairing-code support must be explicitly enabled');
  if (!manifest.resources?.some((resource) => resource.binding === 'EMAIL')) errors.push('EMAIL resource is missing from the manifest');
  if (!manifest.resources?.some((resource) => resource.binding === 'DB' && resource.status === 'enabled' && resource.resourceId === databaseId)) errors.push('Existing D1 resource must be enabled with its verified ID');
  for (const binding of manifest.deployment?.requiredResources ?? []) {
    if (resourceByBinding[binding]?.status !== 'enabled') errors.push(`Required staging resource ${binding} is not enabled in the manifest`);
  }
  if (resourceByBinding.CALL_JOBS?.status !== 'planned' || resourceByBinding.CALL_JOBS_DLQ?.status !== 'planned') {
    errors.push('Call-job Queue bindings must remain planned behind D-19');
  }
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) errors.push('A Better Auth secret of at least 32 characters is required');
  if (typeof turnstileSiteKey !== 'string' || !turnstileSiteKey.trim()) errors.push('A Turnstile site key is required');
  if (typeof turnstileSecret !== 'string' || turnstileSecret.length < 1) errors.push('A Turnstile secret key is required');
  const hasGatewayOrganizationId = typeof gatewayOrganizationId === 'string' && gatewayOrganizationId.trim().length > 0;
  const hasGatewayDeviceId = typeof gatewayDeviceId === 'string' && gatewayDeviceId.trim().length > 0;
  if (!hasGatewayOrganizationId || !hasGatewayDeviceId) errors.push('Staging demo SMS gateway organization and device IDs are required to render an OTP-capable deployment');
  if (hasGatewayOrganizationId !== hasGatewayDeviceId) errors.push('Staging demo SMS gateway organization and device IDs must be configured together');
  if (hasGatewayOrganizationId && !/^[A-Za-z0-9_-]{1,128}$/.test(gatewayOrganizationId)) errors.push('A valid staging demo SMS gateway organization ID is required');
  if (hasGatewayDeviceId && !/^[A-Za-z0-9_-]{1,128}$/.test(gatewayDeviceId)) errors.push('A valid staging demo SMS gateway device ID is required');
  if (typeof smsEncryptionKey !== 'string' || smsEncryptionKey.length < 32) errors.push('A demo SMS encryption secret of at least 32 characters is required');
  if (typeof publicHost !== 'string' || !/^[a-z0-9.-]+$/.test(publicHost)) errors.push('An approved public demo hostname is required');
  if (errors.length) throw new Error(errors.join('\n'));

  const routes = manifest.deployment.routes;
  const apiWorker = manifest.workers.find((worker) => worker.serviceName === 'djaveb-api-staging');
  const dashboardWorker = manifest.workers.find((worker) => worker.serviceName === 'djaveb-dashboard-staging');
  const publicWorker = manifest.workers.find((worker) => worker.serviceName === 'djaveb-public-staging');
  const publicApiRoutes = [`${publicHost}/api/v1/demo-verification-config*`, `${publicHost}/api/v1/demo-verifications*`];
  if (!apiWorker || !dashboardWorker || !publicWorker || !routes.includes(`${host}/api/*`) || !routes.includes(host)
      || !routes.includes(publicHost) || publicApiRoutes.some((route) => !routes.includes(route))) {
    throw new Error('Approved dashboard, public demo, and path-limited API ingress routes are required');
  }
  const smsQueue = resourceByBinding.DEMO_SMS_QUEUE;
  const smsDeadLetterQueue = resourceByBinding.DEMO_SMS_DLQ;
  if (resourceByBinding.DEVICE_COORDINATOR?.className !== 'DeviceCoordinator'
      || smsQueue?.name !== 'djaveb-demo-sms-staging'
      || smsDeadLetterQueue?.name !== 'djaveb-demo-sms-staging-dlq') {
    throw new Error('The approved Device Coordinator and distinct SMS Queue resources must be recorded exactly');
  }
  const common = { account_id: accountId, workers_dev: false, compatibility_date: '2026-11-26' };
  const apiBase = {
    $schema: './node_modules/wrangler/config-schema.json', name: apiWorker.serviceName, main: apiWorker.entrypoint,
    ...common, secrets: { required: ['BETTER_AUTH_SECRET', 'TURNSTILE_SECRET_KEY', 'DEMO_SMS_ENCRYPTION_KEY'] },
    triggers: { crons: ['* * * * *'] },
    d1_databases: [{ binding: 'DB', database_name: decision.d1DatabaseName, database_id: databaseId, migrations_dir: 'migrations' }],
    durable_objects: { bindings: [{ name: 'DEVICE_COORDINATOR', class_name: 'DeviceCoordinator' }] },
    migrations: [{ tag: 'v1', new_sqlite_classes: ['DeviceCoordinator'] }],
    queues: {
      producers: [{ binding: 'DEMO_SMS_QUEUE', queue: smsQueue.name }],
      consumers: [
        { queue: smsQueue.name, max_batch_size: 10, max_batch_timeout: 1, max_retries: 3, dead_letter_queue: smsDeadLetterQueue.name },
        { queue: smsDeadLetterQueue.name, max_batch_size: 10, max_batch_timeout: 1, max_retries: 3 },
      ],
    },
    send_email: [{ name: 'EMAIL', allowed_sender_addresses: [sender] }],
    vars: {
      APP_ORIGIN: `https://${host}`,
      DEMO_VERIFICATION_ORIGIN: `https://${publicHost}`,
      DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS: pairingLifetimeSeconds,
      STAGING_CUSTOM_PAIRING_CODE_ENABLED: customPairingCodeEnabled,
      DEMO_SMS_GATEWAY_ORGANIZATION_ID: gatewayOrganizationId,
      DEMO_SMS_GATEWAY_DEVICE_ID: gatewayDeviceId,
      DEMO_SMS_QUEUE_NAME: smsQueue.name,
      DEMO_SMS_DLQ_NAME: smsDeadLetterQueue.name,
      AUTH_EMAIL_FROM: sender,
      AUTH_EMAIL_ALLOWED_RECIPIENTS: '*',
      AUTH_EMAIL_DAILY_LIMIT: String(decision.maxEmailMessagesPerDay),
      TURNSTILE_SITE_KEY: turnstileSiteKey,
    },
  };
  const apiBootstrap = { ...apiBase };
  const api = { ...apiBase, routes: [
    { pattern: `${host}/api/*`, zone_id: zoneId },
    ...publicApiRoutes.map((pattern) => ({ pattern, zone_id: zoneId })),
  ] };
  const dashboard = {
    $schema: './node_modules/wrangler/config-schema.json', name: dashboardWorker.serviceName, main: dashboardWorker.entrypoint,
    ...common, secrets: { required: [] }, routes: [{ pattern: host, custom_domain: true }],
    services: [{ binding: 'API', service: apiWorker.serviceName }], vars: { APP_ORIGIN: `https://${host}` },
  };
  const publicApp = {
    $schema: './node_modules/wrangler/config-schema.json', name: publicWorker.serviceName, main: publicWorker.entrypoint,
    ...common, secrets: { required: [] }, routes: [{ pattern: publicHost, custom_domain: true }],
    vars: { APP_ORIGIN: `https://${publicHost}` },
  };
  return { api, apiBootstrap, dashboard, public: publicApp };
}

export function renderStagingConfigs({ manifest, env = process.env, root = ROOT }) {
  const configs = buildStagingConfigs(manifest, loadStagingEnvironment({ env, root }));
  /* Only write after every approval/input check passes. Outputs are ignored, runtime configs. */
  writeFileSync(resolve(root, 'apps/api/wrangler.staging.generated.jsonc'), `${JSON.stringify(configs.api, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(resolve(root, 'apps/api/wrangler.staging.bootstrap.generated.jsonc'), `${JSON.stringify(configs.apiBootstrap, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(resolve(root, 'apps/dashboard/wrangler.staging.generated.jsonc'), `${JSON.stringify(configs.dashboard, null, 2)}\n`, { mode: 0o600 });
  writeFileSync(resolve(root, 'apps/public/wrangler.staging.generated.jsonc'), `${JSON.stringify(configs.public, null, 2)}\n`, { mode: 0o600 });
}

function main() {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  renderStagingConfigs({ manifest });
  process.stdout.write('Task 2 staging configs rendered locally. No Cloudflare request was made.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { process.stderr.write(`BLOCKED: ${error.message}\n`); process.exitCode = 1; }
}
