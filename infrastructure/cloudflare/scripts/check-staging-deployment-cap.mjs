import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

export function assertDeploymentCap({ records, authorizedAt, maxDeployments, run }) {
  const authorizationTime = Date.parse(authorizedAt ?? '');
  const jobCreatedAt = Date.parse(run?.job_created_at ?? '');
  if (!Number.isFinite(authorizationTime)) throw new Error('Task 2 authorization timestamp is missing or invalid');
  if (!Number.isInteger(maxDeployments) || maxDeployments < 0) throw new Error('Manifest maxDeployments cap is missing or invalid');
  if (maxDeployments === 0) throw new Error('Staging deployment cap is zero');
  if (!Number.isFinite(jobCreatedAt) || !run?.head_sha || !run?.head_branch) {
    throw new Error('Current GitHub workflow run metadata is incomplete');
  }
  if (!Array.isArray(records)) throw new Error('GitHub deployment records response is invalid');

  for (const record of records) {
    if (record.environment !== 'staging') {
      throw new Error('GitHub returned a deployment outside the requested staging environment; refusing to undercount attempts');
    }
    if (!Number.isFinite(Date.parse(record.created_at ?? '')) || !record.sha || !record.ref) {
      throw new Error('A staging deployment record is incomplete; refusing to undercount attempts');
    }
  }

  const attempts = records.filter((record) => Date.parse(record.created_at) >= authorizationTime);
  const currentRefs = new Set([
    run.head_branch,
    run.head_sha,
    `refs/heads/${run.head_branch}`,
    `refs/tags/${run.head_branch}`,
  ]);
  const currentAttemptIncluded = records.some((record) =>
    Date.parse(record.created_at) >= jobCreatedAt
    && record.sha === run.head_sha
    && currentRefs.has(record.ref),
  );
  if (!currentAttemptIncluded) {
    throw new Error('Current protected staging job deployment record is missing; refusing to continue');
  }
  if (attempts.length > maxDeployments) {
    throw new Error(`Staging deployment cap exceeded: ${attempts.length} attempts found, maximum is ${maxDeployments}`);
  }
  return { attempts: attempts.length, maxDeployments };
}

async function githubJson(url, token, fetchImpl) {
  const response = await fetchImpl(url, {
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${token}`,
      'X-GitHub-Api-Version': '2022-11-28',
    },
  });
  if (!response.ok) throw new Error(`GitHub API request failed with HTTP ${response.status}`);
  return response.json();
}

function githubEndpoint(apiUrl, pathname) {
  const endpoint = new URL(apiUrl);
  endpoint.pathname = `${endpoint.pathname.replace(/\/$/, '')}${pathname}`;
  return endpoint;
}

async function listStagingDeployments({ apiUrl, repository, token, fetchImpl = fetch }) {
  const records = [];
  for (let page = 1; ; page += 1) {
    const url = githubEndpoint(apiUrl, `/repos/${repository}/deployments`);
    url.searchParams.set('environment', 'staging');
    url.searchParams.set('per_page', '100');
    url.searchParams.set('page', String(page));
    const pageRecords = await githubJson(url, token, fetchImpl);
    if (!Array.isArray(pageRecords)) throw new Error('GitHub deployments response is not an array');
    records.push(...pageRecords);
    if (pageRecords.length < 100) return records;
  }
}

async function checkCap({ env = process.env, fetchImpl = fetch } = {}) {
  const token = env.GITHUB_TOKEN;
  const repository = env.GITHUB_REPOSITORY;
  const runId = env.GITHUB_RUN_ID;
  const apiUrl = env.GITHUB_API_URL ?? 'https://api.github.com';
  if (!token || !repository || !runId) throw new Error('GitHub token, repository, and run ID are required');

  const manifest = JSON.parse(readFileSync(resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json'), 'utf8'));
  const run = await githubJson(githubEndpoint(apiUrl, `/repos/${repository}/actions/runs/${runId}`), token, fetchImpl);
  const jobsUrl = githubEndpoint(apiUrl, `/repos/${repository}/actions/runs/${runId}/jobs`);
  jobsUrl.searchParams.set('per_page', '100');
  const jobs = await githubJson(jobsUrl, token, fetchImpl);
  if (!Array.isArray(jobs.jobs)) throw new Error('GitHub workflow jobs response is invalid');
  const attempt = Number(env.GITHUB_RUN_ATTEMPT ?? '1');
  const currentJobs = jobs.jobs.filter((job) =>
    job.name === env.STAGING_DEPLOY_JOB_NAME
    && job.run_id === Number(runId)
    && (job.run_attempt ?? attempt) === attempt
    && job.status === 'in_progress'
    && job.created_at,
  );
  if (currentJobs.length !== 1) throw new Error('Current protected staging workflow job metadata is missing or ambiguous');
  run.job_created_at = currentJobs[0].created_at;
  const records = await listStagingDeployments({ apiUrl, repository, token, fetchImpl });
  const result = assertDeploymentCap({
    records,
    authorizedAt: manifest.task2Staging?.authorizedAt,
    maxDeployments: manifest.task2Staging?.maxDeployments,
    run,
  });
  process.stdout.write(`Staging deployment cap check passed (${result.attempts}/${result.maxDeployments}).\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkCap().catch((error) => {
    process.stderr.write(`BLOCKED: ${error.message}\n`);
    process.exitCode = 1;
  });
}
