import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { githubEndpoint, githubJson, listGithubPages } from './github-actions-api.mjs';
import { listWorkflowDeploymentAttempts } from './workflow-deployment-attempts.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MANIFEST_PATH = resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json');
const W06_WORKFLOW_PATH = '.github/workflows/deploy-w06-staging.yml';
const W06_DEPLOY_JOB_NAME = 'Apply W06 migration and deploy API Worker';
const assertRepository = (repository) => {
  if (typeof repository !== 'string' || !/^[^/]+\/[^/]+$/.test(repository)) {
    throw new Error('GITHUB_REPOSITORY must identify one repository');
  }
  return repository.split('/').map(encodeURIComponent).join('/');
};

const assertRun = (run, expectedAttempt, mainSha) => {
  if (typeof run?.path !== 'string'
    || run.path.split('@')[0] !== W06_WORKFLOW_PATH
    || run.event !== 'workflow_dispatch'
    || run.head_branch !== 'main'
    || !Number.isSafeInteger(run.workflow_id)
    || !Number.isSafeInteger(run.id)
    || typeof mainSha !== 'string'
    || run.head_sha !== mainSha
    || !Number.isInteger(run.run_attempt)
    || run.run_attempt !== expectedAttempt
    || !Number.isFinite(Date.parse(run.created_at ?? ''))
    || !Number.isFinite(Date.parse(run.updated_at ?? ''))
    || !Number.isFinite(Date.parse(run.run_started_at ?? ''))) {
    throw new Error('Current W06 workflow run is stale or does not match protected main');
  }
};

export const assertW06DeploymentCap = ({ attempts, maxDeployments, phase, currentJob, runId, runAttempt }) => {
  if (!Number.isInteger(maxDeployments) || maxDeployments < 1 || maxDeployments > 3) {
    throw new Error('W06 deployment cap must be an integer from one to three');
  }
  if (!Array.isArray(attempts)) throw new Error('W06 GitHub deployment-attempt history is invalid');
  for (const attempt of attempts) {
    if (!Number.isSafeInteger(attempt.runId)
      || !Number.isInteger(attempt.runAttempt)
      || attempt.runAttempt < 1
      || !Number.isFinite(attempt.startedAt)
      || !attempt.sha
      || !attempt.ref
      || !attempt.status) {
      throw new Error('W06 GitHub deployment-attempt history is incomplete or ambiguous');
    }
  }
  if (attempts.length > maxDeployments) {
    throw new Error(`W06 deployment cap exceeded: ${attempts.length} attempts found, maximum is ${maxDeployments}`);
  }
  if (phase === 'preflight') {
    if (attempts.length >= maxDeployments) throw new Error(`W06 deployment cap reached: ${attempts.length}/${maxDeployments}`);
    if (currentJob !== undefined) throw new Error('W06 preflight cannot accept deployment-job metadata');
    return { attempts: attempts.length, maxDeployments };
  }
  if (phase !== 'deployment') throw new Error('W06 deployment-cap phase is invalid');
  const jobStartedAt = Date.parse(currentJob?.started_at ?? '');
  if (!Number.isFinite(jobStartedAt)
    || !Number.isSafeInteger(runId)
    || !Number.isInteger(runAttempt)
    || runAttempt < 1
    || !currentJob?.sha
    || !currentJob?.ref) {
    throw new Error('Current protected W06 deployment job metadata is missing');
  }
  const currentAttempts = attempts.filter((attempt) =>
    attempt.runId === runId
    && attempt.runAttempt === runAttempt
    && attempt.startedAt === jobStartedAt
    && attempt.sha === currentJob.sha
    && attempt.ref === currentJob.ref,
  );
  if (currentAttempts.length !== 1) throw new Error('Current protected W06 deployment attempt is missing or ambiguous');
  return { attempts: attempts.length, maxDeployments };
};

