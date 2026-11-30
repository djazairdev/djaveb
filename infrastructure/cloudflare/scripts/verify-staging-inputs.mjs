import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REQUIRED_STAGING_INPUTS = [
  'CLOUDFLARE_ACCOUNT_ID',
  'STAGING_HOSTNAME',
  'STAGING_ACCESS_SERVICE_TOKEN_ID',
  'TURNSTILE_SITE_KEY',
  'CLOUDFLARE_API_TOKEN',
  'BETTER_AUTH_SECRET',
  'TURNSTILE_SECRET_KEY',
  'STAGING_ACCESS_ALLOWED_EMAIL',
  'STAGING_ACCESS_CLIENT_ID',
  'STAGING_ACCESS_CLIENT_SECRET',
];

export const missingStagingInputs = (env = process.env) => REQUIRED_STAGING_INPUTS.filter((name) =>
  typeof env[name] !== 'string' || env[name].trim().length === 0,
);

const main = () => {
  const missing = missingStagingInputs();
  if (missing.length > 0) {
    process.stderr.write(`BLOCKED: required protected staging inputs are missing: ${missing.join(', ')}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write('Required protected staging inputs are present.\n');
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
