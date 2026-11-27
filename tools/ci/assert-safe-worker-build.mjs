import { readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const forbiddenArtifactName = (name) =>
  name === '.dev.vars' || name.startsWith('.dev.vars.') || name === '.env' || name.startsWith('.env.') ||
  /^wrangler\.staging\..*generated\./i.test(name);

export function assertSafeWorkerBuild(rootDirectory) {
  const root = resolve(rootDirectory);
  const violations = [];
  const visit = (directory) => {
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch (error) {
      throw new Error(`Cannot inspect Worker build output: ${error.message}`);
    }
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (forbiddenArtifactName(entry.name)) violations.push(path);
      if (entry.isDirectory()) visit(path);
      else if (entry.isSymbolicLink() && statSync(path).isDirectory()) visit(path);
    }
  };

  visit(root);
  if (violations.length > 0) {
    throw new Error(`Unsafe local configuration files found in Worker build output (${violations.length} path(s)); remove them before packaging.`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outputDirectory = process.argv[2];
  if (!outputDirectory) {
    process.stderr.write('Usage: node assert-safe-worker-build.mjs <build-output-directory>\n');
    process.exitCode = 2;
  } else {
    try {
      assertSafeWorkerBuild(outputDirectory);
      process.stdout.write('Worker build output contains no local vars or staging configs.\n');
    } catch (error) {
      process.stderr.write(`BLOCKED: ${error.message}\n`);
      process.exitCode = 1;
    }
  }
}
