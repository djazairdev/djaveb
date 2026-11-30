import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  assertW06DeploymentCap,
  checkW06DeploymentCap,
} from '../scripts/check-w06-staging-deployment-cap.mjs';

const mainRef = 'main';
const attempt = (runId, runAttempt, startedAt = '2026-11-29T00:30:00.000Z', status = 'completed') => ({
  runId,
  runAttempt,
  startedAt: Date.parse(startedAt),
  sha: 'abc123',
  ref: mainRef,
  status,
});

const githubFixture = ({ phase = 'preflight', history = [], currentJob } = {}) => {
  const paths = [];
  const now = '2026-11-30T10:00:00.000Z';
  const currentRun = {
    id: 5,
    workflow_id: 7,
    path: '.github/workflows/deploy-w06-staging.yml',
    event: 'workflow_dispatch',
    head_branch: 'main',
    head_sha: 'abc123',
    run_attempt: 1,
    created_at: now,
    updated_at: now,
    run_started_at: now,
  };
  const runs = [...history];
  if (phase === 'deployment') runs.push(currentRun);
  const fetchImpl = async (url, options) => {
    const parsed = new URL(url);
    paths.push({ pathname: parsed.pathname, options });
    const payload = parsed.pathname.endsWith('/branches/main') ? { name: 'main', protected: true, commit: { sha: 'abc123' } }
      : parsed.pathname.endsWith('/actions/runs/5') ? currentRun
        : parsed.pathname.endsWith('/actions/workflows/7/runs') ? { total_count: runs.length, workflow_runs: runs }
          : parsed.pathname.endsWith('/actions/runs/5/attempts/1/jobs') ? { total_count: currentJob ? 1 : 0, jobs: currentJob ? [currentJob] : [] }
            : history.flatMap((run) => Array.from({ length: run.run_attempt }, (_, index) => ({ run, runAttempt: index + 1 })))
              .reduce((result, entry) => {
                if (parsed.pathname.endsWith(`/actions/runs/${entry.run.id}/attempts/${entry.runAttempt}/jobs`)) {
                  result.value = entry.run.jobsByAttempt?.[entry.runAttempt] ?? [];
                }
                return result;
              }, { value: undefined }).value;
    if (payload === undefined) return new Response(null, { status: 404 });
    const responsePayload = Array.isArray(payload) && !payload.length ? { total_count: 0, jobs: [] } : payload;
    return new Response(JSON.stringify(responsePayload), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  const env = {
    GITHUB_TOKEN: 'test-token',
    GITHUB_REPOSITORY: 'owner/repository',
    GITHUB_RUN_ID: '5',
    GITHUB_RUN_ATTEMPT: '1',
    GITHUB_API_URL: 'https://api.github.test',
    W06_PREFLIGHT_PHASE: phase,
  };
  return { env, fetchImpl, paths };
};

const run = (id, { runAttempt = 1, path = '.github/workflows/deploy-w06-staging.yml', workflowId = 7, createdAt = '2026-11-29T00:00:00.000Z', updatedAt = '2026-11-29T00:40:00.000Z', jobsByAttempt = {} } = {}) => ({
  id,
  workflow_id: workflowId,
  path,
  event: 'workflow_dispatch',
  head_branch: 'main',
  head_sha: 'abc123',
  run_attempt: runAttempt,
  created_at: createdAt,
  updated_at: updatedAt,
  jobsByAttempt,
});

const deploymentJob = (runId, startedAt, status = 'completed') => ({
  name: 'Apply W06 migration and deploy API Worker',
  run_id: runId,
  status,
  started_at: startedAt,
  head_sha: 'abc123',
  head_branch: 'main',
});

test('W06 cap counts failed and retried W06 deployment-job starts independently of shared-environment runs', () => {
  const attempts = [attempt(2, 1, undefined, 'failure'), attempt(2, 2, undefined, 'success')];
  assert.deepEqual(assertW06DeploymentCap({ attempts, maxDeployments: 3, phase: 'preflight' }), { attempts: 2, maxDeployments: 3 });
  assert.throws(() => assertW06DeploymentCap({
    attempts: [...attempts, attempt(3, 1)], maxDeployments: 3, phase: 'preflight',
  }), /cap reached: 3\/3/);
  assert.throws(() => assertW06DeploymentCap({
    attempts: [...attempts, attempt(3, 1), attempt(4, 1)], maxDeployments: 3, phase: 'preflight',
  }), /cap exceeded: 4 attempts found/);
});

test('W06 cap fails closed for incomplete history, invalid cap, and ambiguous current attempt', () => {
  assert.throws(() => assertW06DeploymentCap({ attempts: [{ runId: 1 }], maxDeployments: 3, phase: 'preflight' }), /history is incomplete/);
  assert.throws(() => assertW06DeploymentCap({ attempts: [], maxDeployments: 4, phase: 'preflight' }), /integer from one to three/);
  const currentJob = { started_at: '2026-11-30T10:00:00.000Z', sha: 'abc123', ref: 'main' };
  assert.throws(() => assertW06DeploymentCap({
    attempts: [], maxDeployments: 3, phase: 'deployment', currentJob, runId: 5, runAttempt: 1,
  }), /attempt is missing or ambiguous/);
  assert.throws(() => assertW06DeploymentCap({
    attempts: [attempt(5, 1), attempt(5, 1)], maxDeployments: 3, phase: 'deployment', currentJob, runId: 5, runAttempt: 1,
  }), /attempt is missing or ambiguous/);
});

test('W06 GitHub check uses Actions API history and counts only W06 workflow job attempts', async () => {
  const failedRun = run(4, {
    jobsByAttempt: { 1: [deploymentJob(4, '2026-11-29T00:30:00.000Z', 'failure')] },
  });
  const preflight = githubFixture({ history: [failedRun] });
  assert.deepEqual(await checkW06DeploymentCap({ env: preflight.env, fetchImpl: preflight.fetchImpl }), { attempts: 1, maxDeployments: 3 });
  assert.ok(preflight.paths.some(({ pathname }) => pathname.endsWith('/actions/workflows/7/runs')));
  assert.ok(preflight.paths.every(({ options }) => options.headers.Authorization === 'Bearer test-token'));
  assert.ok(preflight.paths.every(({ pathname }) => !pathname.endsWith('/deployments')));
  assert.ok(preflight.paths.every(({ pathname }) => !pathname.includes('/environments/')));

  const now = '2026-11-30T10:00:00.000Z';
  const currentJob = deploymentJob(5, now, 'in_progress');
  const deploymentCheck = githubFixture({ phase: 'deployment', currentJob });
  assert.deepEqual(await checkW06DeploymentCap({ env: deploymentCheck.env, fetchImpl: deploymentCheck.fetchImpl }), { attempts: 1, maxDeployments: 3 });
  assert.ok(deploymentCheck.paths.some(({ pathname }) => pathname.endsWith('/actions/runs/5/attempts/1/jobs')));
});

test('W06 GitHub preflight fails closed when main is not protected', async () => {
  const fixture = githubFixture();
  await assert.rejects(checkW06DeploymentCap({
    env: fixture.env,
    fetchImpl: async (url, options) => {
      if (new URL(url).pathname.endsWith('/branches/main')) return new Response(JSON.stringify({ name: 'main', protected: false }));
      return fixture.fetchImpl(url, options);
    },
  }), /requires a protected main branch/);
});

test('W06 preflight rejects stale workflow SHAs before approval and again in the deploy job', async () => {
  for (const phase of ['preflight', 'deployment']) {
    const now = '2026-11-30T10:00:00.000Z';
    const fixture = githubFixture({ phase, currentJob: deploymentJob(5, now, 'in_progress') });
    await assert.rejects(checkW06DeploymentCap({
      env: fixture.env,
      fetchImpl: async (url, options) => {
        if (new URL(url).pathname.endsWith('/branches/main')) {
          return new Response(JSON.stringify({ name: 'main', protected: true, commit: { sha: 'newer-main-sha' } }));
        }
        return fixture.fetchImpl(url, options);
      },
    }), /workflow run is stale/);
  }
});
