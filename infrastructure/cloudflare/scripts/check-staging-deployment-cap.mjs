import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubEndpoint, githubJson } from './github-actions-api.mjs';
import { TASK2_STAGING_AUTHORIZED_AT, TASK2_STAGING_MAX_DEPLOYMENTS } from './staging-authorization-constants.mjs';
import { listWorkflowDeploymentAttempts } from './workflow-deployment-attempts.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const STAGING_WORKFLOW_PATH = '.github/workflows/deploy-staging.yml';

export const assertDeploymentCap = ({ attempts, authorizedAt, maxDeployments, run, currentJob, runAttempt }) => {
  const authorizationTime = Date.parse(authorizedAt ?? '');
  if (!Number.isFinite(authorizationTime)) throw new Error('Task 2 authorization timestamp is missing or invalid');
  if (authorizedAt !== TASK2_STAGING_AUTHORIZED_AT) throw new Error('Task 2 authorization timestamp does not match its immutable approved value');
  if (maxDeployments !== TASK2_STAGING_MAX_DEPLOYMENTS) throw new Error('Manifest maxDeployments cap does not match the approved Task 2 cap of five');
  if (!Number.isInteger(maxDeployments) || maxDeployments < 0) throw new Error('Manifest maxDeployments cap is missing or invalid');
  if (maxDeployments === 0) throw new Error('Staging deployment cap is zero');
  if (!run?.head_sha || !run?.head_branch || !Number.isSafeInteger(run.id) || !Number.isInteger(runAttempt)) {
    throw new Error('Current GitHub workflow run metadata is incomplete');
  }
  if (!Array.isArray(attempts)) throw new Error('GitHub workflow deployment-attempt history is invalid');
  for (const attempt of attempts) {
    if (!Number.isSafeInteger(attempt.runId)
      || !Number.isInteger(attempt.runAttempt)
      || attempt.runAttempt < 1
      || !Number.isFinite(attempt.startedAt)
      || !attempt.sha
      || !attempt.ref
      || !attempt.status) {
      throw new Error('GitHub workflow deployment-attempt history is incomplete');
    }
  }

  const authorizedAttempts = attempts.filter((attempt) => attempt.startedAt >= authorizationTime);
  const jobStartedAt = Date.parse(currentJob?.started_at ?? '');
  if (!Number.isFinite(jobStartedAt) || !currentJob?.head_sha || !currentJob?.head_branch) {
    throw new Error('Current protected staging deployment job metadata is missing');
  }
  const currentAttempts = authorizedAttempts.filter((attempt) =>
    attempt.runId === run.id
    && attempt.runAttempt === runAttempt
    && attempt.startedAt === jobStartedAt
    && attempt.sha === run.head_sha
    && attempt.ref === run.head_branch
    && attempt.sha === currentJob.head_sha
    && attempt.ref === currentJob.head_branch,
  );
  if (currentAttempts.length !== 1) {
    throw new Error('Current protected Task 2 deployment attempt is missing or ambiguous');
  }
  if (authorizedAttempts.length > maxDeployments) {
    throw new Error(`Staging deployment cap exceeded: ${authorizedAttempts.length} attempts found, maximum is ${maxDeployments}`);
  }
  return { attempts: authorizedAttempts.length, maxDeployments };
};

const checkCap = async ({ env = process.env, fetchImpl = fetch } = {}) => {
  const token = env.GITHUB_TOKEN;
  const repository = env.GITHUB_REPOSITORY;
  const runId = env.GITHUB_RUN_ID;
  const apiUrl = env.GITHUB_API_URL ?? 'https://api.github.com';
  if (!token || !repository || !runId) throw new Error('GitHub token, repository, and run ID are required');

  const manifest = JSON.parse(readFileSync(resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  const run = await githubJson(githubEndpoint(apiUrl, `/repos/${repository}/actions/runs/${runId}`), token, fetchImpl);
  const attempt = Number(env.GITHUB_RUN_ATTEMPT ?? '1');
  const jobsUrl = githubEndpoint(apiUrl, `/repos/${repository}/actions/runs/${runId}/attempts/${attempt}/jobs`);
  jobsUrl.searchParams.set('per_page', '100');
  const jobs = await githubJson(jobsUrl, token, fetchImpl);
  if (!Array.isArray(jobs.jobs)) throw new Error('GitHub workflow jobs response is invalid');
  const currentJobs = jobs.jobs.filter((job) =>
    job.name === env.STAGING_DEPLOY_JOB_NAME
    && job.run_id === Number(runId)
    && (job.run_attempt ?? attempt) === attempt
    && job.status === 'in_progress'
    && job.created_at,
  );
  if (currentJobs.length !== 1) throw new Error('Current protected staging workflow job metadata is missing or ambiguous');
  const attempts = await listWorkflowDeploymentAttempts({
    apiUrl,
    repository,
    token,
    workflowId: run.workflow_id,
    workflowPath: STAGING_WORKFLOW_PATH,
    jobName: env.STAGING_DEPLOY_JOB_NAME,
    authorizedAt: manifest.task2Staging?.authorizedAt,
    fetchImpl,
  });
  const result = assertDeploymentCap({
    attempts,
    authorizedAt: manifest.task2Staging?.authorizedAt,
    maxDeployments: manifest.task2Staging?.maxDeployments,
    run,
    currentJob: currentJobs[0],
    runAttempt: attempt,
  });
  process.stdout.write(`Staging deployment cap check passed (${result.attempts}/${result.maxDeployments}).\n`);
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkCap().catch((error) => {
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  });
}
