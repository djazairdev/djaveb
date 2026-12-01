import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const EXPECTED_APP_PROJECTS = Object.freeze([
  'api',
  'call-jobs',
  'dashboard',
  'device-gateway',
  'mobile',
  'public',
  'voice-agent',
]);

const BACKEND_PACKAGE_PROJECTS = Object.freeze(['device-gateway', 'call-jobs', 'voice-agent']);
const BUILDABLE_PROJECTS = Object.freeze(['api', 'call-jobs', 'dashboard', 'device-gateway', 'mobile', 'public', 'voice-agent']);

export function projectNamesFromNxOutput(document) {
  if (Array.isArray(document)) {
    return document.map((project) =>
      typeof project === 'string' ? project : project?.name,
    );
  }

  if (document && typeof document === 'object') {
    if (document.projectGraph?.nodes) {
      return Object.keys(document.projectGraph.nodes);
    }
    if (document.nodes && typeof document.nodes === 'object') {
      return Object.keys(document.nodes);
    }
  }

  throw new TypeError('Nx project output must be an array or project graph object');
}

export function assertNxIncludesExpectedProjects(projectNames) {
  const actual = new Set(projectNames);
  const missing = EXPECTED_APP_PROJECTS.filter((name) => !actual.has(name));
  if (missing.length > 0) {
    throw new Error(`Nx did not discover required application projects: ${missing.join(', ')}`);
  }
}

export function assertAppProjectMetadata(rootDirectory) {
  const appsDirectory = resolve(rootDirectory, 'apps');
  const appDirectories = readdirSync(appsDirectory)
    .filter((name) => statSync(resolve(appsDirectory, name)).isDirectory())
    .sort();
  assert.deepEqual(appDirectories, [...EXPECTED_APP_PROJECTS].sort());

  for (const name of EXPECTED_APP_PROJECTS) {
    const projectPath = resolve(appsDirectory, name, 'project.json');
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    assert.equal(project.name, name, `${name}/project.json name`);
    assert.equal(project.projectType, 'application', `${name}/project.json type`);
    const expectedSourceRoot = name === 'mobile' ? 'apps/mobile' : `apps/${name}/src`;
    assert.equal(project.sourceRoot, expectedSourceRoot, `${name}/project.json sourceRoot`);
    assert.ok(
      statSync(resolve(appsDirectory, name, 'README.md'), { throwIfNoEntry: false })?.isFile(),
      `${name}/README.md is required`,
    );
  }

  for (const name of BUILDABLE_PROJECTS) {
    const projectPath = resolve(appsDirectory, name, 'project.json');
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    for (const targetName of ['build', 'typecheck', 'test', 'lint']) {
      assert.ok(project.targets?.[targetName], `${name} requires an offline ${targetName} target`);
    }
    assert.ok(project.tags?.some((tag) => tag.startsWith('layer:')), `${name} requires an architectural layer tag`);
    assert.ok(project.tags?.some((tag) => tag.startsWith('domain:')), `${name} requires a domain tag`);
  }

  for (const name of BACKEND_PACKAGE_PROJECTS) {
    const projectPath = resolve(appsDirectory, name, 'project.json');
    const packagePath = resolve(appsDirectory, name, 'package.json');
    const entrypointPath = resolve(appsDirectory, name, 'src/index.ts');
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    const pkg = JSON.parse(readFileSync(packagePath, 'utf8'));
    assert.equal(pkg.private, true, `${name} must remain a private package`);
    assert.ok(pkg.exports?.['.']?.import, `${name} must export a package entrypoint`);
    assert.ok(statSync(entrypointPath, { throwIfNoEntry: false })?.isFile(), `${name} source entrypoint is required`);
    assert.equal(statSync(resolve(appsDirectory, name, 'wrangler.jsonc'), { throwIfNoEntry: false }), undefined, `${name} cannot have an independent Wrangler config`);
    assert.doesNotMatch(JSON.stringify(project.targets), /wrangler|deploy/i, `${name} must not define a deploy target`);
  }

  const mobileProject = JSON.parse(readFileSync(resolve(appsDirectory, 'mobile/project.json'), 'utf8'));
  assert.ok(mobileProject.targets?.['permissions:check'], 'mobile requires an APK permission-audit target');
  assert.doesNotMatch(JSON.stringify(mobileProject.targets), /deploy|wrangler/i, 'mobile is not a Cloudflare deployable');

  const libsDirectory = resolve(rootDirectory, 'libs');
  for (const name of readdirSync(libsDirectory).filter((entry) => statSync(resolve(libsDirectory, entry)).isDirectory())) {
    const libDirectory = resolve(libsDirectory, name);
    if (!statSync(resolve(libDirectory, 'package.json'), { throwIfNoEntry: false })?.isFile()) continue;
    const projectPath = resolve(libDirectory, 'project.json');
    assert.ok(statSync(projectPath, { throwIfNoEntry: false })?.isFile(), `libs/${name}/project.json is required`);
    const project = JSON.parse(readFileSync(projectPath, 'utf8'));
    assert.equal(project.projectType, 'library', `libs/${name}/project.json type`);
    assert.equal(project.sourceRoot, `libs/${name}/src`, `libs/${name}/project.json sourceRoot`);
    assert.ok(project.tags?.includes('type:lib'), `libs/${name} requires type:lib`);
    assert.ok(project.tags?.some((tag) => tag.startsWith('domain:')), `libs/${name} requires a domain tag`);
    assert.ok(project.tags?.some((tag) => tag.startsWith('layer:')), `libs/${name} requires a layer tag`);
    assert.ok(project.targets?.lint, `libs/${name} requires a lint target`);
  }
}

async function readProjectList() {
  const projectFile = process.argv[2];
  if (projectFile) return readFileSync(projectFile, 'utf8');

  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function main() {
  const rootDirectory = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  assertAppProjectMetadata(rootDirectory);

  const projectDocument = JSON.parse(await readProjectList());
  assertNxIncludesExpectedProjects(projectNamesFromNxOutput(projectDocument));
  process.stdout.write('Nx discovered all seven application roots with build, typecheck, and test targets; backend package and mobile boundaries are intact.\n');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
