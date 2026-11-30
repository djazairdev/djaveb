import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const rootDirectory = fileURLToPath(new URL('../../..', import.meta.url));
const read = (path) => readFileSync(new URL(path, `file://${rootDirectory}/`), 'utf8');

test('pull request CI is credential-free and checks build, typecheck, tests, and staging plan', () => {
  const workflow = read('.github/workflows/ci.yml');

  assert.match(workflow, /pull_request:/);
  assert.match(workflow, /run-many -t lint build typecheck test/);
  assert.match(workflow, /playwright install --with-deps chromium/);
  assert.match(workflow, /nx run dashboard:e2e/);
  assert.match(workflow, /validate-staging/);
  assert.doesNotMatch(workflow, /CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID|wrangler deploy/);
});

test('staging deploy is manual, gated, staging-only, and uses a protected GitHub environment', () => {
  const workflow = read('.github/workflows/deploy-staging.yml');

  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /^\s+push:/m);
  assert.match(workflow, /GITHUB_REF.*refs\/heads\/main/s);
  assert.match(workflow, /cloudflare-infrastructure:validate-staging/);
  assert.match(workflow, /environment:\s*\n\s+name: staging/);
  assert.match(workflow, /Render Task 2 staging configs and repeat full preflight/);
  assert.match(workflow, /Verify Cloudflare Access application and policies/);
  assert.match(workflow, /Enforce founder-authorized deployment-attempt cap/);
  assert.match(workflow, /Verify protected staging inputs are present/);
  assert.match(workflow, /verify-staging-inputs\.mjs/);
  assert.match(workflow, /render-staging-config\.mjs/);
  assert.match(workflow, /validate-staging-manifest\.mjs --mode deploy-ready/);
  assert.match(workflow, /actions: read/);
  assert.doesNotMatch(workflow, /deployments: read/);
  assert.match(workflow, /CLOUDFLARE_API_TOKEN/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID/);
  assert.match(workflow, /wrangler d1 migrations apply/);
  assert.equal((workflow.match(/pnpm exec wrangler deploy/g) ?? []).length, 3);
  assert.equal((workflow.match(/--secrets-file "\$secret_file"/g) ?? []).length, 2);
  assert.match(workflow, /secret_file="\$\(mktemp\)"[\s\S]*?chmod 600 "\$secret_file"[\s\S]*?trap 'rm -f "\$secret_file"' EXIT/);
  assert.doesNotMatch(workflow, /wrangler secret put/);
  assert.doesNotMatch(workflow, /nx run (?:api|dashboard):(?:migrate|deploy):staging/);
  assert.doesNotMatch(workflow, /production|deploy:production/);

  const deployJob = workflow.slice(workflow.indexOf('\n  deploy:\n'));
  const preflightJob = workflow.slice(0, workflow.indexOf('\n  deploy:\n'));
  const repeatPreflight = deployJob.indexOf('Render Task 2 staging configs and repeat full preflight');
  const capCheck = deployJob.indexOf('Enforce founder-authorized deployment-attempt cap');
  const inputCheck = deployJob.indexOf('Verify protected staging inputs are present');
  const firstCloudflareSecret = deployJob.indexOf('CLOUDFLARE_API_TOKEN:');
  const firstWrangler = deployJob.indexOf('pnpm exec wrangler');
  assert.ok(repeatPreflight >= 0 && repeatPreflight > capCheck);
  assert.ok(inputCheck > capCheck && inputCheck < repeatPreflight);
  assert.ok(capCheck >= 0 && capCheck < firstCloudflareSecret && capCheck < firstWrangler);
  assert.doesNotMatch(preflightJob, /wrangler/);
  assert.doesNotMatch(deployJob.slice(0, firstCloudflareSecret), /CLOUDFLARE_API_TOKEN/);
  assert.doesNotMatch(deployJob, /^\s{4}env:\n(?:\s{6}.*\n)*\s{6}CLOUDFLARE_/m);

  const renderStep = deployJob.slice(deployJob.indexOf('- name: Render Task 2 staging configs'), deployJob.indexOf('\n      - name:', deployJob.indexOf('- name: Render Task 2 staging configs') + 1));
  assert.ok(renderStep.indexOf('render-staging-config.mjs') < renderStep.indexOf('validate-staging-manifest.mjs --mode deploy-ready'));
  assert.match(renderStep, /BETTER_AUTH_SECRET/);
  assert.doesNotMatch(renderStep, /CLOUDFLARE_API_TOKEN/);

  const accessVerifyStep = deployJob.indexOf('- name: Verify Cloudflare Access application and policies');
  const dashboardBuildStep = deployJob.indexOf('- name: Build dashboard with approved staging Wrangler config');
  const dashboardArtifactStep = deployJob.indexOf('- name: Verify emitted dashboard Worker config and assets');
  const migrationStep = deployJob.indexOf('- name: Apply Task 2 D1 migrations');
  assert.ok(accessVerifyStep > repeatPreflight && accessVerifyStep < dashboardBuildStep);
  assert.ok(dashboardBuildStep > accessVerifyStep && dashboardBuildStep < dashboardArtifactStep);
  assert.ok(dashboardArtifactStep > dashboardBuildStep && dashboardArtifactStep < migrationStep);
  const dashboardBuildBlock = deployJob.slice(dashboardBuildStep, dashboardArtifactStep);
  assert.match(dashboardBuildBlock, /CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH=wrangler\.staging\.generated\.jsonc pnpm run build/);
  assert.match(dashboardBuildBlock, /working-directory: apps\/dashboard/);
  assert.match(deployJob.slice(dashboardArtifactStep, migrationStep), /verify-dashboard-build\.mjs/);
  const accessVerifyBlock = deployJob.slice(accessVerifyStep, migrationStep);
  assert.match(accessVerifyBlock, /verify-staging-access\.mjs/);
  assert.match(accessVerifyBlock, /STAGING_ACCESS_ALLOWED_EMAIL: \$\{\{ secrets\.STAGING_ACCESS_ALLOWED_EMAIL \}\}/);
  assert.match(accessVerifyBlock, /STAGING_ACCESS_SERVICE_TOKEN_ID: \$\{\{ vars\.STAGING_ACCESS_SERVICE_TOKEN_ID \}\}/);
  assert.match(accessVerifyBlock, /CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/);

  for (const [stepName, app, command] of [
    ['Apply Task 2 D1 migrations', 'api', /wrangler d1 migrations apply .*--config wrangler\.staging\.generated\.jsonc/],
    ['Deploy API Worker without ingress for bootstrap', 'api', /wrangler deploy --config wrangler\.staging\.bootstrap\.generated\.jsonc --secrets-file/],
    ['Deploy dashboard Worker and provision Custom Domain', 'dashboard', /wrangler deploy --config dist\/server\/wrangler\.json/],
    ['Attach API route after Dashboard Custom Domain is ready', 'api', /wrangler deploy --config wrangler\.staging\.generated\.jsonc --secrets-file/],
  ]) {
    const stepStart = deployJob.indexOf(`- name: ${stepName}`);
    assert.ok(stepStart >= 0, `${stepName} exists`);
    if (stepName.startsWith('Deploy ') || stepName.startsWith('Attach ')) {
      assert.ok(stepStart > dashboardArtifactStep, `${stepName} follows dashboard artifact verification`);
    }
    const nextStep = deployJob.indexOf('\n      - name:', stepStart + 1);
    const block = deployJob.slice(stepStart, nextStep < 0 ? undefined : nextStep);
    assert.match(block, command);
    assert.match(block, new RegExp(`working-directory: apps/${app}`));
  }
  assert.ok(deployJob.indexOf('Deploy API Worker without ingress for bootstrap') < deployJob.indexOf('Deploy dashboard Worker and provision Custom Domain'));
  assert.ok(deployJob.indexOf('Deploy dashboard Worker and provision Custom Domain') < deployJob.indexOf('Attach API route after Dashboard Custom Domain is ready'));
  assert.ok(migrationStep > accessVerifyStep);
  assert.match(deployJob, /smoke-staging\.mjs/);
});

test('D-03 Task 2 row records earlier Email Sending and Access verification with current status caveat', () => {
  const packet = read('docs/compliance/d03-test-authorization.md');
  const task2Row = packet.split('\n').find((line) => line.startsWith('| Task 2 Cloudflare staging'));
  assert.ok(task2Row);
  assert.match(task2Row, /Email Sending is enabled/);
  assert.match(task2Row, /mail DNS/);
  assert.match(task2Row, /Do not re-onboard Email Sending or change mail DNS/);
  assert.match(task2Row, /founder-restricted Access app and exact policy were read-verified/);
  assert.doesNotMatch(task2Row, /Complete Email Sending onboarding/);
});

test('Nx application targets cannot invoke remote Wrangler operations', () => {
  for (const app of ['api', 'dashboard']) {
    const project = JSON.parse(read(`apps/${app}/project.json`));
    assert.doesNotMatch(JSON.stringify(project.targets), /wrangler|migrate:staging|deploy:staging/i);
  }
});
