import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDirectory = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path) => readFileSync(new URL(path, `file://${rootDirectory}/`), 'utf8');

test('W06 workflow is separately authorized, protected, serialized, and API-only', () => {
  const workflow = read('.github/workflows/deploy-w06-staging.yml');
  assert.match(workflow, /workflow_dispatch:/);
  assert.match(workflow, /GITHUB_REF.*refs\/heads\/main/s);
  assert.match(workflow, /group: deploy-staging/);
  assert.match(workflow, /environment:\s*\n\s+name: staging/);
  assert.match(workflow, /Verify protected staging inputs are present/);
  assert.match(workflow, /verify-staging-inputs\.mjs/);
  assert.match(workflow, /W06_PREFLIGHT_PHASE: preflight/);
  assert.match(workflow, /W06_PREFLIGHT_PHASE: deployment/);
  assert.match(workflow, /check-w06-staging-deployment-cap\.mjs/);
  assert.match(workflow, /smoke-w06-staging\.mjs/);
  assert.equal((workflow.match(/pnpm exec wrangler deploy/g) ?? []).length, 1);
  assert.equal((workflow.match(/wrangler d1 migrations apply/g) ?? []).length, 1);
  assert.doesNotMatch(workflow, /wrangler\.staging\.bootstrap\.generated|working-directory: apps\/dashboard|Workers AI|voice provider/i);
  assert.match(workflow, /actions: read/);
  assert.match(workflow, /contents: read/);
  assert.doesNotMatch(workflow, /deployments:\s*read/);

  const preflight = workflow.slice(workflow.indexOf('  preflight:'), workflow.indexOf('  deploy:'));
  const deploy = workflow.slice(workflow.indexOf('  deploy:'));
  const capChecker = read('infrastructure/cloudflare/scripts/check-w06-staging-deployment-cap.mjs');
  const inputCheck = deploy.indexOf('Verify protected staging inputs are present');
  const renderStep = deploy.indexOf('Render staging configs and validate deployment inputs');
  const ingressCheck = deploy.indexOf('Verify staging has no Cloudflare Access application overlay');
  const migrationStep = deploy.indexOf('Apply existing API D1 migrations');
  assert.equal((workflow.match(/W06_PREFLIGHT_PHASE: deployment/g) ?? []).length, 2);
  assert.doesNotMatch(preflight, /CLOUDFLARE_API_TOKEN|BETTER_AUTH_SECRET|TURNSTILE_SECRET_KEY/);
  assert.doesNotMatch(capChecker, /\/environments\/.*(?:secrets|variables)/);
  assert.ok(inputCheck >= 0 && inputCheck < renderStep && inputCheck < ingressCheck && inputCheck < migrationStep);
  assert.ok(deploy.indexOf('Verify existing public staging API ingress before deployment') < deploy.indexOf('Apply existing API D1 migrations'));
  assert.ok(ingressCheck > renderStep && ingressCheck < deploy.indexOf('Verify existing public staging API ingress before deployment'));
  assert.ok(deploy.indexOf('Apply existing API D1 migrations') < deploy.indexOf('Deploy the API Worker once'));
  assert.ok(deploy.indexOf('Confirm protected main immediately before migration') < deploy.indexOf('Apply existing API D1 migrations'));
  assert.ok(deploy.indexOf('Confirm protected main immediately before Worker deploy') < deploy.indexOf('Deploy the API Worker once'));
  assert.ok(deploy.indexOf('Deploy the API Worker once') < deploy.indexOf('Verify W06 API and unavailable workflow catalog'));
  assert.doesNotMatch(deploy, /Deploy dashboard Worker|bootstrap/);
  assert.doesNotMatch(deploy, /STAGING_ACCESS|ACCESS_CLIENT_ID|ACCESS_CLIENT_SECRET/);
  assert.match(deploy.slice(deploy.indexOf('Render staging configs'), deploy.indexOf('Verify staging has no Cloudflare Access')), /DEMO_SMS_ENCRYPTION_KEY/);
  assert.match(deploy.slice(deploy.indexOf('Deploy the API Worker once'), deploy.indexOf('Verify W06 API')), /DEMO_SMS_ENCRYPTION_KEY/);
});

test('W06 manifest scope is separate from Task 2 and caps total acceptance requests', () => {
  const manifest = JSON.parse(read('infrastructure/cloudflare/staging/manifest.json'));
  const w06 = manifest.w06RunApiStaging;
  assert.equal(manifest.task2Staging.maxDeployments, 5);
  assert.equal(w06.status, 'authorized');
  assert.equal(w06.githubEnvironment, 'staging');
  assert.equal(w06.maxDeployments, 3);
  assert.equal(w06.maxApiRequests, 25);
  assert.equal(w06.maxApiRequestsPerAttempt, 8);
  assert.equal(w06.maxConcurrency, 1);
  assert.ok(w06.maxDeployments * w06.maxApiRequestsPerAttempt <= w06.maxApiRequests);
});

test('W06 staging runbook records the protected environment and API-only boundary', () => {
  const readme = read('infrastructure/cloudflare/staging/README.md');
  assert.match(readme, /W06 run-API staging workflow/);
  assert.match(readme, /shares the protected `staging` environment/);
  assert.match(readme, /required reviewer/);
  assert.match(readme, /eight total/);
  assert.match(readme, /workflow creation still denies before any call authorization or dispatch/);
  assert.match(readme, /GitHub settings were verified in Firefox/);
});
