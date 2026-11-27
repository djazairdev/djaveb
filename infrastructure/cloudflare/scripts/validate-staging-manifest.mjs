import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadStagingEnvironment } from './staging-env.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const MANIFEST_PATH = resolve(REPO_ROOT, 'infrastructure/cloudflare/staging/manifest.json');
const WORKER_SERVICE_NAMES = ['djaveb-dashboard-staging', 'djaveb-api-staging'];
const REQUIRED_APP_ROOTS = [
  'api',
  'call-jobs',
  'dashboard',
  'device-gateway',
  'mobile',
  'voice-agent',
];
const REQUIRED_SCHEMA_FIELDS = Object.freeze({
  $root: [
    '$schema', 'schemaVersion', 'environment', 'authorization', 'task2Staging', 'deployment', 'workers',
    'futureWorkers', 'resources', 'inference', 'migrations', 'teardown',
  ],
  authorization: [
    'status', 'authorizationDocument', 'approvalEvidence', 'accountId', 'approvedAt', 'expiresAt',
    'approvedServices', 'dataScope', 'region', 'maxDeployments', 'maxProviderRequests', 'maxEmailMessages',
    'maxRuntimeMinutes', 'maxConcurrency', 'maxSpendUsd',
  ],
  task2Staging: [
    'status', 'decisionDocument', 'authorizedAt', 'hostname', 'zoneName', 'zoneId', 'accountIdSource',
    'd1DatabaseName', 'd1DatabaseId', 'emailSender', 'recipientPolicy', 'maxDeployments',
    'maxEmailMessagesPerDay', 'maxProviderRequests',
  ],
  deployment: ['enabled', 'trigger', 'githubEnvironment', 'workersDev', 'routes', 'requiredResources', 'accessControl'],
  accessControl: ['status', 'provider', 'applicationId', 'hostname'],
  worker: ['serviceName', 'role', 'entrypoint', 'entrypointPath', 'configPath', 'routeTemplate', 'route', 'status'],
  futureWorker: ['serviceName', 'implementationGate', 'status'],
  resource: ['binding', 'kind', 'name', 'workerService', 'resourceId', 'status'],
  inference: ['binding', 'provider', 'enabled', 'requestsEnabled', 'modelId', 'dataScope'],
  migrations: ['path', 'ownerTask', 'remoteApplyAllowed', 'emptyMigrationAllowed'],
  teardown: ['deletionSeparatelyAuthorized', 'runbook'],
});

const nonEmpty = (value) => typeof value === 'string' && value.trim().length > 0;
const explicitId = (value) =>
  nonEmpty(value) && value.length >= 8 && !/[<>]|placeholder|pending|todo/i.test(value);

function parseJson(path, errors) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    errors.push(`Cannot read valid JSON from ${path}: ${error.message}`);
    return null;
  }
}

function validateSchemaContract(schema, errors) {
  const contracts = [
    ['$root', schema],
    ['authorization', schema?.properties?.authorization],
    ['task2Staging', schema?.properties?.task2Staging],
    ['deployment', schema?.properties?.deployment],
    ['accessControl', schema?.properties?.deployment?.properties?.accessControl],
    ['worker', schema?.properties?.workers?.items],
    ['futureWorker', schema?.properties?.futureWorkers?.items],
    ['resource', schema?.properties?.resources?.items],
    ['inference', schema?.properties?.inference],
    ['migrations', schema?.properties?.migrations],
    ['teardown', schema?.properties?.teardown],
  ];
  for (const [name, definition] of contracts) {
    const required = definition?.required;
    if (!Array.isArray(required)) {
      errors.push(`Manifest schema is missing required fields for ${name}`);
      continue;
    }
    const expected = [...REQUIRED_SCHEMA_FIELDS[name]].sort();
    if (JSON.stringify([...required].sort()) !== JSON.stringify(expected)) {
      errors.push(`Manifest schema required fields for ${name} do not match the staging contract`);
    }
    if (!definition.properties || typeof definition.properties !== 'object') {
      errors.push(`Manifest schema properties are missing for ${name}`);
    } else {
      for (const field of required) {
        if (!(field in definition.properties)) errors.push(`Manifest schema ${name} requires undefined property ${field}`);
      }
    }
    if (definition.additionalProperties !== false) {
      errors.push(`Manifest schema must reject unknown properties for ${name}`);
    }
  }
}

