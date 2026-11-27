import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertDeploymentCap } from '../scripts/check-staging-deployment-cap.mjs';

const authorization = '2026-11-01T00:00:00.000Z';
const run = {
  job_created_at: '2026-11-26T10:00:00.000Z',
  head_branch: 'main',
  head_sha: 'abc123',
};
const record = (createdAt) => ({
  environment: 'staging',
  created_at: createdAt,
  ref: 'refs/heads/main',
  sha: 'abc123',
});

test('the first staging attempt is allowed within a cap of one', () => {
  assert.deepEqual(assertDeploymentCap({
    records: [record('2026-11-26T10:01:00.000Z')],
    authorizedAt: authorization,
    maxDeployments: 1,
    run,
  }), { attempts: 1, maxDeployments: 1 });
});

test('the second staging attempt is blocked after a cap of one', () => {
  assert.throws(() => assertDeploymentCap({
    records: [
      record('2026-11-26T09:00:00.000Z'),
      record('2026-11-26T10:01:00.000Z'),
    ],
    authorizedAt: authorization,
    maxDeployments: 1,
    run,
  }), /cap exceeded: 2 attempts found/);
});

test('a zero staging-attempt cap always blocks', () => {
  assert.throws(() => assertDeploymentCap({
    records: [record('2026-11-26T10:01:00.000Z')],
    authorizedAt: authorization,
    maxDeployments: 0,
    run,
  }), /cap is zero/);
});

test('cap check fails closed when the current environment deployment record is missing', () => {
  assert.throws(() => assertDeploymentCap({
    records: [],
    authorizedAt: authorization,
    maxDeployments: 1,
    run,
  }), /deployment record is missing/);
});
