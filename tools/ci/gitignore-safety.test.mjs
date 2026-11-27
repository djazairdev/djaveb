import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDirectory = fileURLToPath(new URL('../..', import.meta.url));

function isIgnored(path) {
  const result = spawnSync('git', ['check-ignore', '--no-index', '-q', path], {
    cwd: rootDirectory,
    encoding: 'utf8',
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git check-ignore failed with status ${result.status}`);
  }
  return result.status === 0;
}

test('local environment files are ignored and sanitized examples remain committable', () => {
  for (const path of ['.env', '.env.local', 'apps/api/.env.production', '.dev.vars', 'apps/api/.dev.vars.local']) {
    assert.equal(isIgnored(path), true, `${path} should be ignored`);
  }

  for (const path of ['.env.example', '.env.local.example', 'apps/api/.dev.vars.example', '.dev.vars.local.example']) {
    assert.equal(isIgnored(path), false, `${path} should remain available as a sanitized template`);
  }
});
