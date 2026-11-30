import { githubEndpoint, githubJson, listGithubPages } from './github-actions-api.mjs';

const assertWorkflowRun = ({ run, workflowId, workflowPath }) => {
  if (run?.workflow_id !== workflowId
    || typeof run.path !== 'string'
    || run.path.split('@')[0] !== workflowPath
    || run.event !== 'workflow_dispatch'
    || !Number.isSafeInteger(run.id)
    || !Number.isInteger(run.run_attempt)
    || run.run_attempt < 1
    || !Number.isFinite(Date.parse(run.created_at ?? ''))
    || !Number.isFinite(Date.parse(run.updated_at ?? ''))) {
    throw new Error('GitHub workflow-attempt inventory contains an incomplete or mismatched run');
  }
};

const assertDeploymentJob = ({ job, run, attempt, jobName }) => {
  if (job?.name !== jobName
    || job.run_id !== run.id
    || (job.run_attempt !== undefined && job.run_attempt !== attempt)) {
    throw new Error('GitHub workflow deployment-job inventory is ambiguous');
  }
  if (!job.started_at) {
    if (job.status === 'queued' || job.status === 'waiting' || job.conclusion === 'skipped') return null;
    throw new Error('GitHub workflow deployment-job start time is missing');
  }
  const startedAt = Date.parse(job.started_at);
  if (!Number.isFinite(startedAt) || !job.head_sha || !job.head_branch) {
    throw new Error('GitHub workflow deployment-job metadata is incomplete');
  }
  return {
    runId: run.id,
    runAttempt: attempt,
    startedAt,
    sha: job.head_sha,
    ref: job.head_branch,
    status: job.status,
  };
};

export const listWorkflowDeploymentAttempts = async ({
  apiUrl,
  repository,
  token,
  workflowId,
  workflowPath,
  jobName,
  authorizedAt,
  fetchImpl = fetch,
  apiVersion = '2022-11-28',
}) => {
  const authorizationTime = Date.parse(authorizedAt ?? '');
  if (!Number.isSafeInteger(workflowId) || !Number.isFinite(authorizationTime) || !jobName) {
    throw new Error('Workflow deployment-attempt inputs are incomplete');
  }
  const runs = await listGithubPages({
    apiUrl,
    repository,
    token,
    pathname: `/repos/${repository}/actions/workflows/${workflowId}/runs`,
    arrayProperty: 'workflow_runs',
    params: { event: 'workflow_dispatch' },
    fetchImpl,
    apiVersion,
  });
  const attempts = [];
  for (const run of runs) {
    assertWorkflowRun({ run, workflowId, workflowPath });
    if (Date.parse(run.created_at) < authorizationTime && Date.parse(run.updated_at) < authorizationTime) continue;
    for (let runAttempt = 1; runAttempt <= run.run_attempt; runAttempt += 1) {
      const jobs = await listGithubPages({
        apiUrl,
        repository,
        token,
        pathname: `/repos/${repository}/actions/runs/${run.id}/attempts/${runAttempt}/jobs`,
        arrayProperty: 'jobs',
        fetchImpl,
        apiVersion,
      });
      const matchingJobs = jobs.filter((job) => job?.name === jobName);
      if (matchingJobs.length > 1) throw new Error('GitHub workflow deployment-job inventory is ambiguous');
      if (matchingJobs.length === 0) continue;
      const deploymentAttempt = assertDeploymentJob({ job: matchingJobs[0], run, attempt: runAttempt, jobName });
      if (deploymentAttempt && deploymentAttempt.startedAt >= authorizationTime) attempts.push(deploymentAttempt);
    }
  }
  return attempts;
};
