import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const readJson = (path) => JSON.parse(readFileSync(resolve(appRoot, path), 'utf8'));

test('device gateway is a buildable typed package, not an independent Worker', () => {
  const project = readJson('project.json');
  const pkg = readJson('package.json');
  const source = readFileSync(resolve(appRoot, 'src/index.ts'), 'utf8');

  assert.equal(project.targets.build.options.cwd, 'apps/device-gateway');
  assert.equal(project.targets.typecheck.options.cwd, 'apps/device-gateway');
  assert.equal(project.targets.test.options.cwd, 'apps/device-gateway');
  assert.equal(pkg.name, '@djaveb/device-gateway');
  assert.equal(pkg.exports['.'].import, './dist/index.js');
  assert.match(source, /export const moduleId = 'device-gateway' as const/);
  assert.match(source, /export type ModuleId = typeof moduleId/);
  assert.equal(existsSync(resolve(appRoot, 'wrangler.jsonc')), false);
  assert.doesNotMatch(JSON.stringify(project.targets), /wrangler|deploy/i);
});
