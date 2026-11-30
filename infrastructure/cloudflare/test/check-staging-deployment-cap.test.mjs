import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertDeploymentCap } from '../scripts/check-staging-deployment-cap.mjs';

const authorization = '2026-11-01T00:00:00.000Z';
const run = {
  id: 99,
  head_branch: 'main',
  head_sha: 'abc123',
};
const attempt = (runId, runAttempt, startedAt) => ({
  runId,
  runAttempt,
  startedAt: Date.parse(startedAt),
  ref: 'main',
  sha: 'abc123',
  status: 'completed',
});
const currentJob = { started_at: '2026-11-26T10:01:00.000Z', head_branch: 'main', head_sha: 'abc123' };

test('the first staging attempt is allowed within a cap of one', () => {
  assert.deepEqual(assertDeploymentCap({
    attempts: [attempt(99, 1, '2026-11-26T10:01:00.000Z')],
    authorizedAt: authorization,
    maxDeployments: 1,
    run,
    currentJob,
    runAttempt: 1,
  }), { attempts: 1, maxDeployments: 1 });
});

test('the second staging attempt is blocked after a cap of one', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [
      attempt(90, 1, '2026-11-26T09:00:00.000Z'),
      attempt(99, 1, '2026-11-26T10:01:00.000Z'),
    ],
    authorizedAt: authorization,
    maxDeployments: 1,
    run,
    currentJob,
    runAttempt: 1,
  }), /cap exceeded: 2 attempts found/);
});

test('a zero staging-attempt cap always blocks', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [attempt(99, 1, '2026-11-26T10:01:00.000Z')],
    authorizedAt: authorization,
    maxDeployments: 0,
    run,
    currentJob,
    runAttempt: 1,
  }), /cap is zero/);
});

test('cap check fails closed when the current Task 2 deployment job attempt is missing', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [],
    authorizedAt: authorization,
    maxDeployments: 1,
    run,
    currentJob,
    runAttempt: 1,
  }), /deployment attempt is missing/);
});