const assertProtectedMainBranch = async ({ apiUrl, repository, token, fetchImpl }) => {
  const branch = await githubJson(
    githubEndpoint(apiUrl, `/repos/${repository}/branches/main`),
    token,
    fetchImpl,
  );
  if (branch?.name !== 'main' || branch.protected !== true) {
    throw new Error('W06 deployment requires a protected main branch');
  }
  if (typeof branch.commit?.sha !== 'string' || !branch.commit.sha) {
    throw new Error('W06 protected main commit metadata is incomplete');
  }
  return branch.commit.sha;
};

const readCurrentWorkflowRun = async ({ apiUrl, repository, runId, token, fetchImpl }) => githubJson(
  githubEndpoint(apiUrl, `/repos/${repository}/actions/runs/${encodeURIComponent(runId)}`),
  token,
  fetchImpl,
);

const readCurrentDeploymentJob = async ({ apiUrl, repository, runId, runAttempt, token, fetchImpl }) => {
  const jobs = await listGithubPages({
    apiUrl,
    repository,
    token,
    pathname: `/repos/${repository}/actions/runs/${encodeURIComponent(runId)}/attempts/${runAttempt}/jobs`,
    arrayProperty: 'jobs',
    fetchImpl,
  });
  const currentJobs = jobs.filter((job) =>
    job.name === W06_DEPLOY_JOB_NAME
    && job.run_id === Number(runId)
    && job.status === 'in_progress'
    && Number.isFinite(Date.parse(job.started_at ?? ''))
    && job.head_sha
    && job.head_branch,
  );
  if (currentJobs.length !== 1) throw new Error('Current W06 protected deployment job is missing or ambiguous');
  return { started_at: currentJobs[0].started_at, sha: currentJobs[0].head_sha, ref: currentJobs[0].head_branch };
};

export const checkW06DeploymentCap = async ({ env = process.env, fetchImpl = fetch } = {}) => {
  const token = env.GITHUB_TOKEN;
  const repository = assertRepository(env.GITHUB_REPOSITORY);
  const apiUrl = env.GITHUB_API_URL ?? 'https://api.github.com';
  const runId = env.GITHUB_RUN_ID;
  const runAttempt = Number(env.GITHUB_RUN_ATTEMPT ?? '1');
  const phase = env.W06_PREFLIGHT_PHASE;
  if (!token || !runId || !Number.isInteger(runAttempt) || runAttempt < 1) {
    throw new Error('GitHub protected-staging context is incomplete');
  }
  if (!['preflight', 'deployment'].includes(phase)) throw new Error('W06 deployment-cap phase is missing');
  const manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
  const authorization = manifest.w06RunApiStaging;
  if (authorization?.githubEnvironment !== 'staging') throw new Error('W06 environment authorization is missing');

  const run = await readCurrentWorkflowRun({ apiUrl, repository, runId, token, fetchImpl });
  const mainSha = await assertProtectedMainBranch({ apiUrl, repository, token, fetchImpl });
  assertRun(run, runAttempt, mainSha);
  const attempts = await listWorkflowDeploymentAttempts({
    apiUrl,
    repository,
    token,
    workflowId: run.workflow_id,
    workflowPath: W06_WORKFLOW_PATH,
    jobName: W06_DEPLOY_JOB_NAME,
    authorizedAt: authorization.authorizedAt,
    fetchImpl,
  });
  const currentJob = phase === 'deployment'
    ? await readCurrentDeploymentJob({
      apiUrl,
      repository,
      runId,
      runAttempt,
      token,
      fetchImpl,
    })
    : undefined;
  const result = assertW06DeploymentCap({
    attempts,
    maxDeployments: authorization.maxDeployments,
    phase,
    currentJob,
    runId: Number(runId),
    runAttempt,
  });
  process.stdout.write(`W06 protected staging preflight passed (${result.attempts}/${result.maxDeployments} attempts).\n`);
  return result;
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkW06DeploymentCap().catch((error) => {
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  });
}
