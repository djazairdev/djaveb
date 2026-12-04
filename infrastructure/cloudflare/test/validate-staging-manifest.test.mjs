import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { configuredRoutes, validateStagingManifest } from '../scripts/validate-staging-manifest.mjs';

const rootDirectory = fileURLToPath(new URL('../../..', import.meta.url));
const manifestPath = new URL('../staging/manifest.json', import.meta.url);
const readManifest = () => JSON.parse(readFileSync(manifestPath, 'utf8'));

test('current staging manifest records scoped Task 2 authorization while D-03 remains pending', () => {
  assert.deepEqual(validateStagingManifest(readManifest(), { rootDirectory }), []);
});

test('Task 2 manifest accepts the amended cap of five and rejects a cap above five', () => {
  const manifest = readManifest();
  assert.equal(manifest.task2Staging.maxDeployments, 5);
  assert.equal(manifest.task2Staging.authorizedAt, '2026-11-27T00:00:00.000Z');
  assert.equal(manifest.task2Staging.maxEmailMessagesPerDay, 10);
  assert.equal(manifest.task2Staging.maxProviderRequests, 0);

  manifest.task2Staging.maxDeployments = 6;
  const errors = validateStagingManifest(manifest, { rootDirectory, mode: 'preflight' });

  assert.ok(errors.includes('Task 2 deployment cap must equal the approved maximum of five'));
  const schema = JSON.parse(readFileSync(new URL('../staging/manifest.schema.json', import.meta.url), 'utf8'));
  assert.equal(schema.properties.task2Staging.properties.maxDeployments.maximum, 5);
});

test('manifest validation rejects a changed valid past Task 2 authorization timestamp', () => {
  const manifest = readManifest();
  manifest.task2Staging.authorizedAt = '2026-11-26T00:00:00.000Z';

  const errors = validateStagingManifest(manifest, { rootDirectory, mode: 'preflight' });

  assert.ok(errors.includes('manifest.task2Staging.authorizedAt must equal "2026-11-27T00:00:00.000Z"'));
  assert.ok(errors.includes('Task 2 authorization timestamp must match its immutable approved value'));
});

test('required manifest fields are rejected when absent', () => {
  const manifest = readManifest();
  delete manifest.authorization;

  const errors = validateStagingManifest(manifest, { rootDirectory });
  assert.ok(errors.some((error) => error === 'manifest.authorization is required by the manifest schema'));
});

test('Wrangler route and routes config forms are both recognized', () => {
  const errors = [];
  assert.deepEqual(configuredRoutes({ route: { pattern: 'stage.example.test/*' } }, 'test-worker', errors), ['stage.example.test/*']);
  assert.deepEqual(configuredRoutes({ routes: ['stage.example.test/*'] }, 'test-worker', errors), ['stage.example.test/*']);
  assert.deepEqual(configuredRoutes({ routes: [{ pattern: 'stage.example.test/*' }] }, 'test-worker', errors), ['stage.example.test/*']);
  assert.deepEqual(errors, []);
});

test('deployment preflight accepts public ingress without treating pending D-03 as the project gate', () => {
  const manifest = readManifest();
  const errors = validateStagingManifest(manifest, { rootDirectory, mode: 'preflight' });

  assert.equal(errors.some((error) => error.includes('D-03')), false);
  assert.equal(errors.some((error) => error.includes('public staging ingress')), false);
});

test('deployment preflight records two public ingress requests and rejects extra Access config', () => {
  const manifest = readManifest();
  manifest.w06RunApiStaging.apiRequestPlan.publicIngressSmokeRequests = 1;
  assert.ok(validateStagingManifest(manifest, { rootDirectory }).some((error) => error.includes('smoke and one verification journey')));
  manifest.w06RunApiStaging.apiRequestPlan.publicIngressSmokeRequests = 2;
  manifest.deployment.accessControl = { status: 'approved' };
  assert.ok(validateStagingManifest(manifest, { rootDirectory }).some((error) => error.includes('deployment.accessControl is not allowed')));
});