function schemaTypeMatches(value, type) {
  const types = Array.isArray(type) ? type : [type];
  return types.some((candidate) => {
    if (candidate === 'null') return value === null;
    if (candidate === 'array') return Array.isArray(value);
    if (candidate === 'object') return value !== null && typeof value === 'object' && !Array.isArray(value);
    if (candidate === 'integer') return Number.isInteger(value);
    if (candidate === 'number') return typeof value === 'number' && Number.isFinite(value);
    if (candidate === 'boolean') return typeof value === 'boolean';
    if (candidate === 'string') return typeof value === 'string';
    return false;
  });
}

function validateValueAgainstSchema(value, schema, path, errors) {
  if (schema.type && !schemaTypeMatches(value, schema.type)) {
    errors.push(`${path} must have schema type ${Array.isArray(schema.type) ? schema.type.join('|') : schema.type}`);
    return;
  }
  if ('const' in schema && value !== schema.const) errors.push(`${path} must equal ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${path} must be one of the approved values`);
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) errors.push(`${path} is shorter than the schema minimum`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) errors.push(`${path} does not match the schema pattern`);
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) {
    errors.push(`${path} is below the schema minimum`);
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) errors.push(`${path} has fewer than the schema minimum items`);
    if (schema.uniqueItems && new Set(value.map((entry) => JSON.stringify(entry))).size !== value.length) {
      errors.push(`${path} must contain unique items`);
    }
    if (schema.items) value.forEach((entry, index) => validateValueAgainstSchema(entry, schema.items, `${path}[${index}]`, errors));
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const field of schema.required ?? []) {
      if (!(field in value)) errors.push(`${path}.${field} is required by the manifest schema`);
    }
    for (const [field, fieldValue] of Object.entries(value)) {
      const fieldSchema = schema.properties?.[field];
      if (!fieldSchema) {
        if (schema.additionalProperties === false) errors.push(`${path}.${field} is not allowed by the manifest schema`);
        continue;
      }
      validateValueAgainstSchema(fieldValue, fieldSchema, `${path}.${field}`, errors);
    }
  }
}

function validateManifestSchema(manifest, rootDirectory, errors) {
  const schemaPath = resolve(rootDirectory, 'infrastructure/cloudflare/staging/manifest.schema.json');
  const schema = parseJson(schemaPath, errors);
  if (!schema) return;
  validateSchemaContract(schema, errors);
  validateValueAgainstSchema(manifest, schema, 'manifest', errors);
}

function appProjectRoots(rootDirectory, errors) {
  const appsDirectory = resolve(rootDirectory, 'apps');
  try {
    const names = readdirSync(appsDirectory)
      .filter((name) => statSync(resolve(appsDirectory, name)).isDirectory())
      .sort();
    const expected = [...REQUIRED_APP_ROOTS].sort();
    if (JSON.stringify(names) !== JSON.stringify(expected)) {
      errors.push(`Expected exactly these Nx application roots: ${expected.join(', ')}`);
    }
  } catch (error) {
    errors.push(`Cannot inspect Nx application roots: ${error.message}`);
  }
}

function configuredBindings(config) {
  return {
    d1: config.d1_databases ?? [],
    emailSend: config.send_email ?? [],
    durableObjects: config.durable_objects?.bindings ?? [],
    queueProducers: config.queues?.producers ?? [],
    queueConsumers: config.queues?.consumers ?? [],
    ai: config.ai?.binding ?? null,
  };
}

export function configuredRoutes(config, serviceName, errors = []) {
  const routes = [];
  const addRoute = (value, label) => {
    const pattern = typeof value === 'string' ? value : value?.pattern;
    if (!nonEmpty(pattern)) {
      errors.push(`${serviceName} Wrangler ${label} must be a route pattern or an object with a pattern`);
      return;
    }
    routes.push(pattern);
  };

  if (config.route !== undefined) addRoute(config.route, 'route');
  if (config.routes !== undefined) {
    if (!Array.isArray(config.routes)) {
      errors.push(`${serviceName} Wrangler routes must be an array`);
    } else {
      config.routes.forEach((route, index) => addRoute(route, `routes[${index}]`));
    }
  }
  return [...new Set(routes)];
}

