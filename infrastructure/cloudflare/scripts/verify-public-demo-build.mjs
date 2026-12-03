import { readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export const validatePublicDemoBuild = ({ config, configPath, hostname, publicService }) => {
  const errors = [];
  let buildRoot;
  try { buildRoot = realpathSync(resolve(dirname(configPath), '..')); }
  catch { errors.push('Built public demo dist directory is missing or cannot be resolved'); }
  const within = (candidate) => {
    try {
      const actual = realpathSync(candidate);
      const pathFromRoot = relative(buildRoot, actual);
      return pathFromRoot === '' || (pathFromRoot !== '..' && !pathFromRoot.startsWith(`..${sep}`) && !isAbsolute(pathFromRoot))
        ? actual : null;
    } catch { return null; }
  };
  if (buildRoot && !within(configPath)) errors.push('Built public Wrangler config must remain inside dist');
  if (config.name !== publicService) errors.push('Built public Worker name does not match staging');
  if (config.workers_dev !== false) errors.push('Built public Worker must explicitly disable workers.dev');
  if (config.routes?.length !== 1 || config.routes[0]?.pattern !== hostname
      || config.routes[0]?.custom_domain !== true || 'zone_id' in (config.routes[0] ?? {})) {
    errors.push('Built public Worker must retain only the approved public Custom Domain');
  }
  if (config.vars?.APP_ORIGIN !== `https://${hostname}`) errors.push('Built public Worker has an incorrect app origin');
  if (!config.main || !within(resolve(dirname(configPath), config.main))
      || !statSync(resolve(dirname(configPath), config.main)).isFile()) errors.push('Built public Worker entrypoint must exist inside dist');
  if (!config.assets?.directory) errors.push('Built public Worker must retain its assets directory');
  else {
    const assetsPath = within(resolve(dirname(configPath), config.assets.directory));
    if (!assetsPath || !statSync(assetsPath).isDirectory()) errors.push('Built public assets must exist inside dist');
  }
  return errors;
};

const main = () => {
  const manifest = JSON.parse(readFileSync(resolve(ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  const worker = manifest.workers.find(({ serviceName }) => serviceName === 'djaveb-public-staging');
  const configPath = resolve(ROOT, 'apps/public/dist/server/wrangler.json');
  const config = JSON.parse(readFileSync(configPath, 'utf8'));
  const errors = validatePublicDemoBuild({ config, configPath, hostname: manifest.task2Staging.publicHostname, publicService: worker.serviceName });
  if (errors.length) throw new Error(errors.join('\n'));
  process.stdout.write('Built public Worker config retains the approved hostname, origin, entrypoint, and assets.\n');
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) {
    process.stderr.write(`BLOCKED: ${error instanceof Error ? error.message : 'Public demo build verification failed'}\n`);
    process.exitCode = 1;
  }
}
