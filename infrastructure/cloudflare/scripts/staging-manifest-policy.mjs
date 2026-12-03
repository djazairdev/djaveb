import { readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { appProjectRoots, checkResourceConfiguration, checkWorkerConfigs } from './staging-manifest-resources.mjs';
import { nonEmpty } from './staging-manifest-schema.mjs';

export function checkLocalSafety(manifest, rootDirectory, errors, mode) {
  if (manifest.environment !== 'staging') errors.push('Only staging is allowed by this manifest');
  if (manifest.deployment?.trigger !== 'workflow_dispatch') errors.push('Staging deployment must be manual');
  if (manifest.deployment?.githubEnvironment !== 'staging') errors.push('Staging must use the protected GitHub staging environment');
  if (manifest.deployment?.workersDev !== false) errors.push('workers.dev must remain disabled');
  if (manifest.teardown?.deletionSeparatelyAuthorized !== true) errors.push('Resource deletion must require separate approval');
  if (manifest.migrations?.emptyMigrationAllowed !== false) errors.push('Empty migrations must remain disallowed');

  const configs = checkWorkerConfigs(manifest, rootDirectory, new Map(), errors, mode);
  checkResourceConfiguration(manifest, configs, errors, mode);

  const futureNames = (manifest.futureWorkers ?? []).map((worker) => worker.serviceName);
  if (!futureNames.includes('djaveb-call-jobs-staging') || !futureNames.includes('djaveb-voice-agent-staging')) {
    errors.push('D-19 call-jobs and G2 voice-agent services must remain explicitly deferred');
  }
  if ((manifest.futureWorkers ?? []).some((worker) => worker.status !== 'not_scaffolded')) {
    errors.push('Future Workers must remain metadata-only until their named gates');
  }

  appProjectRoots(rootDirectory, errors);
  return configs;
}

export function checkDeployApproval(manifest, rootDirectory, configs, errors, now) {
  const approval = manifest.task2Staging ?? {};
  if (approval.status !== 'authorized') errors.push('Task 2 staging authorization is missing');
  if (manifest.deployment?.enabled !== true) errors.push('Staging deployment is disabled in the manifest');
  const authorizedAt = Date.parse(approval.authorizedAt ?? '');
  if (!Number.isFinite(authorizedAt) || authorizedAt > now) errors.push('A valid Task 2 authorization date is required');
  if (!Number.isInteger(approval.maxDeployments) || approval.maxDeployments < 1) errors.push('A positive Task 2 deployment cap is required');
  if (!Number.isInteger(approval.maxEmailMessagesPerDay) || approval.maxEmailMessagesPerDay < 1) errors.push('A positive Task 2 daily OTP cap is required');
  if (approval.maxProviderRequests !== 0) errors.push('Task 2 must keep provider inference requests at zero');
  if (approval.recipientPolicy !== 'all') errors.push('Task 2 recipient policy must be explicit');

  const access = manifest.deployment?.accessControl ?? {};
  if (access.status !== 'approved' || !nonEmpty(access.provider) || !nonEmpty(access.applicationId) || access.hostname !== approval.hostname) {
    errors.push('A configured Cloudflare Access application covering the staging hostname is required');
  }
  const routes = manifest.deployment?.routes ?? [];
  const expectedRoutes = [
    approval.hostname,
    `${approval.hostname}/api/*`,
    approval.publicHostname,
    `${approval.publicHostname}/api/v1/demo-verification-config*`,
    `${approval.publicHostname}/api/v1/demo-verifications*`,
  ];
  if (expectedRoutes.some((route) => !nonEmpty(route))
      || JSON.stringify([...routes].sort()) !== JSON.stringify([...expectedRoutes].sort())) {
    errors.push('Staging must preserve Access-protected ingress and expose only the approved public demo OTP API paths');
  }
  for (const worker of manifest.workers ?? []) {
    const expected = worker.serviceName === 'djaveb-dashboard-staging'
      ? access.hostname
      : worker.serviceName === 'djaveb-api-staging' ? `${access.hostname}/api/*` : approval.publicHostname;
    if (worker.route !== expected) errors.push(`${worker.serviceName} must use its Task 2 same-origin route`);
  }

  const resourceBindings = new Set((manifest.resources ?? []).map((resource) => resource.binding));
  const requiredResources = manifest.deployment?.requiredResources ?? [];
  if (requiredResources.length === 0) errors.push('At least one explicitly required staging resource must be listed');
  for (const binding of requiredResources) {
    if (!resourceBindings.has(binding)) errors.push(`Required resource ${binding} is missing from the manifest`);
  }

  for (const worker of manifest.workers ?? []) {
    if (worker.status !== 'ready') errors.push(`${worker.serviceName} app entrypoint is not marked ready`);
    if (!worker.route || !routes.includes(worker.route)) errors.push(`${worker.serviceName} needs an approved route`);
  }

  for (const binding of requiredResources) {
    const resource = (manifest.resources ?? []).find((entry) => entry.binding === binding);
    if (resource && resource.status !== 'enabled') errors.push(`${resource.binding} is not provisioned and enabled`);
  }

  const enabledD1 = (manifest.resources ?? []).some((resource) => resource.kind === 'd1' && resource.status === 'enabled');
  if (enabledD1) {
    if (manifest.migrations?.remoteApplyAllowed !== true) errors.push('Remote migrations are not approved in the manifest');
    const migrationDirectory = resolve(rootDirectory, manifest.migrations?.path ?? '');
    let migrationFiles = [];
    try {
      migrationFiles = readdirSync(migrationDirectory).filter((name) => name.endsWith('.sql'));
    } catch {
      errors.push('The API migration directory does not exist yet');
    }
    if (migrationFiles.length === 0) errors.push('A real, non-empty D1 migration is required before deployment');
    for (const file of migrationFiles) {
      const path = resolve(migrationDirectory, file);
      if (statSync(path).size === 0) errors.push(`Empty migration is forbidden: ${file}`);
    }
  }

  if (manifest.inference?.enabled || manifest.inference?.requestsEnabled) {
    if (!nonEmpty(manifest.inference.modelId) || !nonEmpty(manifest.inference.dataScope)) {
      errors.push('Inference requires an approved model ID and data scope');
    }
    errors.push('Inference is outside the Task 2 staging authorization');
  }

  if (configs.size === 0) errors.push('No app Worker configs are available');
}