function checkResourceConfiguration(manifest, configs, errors, mode) {
  for (const resource of manifest.resources ?? []) {
    const worker = manifest.workers?.find((entry) => entry.serviceName === resource.workerService);
    const config = worker ? configs.get(worker.serviceName) : null;
    const bindings = config ? configuredBindings(config) : null;
    const planned = resource.status === 'planned';

    if (planned && resource.resourceId !== null) {
      errors.push(`${resource.binding} is planned but already has a resource ID`);
    }
    if (resource.status === 'enabled' && resource.kind !== 'email_send_binding' && !explicitId(resource.resourceId)) {
      errors.push(`${resource.binding} is enabled without an explicit resource ID`);
    }
    if (!worker || !bindings) {
      if (resource.status === 'enabled') {
        errors.push(`${resource.binding} has no configured owner Worker`);
      }
      continue;
    }

    let configured = false;
    if (resource.kind === 'd1') {
      const binding = bindings.d1.find((entry) => entry.binding === resource.binding);
      configured = Boolean(binding);
      if (binding && (!explicitId(binding.database_id) || binding.database_id !== resource.resourceId)) {
        errors.push(`${resource.binding} Wrangler binding must contain the approved database_id`);
      }
    } else if (resource.kind === 'email_send_binding') {
      const binding = bindings.emailSend.find((entry) => entry.name === resource.binding);
      configured = Boolean(binding);
      if (binding) {
        const senders = binding.allowed_sender_addresses;
        if ('allowed_destination_addresses' in binding || 'destination_address' in binding) {
          errors.push(`${resource.binding} must not impose an unapproved recipient restriction`);
        }
        if (!Array.isArray(senders) || senders.length !== 1 || senders[0] !== manifest.task2Staging?.emailSender || config.vars?.AUTH_EMAIL_FROM !== senders?.[0]) {
          errors.push(`${resource.binding} must allow only the Task 2 sender address`);
        }
      }
    } else if (resource.kind === 'durable_object_namespace') {
      const binding = bindings.durableObjects.find((entry) => entry.name === resource.binding);
      configured = Boolean(binding);
      if (binding && (!nonEmpty(resource.className) || binding.class_name !== resource.className)) {
        errors.push(`${resource.binding} must match its approved Durable Object class`);
      }
    } else if (resource.kind === 'queue_producer') {
      const binding = bindings.queueProducers.find((entry) => entry.binding === resource.binding);
      configured = Boolean(binding);
      if (binding && binding.queue !== resource.name) {
        errors.push(`${resource.binding} Wrangler queue name does not match the manifest`);
      }
    } else if (resource.kind === 'queue_dead_letter') {
      configured = bindings.queueConsumers.some((entry) => entry.dead_letter_queue === resource.name);
    }

    if (planned && configured) {
      errors.push(`${resource.binding} is still planned but is present in a Wrangler config`);
    }
    if (resource.status === 'enabled' && !configured && mode !== 'check') {
      errors.push(`${resource.binding} is enabled but absent from its Wrangler config`);
    }
  }
}

