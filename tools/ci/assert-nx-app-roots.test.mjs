import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  assertAppProjectMetadata,
  assertNxIncludesExpectedProjects,
  projectNamesFromNxOutput,
} from './assert-nx-app-roots.mjs';

const rootDirectory = fileURLToPath(new URL('../..', import.meta.url));

test('all seven planned application roots have the intended Nx maturity', () => {
  assert.doesNotThrow(() => assertAppProjectMetadata(rootDirectory));
});

test('mobile is a buildable Expo app with a gated APK audit, while backend packages remain non-deployables', () => {
  const mobile = JSON.parse(readProjectFile('apps/mobile/project.json'));
  assert.deepEqual(Object.keys(mobile.targets).sort(), ['build', 'lint', 'permissions:check', 'test', 'typecheck']);
  assert.doesNotMatch(JSON.stringify(mobile.targets), /deploy|wrangler/i);

  for (const name of ['device-gateway', 'call-jobs', 'voice-agent']) {
    const project = JSON.parse(readProjectFile(`apps/${name}/project.json`));
    const pkg = JSON.parse(readProjectFile(`apps/${name}/package.json`));
    assert.deepEqual(Object.keys(project.targets).sort(), ['build', 'lint', 'test', 'typecheck']);
    assert.equal(pkg.private, true);
    assert.equal(pkg.type, 'module');
    assert.equal(project.tags.includes('runtime:package'), true);
  }
});

function readProjectFile(path) {
  return readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
}

test('Nx project output must include all seven app roots', () => {
  const names = projectNamesFromNxOutput([
    'api',
    'call-jobs',
    'dashboard',
    'device-gateway',
    'mobile',
    'public',
    'voice-agent',
    'benchmark-harness',
  ]);
  assert.doesNotThrow(() => assertNxIncludesExpectedProjects(names));
  assert.throws(() => assertNxIncludesExpectedProjects(['dashboard']), /did not discover/);
});

test('Nx project graph JSON is supported', () => {
  const names = projectNamesFromNxOutput({
    projectGraph: { nodes: { api: {}, dashboard: {}, mobile: {} } },
  });
  assert.deepEqual(names, ['api', 'dashboard', 'mobile']);
});
