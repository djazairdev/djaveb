import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { assertSafeWorkerBuild } from '../../../tools/ci/assert-safe-worker-build.mjs';

test('safe Worker build artifacts pass the scanner', () => {
  const root = mkdtempSync(join(tmpdir(), 'djaveb-safe-build-'));
  try {
    mkdirSync(join(root, 'client', 'assets'), { recursive: true });
    mkdirSync(join(root, 'server'), { recursive: true });
    writeFileSync(join(root, 'client', 'assets', 'app.js'), 'export default 1;');
    writeFileSync(join(root, 'server', 'index.js'), 'export default {};');
    assert.doesNotThrow(() => assertSafeWorkerBuild(root));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Worker build scanner rejects local vars and generated staging Wrangler configs by path only', () => {
  const root = mkdtempSync(join(tmpdir(), 'djaveb-unsafe-build-'));
  try {
    mkdirSync(join(root, 'server'), { recursive: true });
    writeFileSync(join(root, 'server', '.dev.vars'), 'SYNTHETIC_TEST_VALUE');
    writeFileSync(join(root, 'server', 'wrangler.staging.generated.jsonc'), '{}');
    writeFileSync(join(root, 'server', 'wrangler.staging.bootstrap.generated.jsonc'), '{}');
    assert.throws(() => assertSafeWorkerBuild(root), /Unsafe local configuration files found/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