test('founder Task 2 authorization remains effective while D-03 status is pending', () => {
  const manifest = readManifest();
  manifest.authorization.status = 'pending';
  manifest.deployment.enabled = true;

  const errors = validateStagingManifest(manifest, { rootDirectory });
  assert.equal(errors.some((error) => error.includes('D-03')), false);
});

test('pending resources cannot carry IDs that might be deployed accidentally', () => {
  const manifest = readManifest();
  manifest.resources.find((resource) => resource.binding === 'CALL_JOBS').resourceId = '0123456789abcdef0123456789abcdef';

  const errors = validateStagingManifest(manifest, { rootDirectory });
  assert.ok(errors.some((error) => error.includes('CALL_JOBS is planned but already has a resource ID')));
});

test('D-19 resources remain deferred from initial Task 1 deployment preflight', () => {
  const manifest = readManifest();
  manifest.authorization.status = 'approved';
  manifest.deployment.enabled = true;
  manifest.deployment.requiredResources = ['DB'];
  manifest.resources.find((resource) => resource.binding === 'DEVICE_COORDINATOR').status = 'planned';
  manifest.resources.find((resource) => resource.binding === 'CALL_JOBS').status = 'planned';
  manifest.resources.find((resource) => resource.binding === 'CALL_JOBS_DLQ').status = 'planned';

  const errors = validateStagingManifest(manifest, { rootDirectory, mode: 'preflight' });
  assert.equal(errors.includes('DEVICE_COORDINATOR is not provisioned and enabled'), false);
  assert.equal(errors.includes('CALL_JOBS is not provisioned and enabled'), false);
  assert.equal(errors.includes('CALL_JOBS_DLQ is not provisioned and enabled'), false);
});

test('a Cloudflare binding cannot be enabled without an explicit resource ID', () => {
  const manifest = readManifest();
  manifest.resources[0].status = 'enabled';
  manifest.resources[0].resourceId = null;

  const errors = validateStagingManifest(manifest, { rootDirectory, mode: 'preflight' });
  assert.ok(errors.some((error) => error.includes('enabled without an explicit resource ID')));
});

test('inference remains unavailable under the scoped Task 2 authorization', () => {
  const manifest = readManifest();
  manifest.inference.enabled = true;

  const errors = validateStagingManifest(manifest, { rootDirectory });
  assert.ok(errors.some((error) => error.includes('Inference must remain disabled outside')));
});

test('W06 manifest request cap covers every authorized deployment attempt', () => {
  const manifest = readManifest();
  manifest.w06RunApiStaging.maxApiRequestsPerAttempt = 9;

  const errors = validateStagingManifest(manifest, { rootDirectory });
  assert.ok(errors.includes('W06 maximum application requests per deployment attempt exceed the authorized total'));
});

test('deploy mode also requires protected environment credentials matching the approved account', () => {
  const manifest = readManifest();

  const errors = validateStagingManifest(manifest, {
    rootDirectory,
    mode: 'deploy',
    env: {},
  });
  assert.ok(errors.some((error) => error.includes('Protected staging environment token is missing')));
  assert.ok(errors.some((error) => error.includes('valid protected staging account ID')));
});

test('deploy-ready validation requires both protected demo SMS gateway selectors', () => {
  const manifest = readManifest();
  const errors = validateStagingManifest(manifest, {
    rootDirectory,
    mode: 'deploy-ready',
    env: {
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      STAGING_HOSTNAME: manifest.task2Staging.hostname,
      BETTER_AUTH_SECRET: 'a'.repeat(40),
      DEMO_SMS_ENCRYPTION_KEY: 'b'.repeat(40),
    },
  });

  assert.ok(errors.includes('Protected demo SMS gateway organization and device IDs are required for staging deployment'));
});