function checkWorkerConfigs(manifest, rootDirectory, configs, errors, mode) {
  const serviceNames = (manifest.workers ?? []).map((worker) => worker.serviceName);
  if (JSON.stringify(serviceNames) !== JSON.stringify(WORKER_SERVICE_NAMES)) {
    errors.push(`Only the dashboard and API Workers may be scaffolded in Task 0`);
  }

  for (const worker of manifest.workers ?? []) {
    const baseConfigPath = resolve(rootDirectory, worker.configPath ?? '');
    const generatedConfigPath = resolve(dirname(baseConfigPath), 'wrangler.staging.generated.jsonc');
    const configPath = ['preflight', 'deploy-ready', 'deploy'].includes(mode) && existsSync(generatedConfigPath)
      ? generatedConfigPath
      : baseConfigPath;
    const config = parseJson(configPath, errors);
    if (!config) continue;
    configs.set(worker.serviceName, config);

    if (config.name !== worker.serviceName) {
      errors.push(`${worker.serviceName} Wrangler config has a mismatched name`);
    }
    if (config.main !== worker.entrypoint) {
      errors.push(`${worker.serviceName} Wrangler main does not match the manifest`);
    }
    if (config.workers_dev !== false) {
      errors.push(`${worker.serviceName} must keep workers_dev disabled`);
    }

    const localEntryPath = resolve(rootDirectory, worker.entrypointPath ?? '');
    try {
      statSync(localEntryPath);
    } catch {
      errors.push(`${worker.serviceName} entrypoint is missing: ${worker.entrypointPath}`);
    }

    const configuredRoutePatterns = configuredRoutes(config, worker.serviceName, errors);
    const expectedRoute = worker.route ?? null;
    const hasGeneratedRoutes = configPath === generatedConfigPath;
    if ((hasGeneratedRoutes || configuredRoutePatterns.length > 0) &&
        (configuredRoutePatterns.length > 1 || (configuredRoutePatterns[0] ?? null) !== expectedRoute)) {
      errors.push(`${worker.serviceName} route(s) must exactly match its approved manifest route`);
    }
    for (const configuredRoute of configuredRoutePatterns) {
      if (!(manifest.deployment?.routes ?? []).includes(configuredRoute)) {
        errors.push(`${worker.serviceName} route is missing from the approved route list`);
      }
    }

    if (hasGeneratedRoutes && worker.serviceName === 'djaveb-dashboard-staging') {
      const customDomain = config.routes?.find((route) => route?.pattern === expectedRoute);
      if (customDomain?.custom_domain !== true || 'zone_id' in (customDomain ?? {})) {
        errors.push('Dashboard staging hostname must be configured as a Cloudflare Custom Domain');
      }
    }
    if (hasGeneratedRoutes && worker.serviceName === 'djaveb-api-staging') {
      const apiRoute = config.routes?.find((route) => route?.pattern === expectedRoute);
      if (apiRoute?.custom_domain === true || apiRoute?.zone_id !== manifest.task2Staging?.zoneId) {
        errors.push('API staging ingress must use the approved zone-scoped /api route');
      }
    }

    if (worker.routeTemplate === '${STAGING_HOSTNAME}' && worker.serviceName !== 'djaveb-dashboard-staging') {
      errors.push(`${worker.serviceName} has a mismatched route template`);
    }
    if (worker.routeTemplate === '${STAGING_HOSTNAME}/api/*' && worker.serviceName !== 'djaveb-api-staging') {
      errors.push(`${worker.serviceName} has a mismatched route template`);
    }
  }

  if (['deploy-ready', 'deploy'].includes(mode)) {
    const api = manifest.workers?.find((worker) => worker.serviceName === 'djaveb-api-staging');
    const apiConfig = api ? configs.get(api.serviceName) : null;
    const bootstrapPath = api ? resolve(dirname(resolve(rootDirectory, api.configPath)), 'wrangler.staging.bootstrap.generated.jsonc') : null;
    if (!bootstrapPath || !existsSync(bootstrapPath)) {
      errors.push('API bootstrap Wrangler config is required for the no-route first deployment');
    } else {
      const bootstrap = parseJson(bootstrapPath, errors);
      if (bootstrap) {
        if (bootstrap.name !== api?.serviceName || bootstrap.main !== api?.entrypoint || bootstrap.workers_dev !== false) {
          errors.push('API bootstrap config must match the staging API Worker and keep workers.dev disabled');
        }
        if (configuredRoutes(bootstrap, api.serviceName, errors).length > 0) {
          errors.push('API bootstrap config must not attach ingress before the dashboard Custom Domain exists');
        }
        if (JSON.stringify(bootstrap.d1_databases ?? []) !== JSON.stringify(apiConfig?.d1_databases ?? []) ||
            JSON.stringify(bootstrap.send_email ?? []) !== JSON.stringify(apiConfig?.send_email ?? []) ||
            JSON.stringify(bootstrap.secrets ?? {}) !== JSON.stringify(apiConfig?.secrets ?? {})) {
          errors.push('API bootstrap and routed config must share the same approved runtime bindings and secrets');
        }
      }
    }
  }

  const dashboard = manifest.workers?.find((worker) => worker.serviceName === 'djaveb-dashboard-staging');
  const dashboardConfig = dashboard ? configs.get(dashboard.serviceName) : null;
  const apiService = dashboardConfig?.services?.filter((service) => service.binding === 'API') ?? [];
  if (apiService.length !== 1 || apiService[0].service !== 'djaveb-api-staging') {
    errors.push('Dashboard server auth must use the named Hono API service binding');
  }

  return configs;
}

