import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_STAGING_INPUTS = [
  'CLOUDFLARE_ACCOUNT_ID',
  'STAGING_HOSTNAME',
  'STAGING_ACCESS_SERVICE_TOKEN_ID',
  'TURNSTILE_SITE_KEY',
  'DEMO_SMS_GATEWAY_ORGANIZATION_ID',
  'DEMO_SMS_GATEWAY_DEVICE_ID',
  'CLOUDFLARE_API_TOKEN',
  'BETTER_AUTH_SECRET',
  'DEMO_SMS_ENCRYPTION_KEY',
  'TURNSTILE_SECRET_KEY',
  'STAGING_ACCESS_ALLOWED_EMAIL',
  'STAGING_ACCESS_CLIENT_ID',
  'STAGING_ACCESS_CLIENT_SECRET',
];

export const missingStagingInputs = (env = process.env) => REQUIRED_STAGING_INPUTS.filter((name) =>
  typeof env[name] !== 'string' || env[name].trim().length === 0,
);

export const invalidStagingInputs = (env = process.env) => [
  typeof env.DEMO_SMS_GATEWAY_ORGANIZATION_ID === 'string'
    && /^[A-Za-z0-9_-]{1,128}$/.test(env.DEMO_SMS_GATEWAY_ORGANIZATION_ID) ? null : 'DEMO_SMS_GATEWAY_ORGANIZATION_ID',
  typeof env.DEMO_SMS_GATEWAY_DEVICE_ID === 'string'
    && /^[A-Za-z0-9_-]{1,128}$/.test(env.DEMO_SMS_GATEWAY_DEVICE_ID) ? null : 'DEMO_SMS_GATEWAY_DEVICE_ID',
  typeof env.DEMO_SMS_ENCRYPTION_KEY === 'string' && env.DEMO_SMS_ENCRYPTION_KEY.length >= 32 ? null : 'DEMO_SMS_ENCRYPTION_KEY',
].filter(Boolean);

const main = () => {
  const missing = missingStagingInputs();
  const invalid = invalidStagingInputs();
  if (missing.length > 0 || invalid.length > 0) {
    process.stderr.write(`BLOCKED: missing inputs: ${missing.join(', ') || 'none'}; invalid inputs: ${invalid.join(', ') || 'none'}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('Required protected staging inputs are present.\n');
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
