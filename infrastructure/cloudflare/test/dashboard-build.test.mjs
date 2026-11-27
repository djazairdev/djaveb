import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { validateDashboardBuildConfig } from '../scripts/verify-dashboard-build.mjs';

const makeBuild = () => {
  const root = mkdtempSync(join(tmpdir(), 'djaveb-dashboard-build-'));
  const server = join(root, 'dist', 'server');
  const client = join(root, 'dist', 'client');
  mkdirSync(server, { recursive: true });
  mkdirSync(client, { recursive: true });
  writeFileSync(join(server, 'index.js'), 'export default {};');
  writeFileSync(join(client, 'index.html'), '<main>Dashboard</main>');
  const configPath = join(server, 'wrangler.json');
  const config = {
    name: 'djaveb-dashboard-staging',
    main: 'index.js',
    workers_dev: false,
    routes: [{ pattern: 'staging.ksarjs.com', custom_domain: true }],
    vars: { APP_ORIGIN: 'https://staging.ksarjs.com' },
    services: [{ binding: 'API', service: 'djaveb-api-staging' }],
    assets: { directory: '../client' },
  };
  writeFileSync(configPath, JSON.stringify(config));
  return { root, config, configPath };
};

test('emitted dashboard config retains Custom Domain, origin, API binding, entrypoint, and assets', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  assert.deepEqual(validateDashboardBuildConfig({
    config: build.config,
    configPath: build.configPath,
    hostname: 'staging.ksarjs.com',
    dashboardService: 'djaveb-dashboard-staging',
    apiService: 'djaveb-api-staging',
  }), []);
});

test('emitted dashboard config rejects missing route, origin, API binding, or assets', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  const errors = validateDashboardBuildConfig({
    config: { ...build.config, routes: [], vars: {}, services: [], assets: {} },
    configPath: build.configPath,
    hostname: 'staging.ksarjs.com',
    dashboardService: 'djaveb-dashboard-staging',
    apiService: 'djaveb-api-staging',
  });
  assert.equal(errors.length, 4);
  assert.ok(errors.some((error) => error.includes('Custom Domain route')));
  assert.ok(errors.some((error) => error.includes('APP_ORIGIN')));
  assert.ok(errors.some((error) => error.includes('API service binding')));
  assert.ok(errors.some((error) => error.includes('static assets directory')));
});

test('emitted dashboard config rejects workers.dev enabled or omitted', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  for (const value of [true, undefined]) {
    const config = { ...build.config };
    if (value === undefined) delete config.workers_dev;
    else config.workers_dev = value;
    const errors = validateDashboardBuildConfig({
      config,
      configPath: build.configPath,
      hostname: 'staging.ksarjs.com',
      dashboardService: 'djaveb-dashboard-staging',
      apiService: 'djaveb-api-staging',
    });
    assert.ok(errors.some((error) => error.includes('explicitly disable workers.dev')));
  }
});

test('emitted dashboard config rejects an empty static assets directory', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  rmSync(join(build.root, 'dist', 'client', 'index.html'));
  const errors = validateDashboardBuildConfig({
    config: build.config,
    configPath: build.configPath,
    hostname: 'staging.ksarjs.com',
    dashboardService: 'djaveb-dashboard-staging',
    apiService: 'djaveb-api-staging',
  });
  assert.ok(errors.some((error) => error.includes('has no built files')));
});

test('emitted dashboard config rejects an entrypoint outside dist', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  writeFileSync(join(build.root, 'outside.js'), 'export default {};');
  const errors = validateDashboardBuildConfig({
    config: { ...build.config, main: '../../outside.js' },
    configPath: build.configPath,
    hostname: 'staging.ksarjs.com',
    dashboardService: 'djaveb-dashboard-staging',
    apiService: 'djaveb-api-staging',
  });
  assert.ok(errors.some((error) => error.includes('entrypoint must exist inside dist')));
});

test('emitted dashboard config rejects an assets directory outside dist', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  const outsideAssets = join(build.root, 'outside-assets');
  mkdirSync(outsideAssets);
  writeFileSync(join(outsideAssets, 'index.css'), 'body{}');
  const errors = validateDashboardBuildConfig({
    config: { ...build.config, assets: { directory: '../../outside-assets' } },
    configPath: build.configPath,
    hostname: 'staging.ksarjs.com',
    dashboardService: 'djaveb-dashboard-staging',
    apiService: 'djaveb-api-staging',
  });
  assert.ok(errors.some((error) => error.includes('assets directory must exist inside dist')));
});

test('emitted dashboard config rejects entrypoint and assets symlinks outside dist', (context) => {
  const build = makeBuild();
  context.after(() => rmSync(build.root, { recursive: true, force: true }));
  const outsideFile = join(build.root, 'outside.js');
  const outsideAssets = join(build.root, 'outside-assets');
  writeFileSync(outsideFile, 'export default {};');
  mkdirSync(outsideAssets);
  writeFileSync(join(outsideAssets, 'index.css'), 'body{}');
  symlinkSync(outsideFile, join(build.root, 'dist', 'server', 'outside.js'));
  symlinkSync(outsideAssets, join(build.root, 'dist', 'server', 'outside-assets'));

  const errors = validateDashboardBuildConfig({
    config: { ...build.config, main: 'outside.js', assets: { directory: 'outside-assets' } },
    configPath: build.configPath,
    hostname: 'staging.ksarjs.com',
    dashboardService: 'djaveb-dashboard-staging',
    apiService: 'djaveb-api-staging',
  });
  assert.ok(errors.some((error) => error.includes('entrypoint must exist inside dist')));
  assert.ok(errors.some((error) => error.includes('assets directory must exist inside dist')));
});
