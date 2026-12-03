import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const LOCAL_KEYS = new Set([
  'CLOUDFLARE_ACCOUNT_ID', 'BETTER_AUTH_SECRET', 'DEMO_SMS_ENCRYPTION_KEY', 'TURNSTILE_SITE_KEY',
  'TURNSTILE_SECRET_KEY', 'DEMO_SMS_GATEWAY_ORGANIZATION_ID', 'DEMO_SMS_GATEWAY_DEVICE_ID',
]);

/**
 * Load only approved staging inputs from the ignored dashboard .dev.vars file.
 * Cloudflare credentials are deliberately never copied into a generated config.
 */
export function loadStagingEnvironment({ env = process.env, root } = {}) {
  const local = {};
  const varsPath = resolve(root ?? process.cwd(), 'apps/dashboard/.dev.vars');
  if (existsSync(varsPath)) {
    for (const line of readFileSync(varsPath, 'utf8').split(/\r?\n/)) {
      const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
      if (!match || !LOCAL_KEYS.has(match[1])) continue;
      let value = match[2];
      if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
        value = value.slice(1, -1);
      }
      if (Object.hasOwn(local, match[1])) throw new Error(`Duplicate ${match[1]} in local staging vars`);
      local[match[1]] = value;
    }
  }

  for (const key of LOCAL_KEYS) {
    if (env[key] && local[key] && env[key] !== local[key]) {
      throw new Error(`${key} differs between process environment and apps/dashboard/.dev.vars`);
    }
  }
  return { ...local, ...env };
}
