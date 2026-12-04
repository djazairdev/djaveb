import assert from 'node:assert/strict';
import { test } from 'node:test';

import { assertDeploymentCap } from '../scripts/check-staging-deployment-cap.mjs';
import { TASK2_STAGING_AUTHORIZED_AT, TASK2_STAGING_MAX_DEPLOYMENTS } from '../scripts/staging-authorization-constants.mjs';

const authorization = TASK2_STAGING_AUTHORIZED_AT;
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
const currentJob = { started_at: '2026-12-04T10:01:00.000Z', head_branch: 'main', head_sha: 'abc123' };

test('the first staging attempt is allowed within the approved Task 2 cap', () => {
  assert.deepEqual(assertDeploymentCap({
    attempts: [attempt(99, 1, currentJob.started_at)],
    authorizedAt: authorization,
    maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS,
    run,
    currentJob,
    runAttempt: 1,
  }), { attempts: 1, maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS });
});

test('a deployment count above the approved cap is rejected', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [
      ...['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02']
        .map((date, index) => attempt(index + 1, 1, `${date}T10:00:00.000Z`)),
      attempt(99, 1, currentJob.started_at),
    ],
    authorizedAt: authorization,
    maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS,
    run,
    currentJob,
    runAttempt: 1,
  }), /cap exceeded: 6 attempts found, maximum is 5/);
});

test('a cap that differs from the approved maximum is rejected', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [attempt(99, 1, currentJob.started_at)],
    authorizedAt: authorization,
    maxDeployments: 4,
    run,
    currentJob,
    runAttempt: 1,
  }), /cap does not match the approved Task 2 cap of five/);
});

test('a changed valid past authorization timestamp cannot reset the direct cap counter', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [attempt(99, 1, currentJob.started_at)],
    authorizedAt: '2026-11-26T00:00:00.000Z',
    maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS,
    run,
    currentJob,
    runAttempt: 1,
  }), /immutable approved value/);
});

test('cap check fails closed when the current Task 2 deployment job attempt is missing', () => {
  assert.throws(() => assertDeploymentCap({
    attempts: [],
    authorizedAt: authorization,
    maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS,
    run,
    currentJob,
    runAttempt: 1,
  }), /deployment attempt is missing/);
});

test('four previous Task 2 starts plus the current start fit the approved cap of five', () => {
  const previousAttempts = [1, 2, 3, 4].map((runId) => attempt(
    runId,
    1,
    ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01'][runId - 1] + 'T10:00:00.000Z',
  ));

  assert.deepEqual(assertDeploymentCap({
    attempts: [...previousAttempts, attempt(99, 1, currentJob.started_at)],
    authorizedAt: authorization,
    maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS,
    run,
    currentJob,
    runAttempt: 1,
  }), { attempts: 5, maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS });
});

test('five previous Task 2 starts plus the current start exceed the approved cap of five', () => {
  const previousAttempts = [1, 2, 3, 4, 5].map((runId) => attempt(
    runId,
    1,
    ['2026-11-28', '2026-11-29', '2026-11-30', '2026-12-01', '2026-12-02'][runId - 1] + 'T10:00:00.000Z',
  ));

  assert.throws(() => assertDeploymentCap({
    attempts: [...previousAttempts, attempt(99, 1, currentJob.started_at)],
    authorizedAt: authorization,
    maxDeployments: TASK2_STAGING_MAX_DEPLOYMENTS,
    run,
    currentJob,
    runAttempt: 1,
  }), /cap exceeded: 6 attempts found, maximum is 5/);
});
