import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStagingEnvironment } from './staging-env.mjs';
import { checkDeployApproval, checkLocalSafety } from './staging-manifest-policy.mjs';
import { configuredRoutes } from './staging-manifest-resources.mjs';
import { nonEmpty, parseJson, validateManifestSchema } from './staging-manifest-schema.mjs';

export { configuredRoutes };

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MANIFEST_PATH = resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json');

export function validateStagingManifest(
  manifest,
  { rootDirectory = REPO_ROOT, mode = 'check', now = Date.now(), env = process.env } = {},
) {
  const errors = [];
  validateManifestSchema(manifest, rootDirectory, errors);
  if (manifest.schemaVersion !== 1) errors.push('Unsupported staging manifest schema version');
  if (manifest.inference?.enabled !== false || manifest.inference?.requestsEnabled !== false) {
    errors.push('Inference must remain disabled outside the separately approved scope');
  }
  if (manifest.w06RunApiStaging?.maxDeployments * manifest.w06RunApiStaging?.maxApiRequestsPerAttempt
    > manifest.w06RunApiStaging?.maxApiRequests) {
    errors.push('W06 maximum application requests per deployment attempt exceed the authorized total');
  }
  const requestPlan = manifest.w06RunApiStaging?.apiRequestPlan;
  const plannedRequests = (requestPlan?.publicIngressSmokeRequests ?? 0)
    + (requestPlan?.publicConfigSmokeRequests ?? 0)
    + (requestPlan?.postdeploySmokeRequests ?? 0);
  if (plannedRequests !== requestPlan?.totalApiRequestsPerAttempt
      || plannedRequests > manifest.w06RunApiStaging?.maxApiRequestsPerAttempt) {
    errors.push('The public-ingress smoke and one verification journey exceed the founder-authorized per-attempt API request cap');
  }

  const configs = checkLocalSafety(manifest, rootDirectory, errors, mode);
  if (mode === 'preflight' || mode === 'deploy-ready' || mode === 'deploy') {
    checkDeployApproval(manifest, rootDirectory, configs, errors, now);
  } else if (mode !== 'check') {
    errors.push(`Unknown validation mode: ${mode}`);
  }

  if (mode === 'deploy-ready' || mode === 'deploy') {
    if (mode === 'deploy' && !nonEmpty(env.CLOUDFLARE_API_TOKEN)) errors.push('Protected staging environment token is missing');
    if (!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID ?? '')) {
      errors.push('A valid protected staging account ID is required');
    }
    if (!nonEmpty(env.STAGING_HOSTNAME) || env.STAGING_HOSTNAME !== manifest.task2Staging?.hostname) {
      errors.push('A protected staging hostname matching the Task 2 decision is required');
    }
    if (env.STAGING_ZONE_ID && env.STAGING_ZONE_ID !== manifest.task2Staging?.zoneId) errors.push('Protected staging zone ID conflicts with the Task 2 decision');
    if (env.STAGING_D1_DATABASE_ID && env.STAGING_D1_DATABASE_ID !== manifest.task2Staging?.d1DatabaseId) {
      errors.push('Protected staging D1 ID conflicts with the Task 2 decision');
    }
    if (!nonEmpty(env.BETTER_AUTH_SECRET) || env.BETTER_AUTH_SECRET.length < 32) {
      errors.push('The Better Auth runtime secret must be at least 32 characters');
    }
    if (!nonEmpty(env.DEMO_SMS_ENCRYPTION_KEY) || env.DEMO_SMS_ENCRYPTION_KEY.length < 32) {
      errors.push('The demo SMS encryption secret must be at least 32 characters');
    }
    const hasGatewayOrganizationId = nonEmpty(env.DEMO_SMS_GATEWAY_ORGANIZATION_ID);
    const hasGatewayDeviceId = nonEmpty(env.DEMO_SMS_GATEWAY_DEVICE_ID);
    if (!hasGatewayOrganizationId || !hasGatewayDeviceId) {
      errors.push('Protected demo SMS gateway organization and device IDs are required for staging deployment');
    }
    if (hasGatewayOrganizationId !== hasGatewayDeviceId) errors.push('Protected demo SMS gateway organization and device IDs must be configured together');
    if (hasGatewayOrganizationId && !/^[A-Za-z0-9_-]{1,128}$/.test(env.DEMO_SMS_GATEWAY_ORGANIZATION_ID)) {
      errors.push('A valid protected DEMO_SMS_GATEWAY_ORGANIZATION_ID is required');
    }
    if (hasGatewayDeviceId && !/^[A-Za-z0-9_-]{1,128}$/.test(env.DEMO_SMS_GATEWAY_DEVICE_ID)) {
      errors.push('A valid protected DEMO_SMS_GATEWAY_DEVICE_ID is required');
    }
    const apiConfig = [...configs.values()].find((config) => config.name === 'djaveb-api-staging');
    const emailBinding = apiConfig?.send_email?.find((binding) => binding.name === 'EMAIL');
    if (emailBinding?.allowed_sender_addresses?.length !== 1 ||
        emailBinding.allowed_sender_addresses[0] !== manifest.task2Staging?.emailSender ||
        'allowed_destination_addresses' in (emailBinding ?? {})) {
      errors.push('Generated Email Sending binding must allow all recipients and restrict the exact sender');
    }
    if (apiConfig?.vars?.AUTH_EMAIL_FROM !== manifest.task2Staging?.emailSender || apiConfig?.vars?.AUTH_EMAIL_ALLOWED_RECIPIENTS !== '*') {
      errors.push('Generated Email Sending sender and recipient policy must match the Task 2 decision');
    }
    if (String(apiConfig?.vars?.AUTH_EMAIL_DAILY_LIMIT ?? '') !== String(manifest.task2Staging?.maxEmailMessagesPerDay)) {
      errors.push('Generated email daily limit does not match the Task 2 cap');
    }
    if (apiConfig?.vars?.DEMO_VERIFICATION_ORIGIN !== `https://${manifest.task2Staging?.publicHostname}`) {
      errors.push('Demo verification Origin must match the exact approved public hostname');
    }
    if ((apiConfig?.secrets?.required ?? []).includes('DEMO_SMS_ENCRYPTION_KEY') !== true) {
      errors.push('The API must require the dedicated demo SMS encryption secret');
    }
    if ((apiConfig?.queues?.producers ?? []).some((binding) => binding.binding === 'CALL_JOBS')) {
      errors.push('Call-job Queue bindings must remain disabled behind D-19');
    }
  }

  return errors;
}

function parseMode(args) {
  const modeIndex = args.indexOf('--mode');
  return modeIndex === -1 ? 'check' : args[modeIndex + 1];
}

function main() {
  const errors = [];
  const manifest = parseJson(MANIFEST_PATH, errors);
  if (!manifest) {
    for (const error of errors) process.stderr.write(`BLOCKED: ${error}\n`);
    return 1;
  }

  const mode = parseMode(process.argv.slice(2));
  const validationErrors = validateStagingManifest(manifest, { mode, env: loadStagingEnvironment() });
  if (validationErrors.length > 0) {
    for (const error of validationErrors) process.stderr.write(`BLOCKED: ${error}\n`);
    return 1;
  }

  if (mode === 'check') {
    process.stdout.write('Staging manifest is structurally valid. Task 2 deployment readiness still requires configured external services.\n');
  } else {
    process.stdout.write('Staging deployment preflight passed. No Cloudflare request was made.\n');
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