function checkLocalSafety(manifest, rootDirectory, errors, mode) {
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

function checkDeployApproval(manifest, rootDirectory, configs, errors, now) {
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
  const expectedRoutes = [approval.hostname, `${approval.hostname}/api/*`];
  if (expectedRoutes.length !== 2 || JSON.stringify([...routes].sort()) !== JSON.stringify([...expectedRoutes].sort())) {
    errors.push('Task 2 ingress must route the hostname root to the dashboard and /api/* to the API');
  }
  for (const worker of manifest.workers ?? []) {
    const expected = worker.serviceName === 'djaveb-dashboard-staging'
      ? access.hostname
      : `${access.hostname}/api/*`;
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

export function validateStagingManifest(
  manifest,
  { rootDirectory = REPO_ROOT, mode = 'check', now = Date.now(), env = process.env } = {},
) {
  const errors = [];
  validateManifestSchema(manifest, rootDirectory, errors);
  if (manifest.schemaVersion !== 1) errors.push('Unsupported staging manifest schema version');
  if (manifest.inference?.enabled !== false || manifest.inference?.requestsEnabled !== false) {
    errors.push('Inference must remain disabled outside the separately approved scope');
  }

  const configs = checkLocalSafety(manifest, rootDirectory, errors, mode);
  if (mode === 'preflight' || mode === 'deploy-ready' || mode === 'deploy') {
    checkDeployApproval(manifest, rootDirectory, configs, errors, now);
  } else if (mode !== 'check') {
    errors.push(`Unknown validation mode: ${mode}`);
  }

  if (mode === 'deploy-ready' || mode === 'deploy') {
    if (mode === 'deploy' && !nonEmpty(env.CLOUDFLARE_API_TOKEN)) errors.push('Protected staging environment token is missing');
    if (!/^[a-f0-9]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID ?? '')) {
      errors.push('A valid protected staging account ID is required');
    }
    if (!nonEmpty(env.STAGING_HOSTNAME) || env.STAGING_HOSTNAME !== manifest.task2Staging?.hostname) {
      errors.push('A protected staging hostname matching the Task 2 decision is required');
    }
    if (env.STAGING_ZONE_ID && env.STAGING_ZONE_ID !== manifest.task2Staging?.zoneId) errors.push('Protected staging zone ID conflicts with the Task 2 decision');
    if (env.STAGING_D1_DATABASE_ID && env.STAGING_D1_DATABASE_ID !== manifest.task2Staging?.d1DatabaseId) {
      errors.push('Protected staging D1 ID conflicts with the Task 2 decision');
    }
    if (!nonEmpty(env.BETTER_AUTH_SECRET) || env.BETTER_AUTH_SECRET.length < 32) {
      errors.push('The Better Auth runtime secret must be at least 32 characters');
    }
    const apiConfig = [...configs.values()].find((config) => config.name === 'djaveb-api-staging');
    const emailBinding = apiConfig?.send_email?.find((binding) => binding.name === 'EMAIL');
    if (emailBinding?.allowed_sender_addresses?.length !== 1 ||
        emailBinding.allowed_sender_addresses[0] !== manifest.task2Staging?.emailSender ||
        'allowed_destination_addresses' in (emailBinding ?? {})) {
      errors.push('Generated Email Sending binding must allow all recipients and restrict the exact sender');
    }
    if (apiConfig?.vars?.AUTH_EMAIL_FROM !== manifest.task2Staging?.emailSender || apiConfig?.vars?.AUTH_EMAIL_ALLOWED_RECIPIENTS !== '*') {
      errors.push('Generated Email Sending sender and recipient policy must match the Task 2 decision');
    }
    if (String(apiConfig?.vars?.AUTH_EMAIL_DAILY_LIMIT ?? '') !== String(manifest.task2Staging?.maxEmailMessagesPerDay)) {
      errors.push('Generated email daily limit does not match the Task 2 cap');
    }
  }

  return errors;
}

function parseMode(args) {
  const modeIndex = args.indexOf('--mode');
  return modeIndex === -1 ? 'check' : args[modeIndex + 1];
}

function main() {
  const errors = [];
  const manifest = parseJson(MANIFEST_PATH, errors);
  if (!manifest) {
    for (const error of errors) process.stderr.write(`BLOCKED: ${error}\n`);
    return 1;
  }

  const mode = parseMode(process.argv.slice(2));
  const validationErrors = validateStagingManifest(manifest, { mode, env: loadStagingEnvironment() });
  if (validationErrors.length > 0) {
    for (const error of validationErrors) process.stderr.write(`BLOCKED: ${error}\n`);
    return 1;
  }

  if (mode === 'check') {
    process.stdout.write('Staging manifest is structurally valid. Task 2 deployment readiness still requires configured external services.\n');
  } else {
    process.stdout.write('Staging deployment preflight passed. No Cloudflare request was made.\n');
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
