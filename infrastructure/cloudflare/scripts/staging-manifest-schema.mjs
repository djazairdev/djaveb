import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const REQUIRED_SCHEMA_FIELDS = Object.freeze({
  $root: [
    '$schema', 'schemaVersion', 'environment', 'authorization', 'task2Staging', 'w06RunApiStaging', 'deployment', 'workers',
    'futureWorkers', 'resources', 'inference', 'migrations', 'teardown',
  ],
  authorization: [
    'status', 'authorizationDocument', 'approvalEvidence', 'accountId', 'approvedAt', 'expiresAt',
    'approvedServices', 'dataScope', 'region', 'maxDeployments', 'maxProviderRequests', 'maxEmailMessages',
    'maxRuntimeMinutes', 'maxConcurrency', 'maxSpendUsd',
  ],
  task2Staging: [
    'status', 'decisionDocument', 'authorizedAt', 'hostname', 'publicHostname', 'zoneName', 'zoneId', 'accountIdSource',
    'd1DatabaseName', 'd1DatabaseId', 'emailSender', 'recipientPolicy', 'maxDeployments',
    'maxEmailMessagesPerDay', 'maxProviderRequests',
  ],
  w06RunApiStaging: [
    'status', 'decisionDocument', 'authorizedAt', 'githubEnvironment', 'maxDeployments',
    'maxApiRequests', 'maxApiRequestsPerAttempt', 'maxConcurrency', 'apiRequestPlan',
  ],
  apiRequestPlan: ['stagingAccessSmokeRequests', 'publicConfigSmokeRequests', 'verificationFlowRequests', 'totalApiRequestsPerAttempt'],
  deployment: ['enabled', 'trigger', 'githubEnvironment', 'workersDev', 'routes', 'requiredResources', 'accessControl'],
  accessControl: ['status', 'provider', 'applicationId', 'hostname'],
  worker: ['serviceName', 'role', 'entrypoint', 'entrypointPath', 'configPath', 'routeTemplate', 'route', 'status'],
  futureWorker: ['serviceName', 'implementationGate', 'status'],
  resource: ['binding', 'kind', 'name', 'workerService', 'resourceId', 'status'],
  inference: ['binding', 'provider', 'enabled', 'requestsEnabled', 'modelId', 'dataScope'],
  migrations: ['path', 'ownerTask', 'remoteApplyAllowed', 'emptyMigrationAllowed'],
  teardown: ['deletionSeparatelyAuthorized', 'runbook'],
});

export const nonEmpty = (value) => typeof value === 'string' && value.trim().length > 0;
export const explicitId = (value) =>
  nonEmpty(value) && value.length >= 8 && !/[<>]|placeholder|pending|todo/i.test(value);

export function parseJson(path, errors) {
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
    ['w06RunApiStaging', schema?.properties?.w06RunApiStaging],
    ['apiRequestPlan', schema?.properties?.w06RunApiStaging?.properties?.apiRequestPlan],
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

export function validateManifestSchema(manifest, rootDirectory, errors) {
  const schemaPath = resolve(rootDirectory, 'infrastructure/cloudflare/staging/manifest.schema.json');
  const schema = parseJson(schemaPath, errors);
  if (!schema) return;
  validateSchemaContract(schema, errors);
  validateValueAgainstSchema(manifest, schema, 'manifest', errors);
}
export const WORKER_SERVICE_NAMES = ['djaveb-dashboard-staging', 'djaveb-api-staging', 'djaveb-public-staging'];
export const REQUIRED_APP_ROOTS = [
  'api',
  'call-jobs',
  'dashboard',
  'device-gateway',
  'mobile',
  'public',
  'voice-agent',
];
