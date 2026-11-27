import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const containsBuiltFile = (directory) => readdirSync(directory, { withFileTypes: true }).some((entry) => {
  const path = resolve(directory, entry.name);
  return entry.isFile() || (entry.isDirectory() && containsBuiltFile(path));
});
const isWithinDirectory = (directory, candidate) => {
  const pathFromRoot = relative(directory, candidate);
  return pathFromRoot === '' || (pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot));
};
const realPathWithinDirectory = (directory, candidate) => {
  try {
    const actualPath = realpathSync(candidate);
    return isWithinDirectory(directory, actualPath) ? actualPath : null;
  } catch {
    return null;
  }
};

export function validateDashboardBuildConfig({ config, configPath, hostname, dashboardService, apiService }) {
  const errors = [];
  let buildRoot;
  try {
    buildRoot = realpathSync(resolve(dirname(configPath), '..'));
  } catch {
    errors.push('Built dashboard dist directory is missing or cannot be resolved');
  }
  if (buildRoot && !realPathWithinDirectory(buildRoot, configPath)) {
    errors.push('Built dashboard Wrangler config must remain inside the dist directory');
  }
  if (config.name !== dashboardService) errors.push('Built dashboard Worker name does not match staging');
  if (config.workers_dev !== false) errors.push('Built dashboard config must explicitly disable workers.dev');
  const routes = config.routes ?? [];
  if (routes.length !== 1 || routes[0]?.pattern !== hostname || routes[0]?.custom_domain !== true || 'zone_id' in (routes[0] ?? {})) {
    errors.push('Built dashboard config must retain the staging Custom Domain route');
  }
  if (config.vars?.APP_ORIGIN !== `https://${hostname}`) errors.push('Built dashboard config must retain the staging APP_ORIGIN');
  const apiBindings = (config.services ?? []).filter((binding) => binding.binding === 'API');
  if (apiBindings.length !== 1 || apiBindings[0].service !== apiService) errors.push('Built dashboard config must retain the API service binding');
  if (!config.assets?.directory) errors.push('Built dashboard config must retain its static assets directory');
  else {
    const assetsPath = buildRoot && realPathWithinDirectory(buildRoot, resolve(dirname(configPath), config.assets.directory));
    if (!assetsPath || !statSync(assetsPath).isDirectory()) {
      errors.push('Built dashboard static assets directory must exist inside dist');
    } else {
      try {
        if (!containsBuiltFile(assetsPath)) errors.push('Built dashboard static assets directory has no built files');
      } catch {
        errors.push('Built dashboard static assets directory cannot be inspected');
      }
    }
  }
  if (!config.main) errors.push('Built dashboard Worker entrypoint is missing');
  else {
    const mainPath = buildRoot && realPathWithinDirectory(buildRoot, resolve(dirname(configPath), config.main));
    if (!mainPath || !statSync(mainPath).isFile()) errors.push('Built dashboard Worker entrypoint must exist inside dist');
  }
  return errors;
}

function main() {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  const dashboard = manifest.workers.find((worker) => worker.role.startsWith('TanStack Start'));
  const api = manifest.workers.find((worker) => worker.role === 'Hono API');
  const configPath = resolve(ROOT, 'apps/dashboard/dist/server/wrangler.json');
  let config;
  try { config = JSON.parse(readFileSync(configPath, 'utf8')); }
  catch (error) { throw new Error(`Built dashboard Wrangler config is missing or invalid: ${error.message}`); }
  const errors = validateDashboardBuildConfig({
    config,
    configPath,
    hostname: manifest.task2Staging.hostname,
    dashboardService: dashboard.serviceName,
    apiService: api.serviceName,
  });
  if (errors.length) throw new Error(errors.join('\n'));
  process.stdout.write('Built dashboard config retains the staging route, origin, API binding, entrypoint, and assets.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { process.stderr.write(`BLOCKED: ${error.message}\n`); process.exitCode = 1; }
}
