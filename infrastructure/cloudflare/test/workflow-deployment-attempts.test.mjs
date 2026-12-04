import assert from 'node:assert/strict';
import { test } from 'node:test';

import { listWorkflowDeploymentAttempts } from '../scripts/workflow-deployment-attempts.mjs';

const authorizedAt = '2026-11-29T00:00:00.000Z';
const w06Path = '.github/workflows/deploy-w06-staging.yml';

const workflowRun = (id, workflowId, path, runAttempt, createdAt, updatedAt, jobsByAttempt) => ({
  id,
  workflow_id: workflowId,
  path,
  event: 'workflow_dispatch',
  run_attempt: runAttempt,
  created_at: createdAt,
  updated_at: updatedAt,
  jobsByAttempt,
});

const deploymentJob = (name, runId, startedAt, conclusion) => ({
  name,
  run_id: runId,
  status: 'completed',
  conclusion,
  started_at: startedAt,
  head_sha: `sha-${runId}`,
  head_branch: 'main',
});

const apiFor = (workflowId, runs) => {
  const requestedPaths = [];
  const fetchImpl = async (url) => {
    const pathname = new URL(url).pathname;
    requestedPaths.push(pathname);
    if (pathname.endsWith(`/actions/workflows/${workflowId}/runs`)) {
      return new Response(JSON.stringify({ total_count: runs.length, workflow_runs: runs }), { status: 200 });
    }
    const match = pathname.match(/\/actions\/runs\/(\d+)\/attempts\/(\d+)\/jobs$/);
    if (match) {
      const run = runs.find((entry) => entry.id === Number(match[1]));
      const jobs = run?.jobsByAttempt[Number(match[2])] ?? [];
      return new Response(JSON.stringify({ total_count: jobs.length, jobs }), { status: 200 });
    }
    return new Response(null, { status: 404 });
  };
  return { fetchImpl, requestedPaths };
};

test('W06 deployment-attempt inventory counts only its own workflow attempts', async () => {
  const w06Runs = [workflowRun(31, 7, w06Path, 2, '2026-11-28T12:00:00.000Z', '2026-11-30T12:00:00.000Z', {
    1: [deploymentJob('Apply W06 migration and deploy API Worker', 31, '2026-11-28T12:01:00.000Z', 'failure')],
    2: [deploymentJob('Apply W06 migration and deploy API Worker', 31, '2026-11-30T12:01:00.000Z', 'failure')],
  })];
  const w06Api = apiFor(7, w06Runs);
  const w06Attempts = await listWorkflowDeploymentAttempts({
    apiUrl: 'https://api.github.test',
    repository: 'owner/repo',
    token: 'token',
    workflowId: 7,
    workflowPath: w06Path,
    jobName: 'Apply W06 migration and deploy API Worker',
    authorizedAt,
    fetchImpl: w06Api.fetchImpl,
  });

  assert.equal(w06Attempts.length, 1);
  assert.equal(w06Attempts[0].runAttempt, 2);
  assert.equal(w06Attempts[0].status, 'completed');
  assert.ok(w06Api.requestedPaths.every((path) => !path.endsWith('/deployments')));
});

test('workflow-attempt history counts failed job starts and ignores jobs before authorization', async () => {
  const runs = [workflowRun(51, 9, w06Path, 2, '2026-11-28T12:00:00.000Z', '2026-11-30T12:00:00.000Z', {
    1: [deploymentJob('Deploy API', 51, '2026-11-28T12:01:00.000Z', 'failure')],
    2: [deploymentJob('Deploy API', 51, '2026-11-30T12:01:00.000Z', 'failure')],
  })];
  const api = apiFor(9, runs);
  const attempts = await listWorkflowDeploymentAttempts({
    apiUrl: 'https://api.github.test',
    repository: 'owner/repo',
    token: 'token',
    workflowId: 9,
    workflowPath: w06Path,
    jobName: 'Deploy API',
    authorizedAt,
    fetchImpl: api.fetchImpl,
  });

  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].runAttempt, 2);
  assert.equal(attempts[0].status, 'completed');
});
