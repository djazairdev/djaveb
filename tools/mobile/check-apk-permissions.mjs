import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const ALLOWLIST_PATH = resolve(REPO_ROOT, 'apps/mobile/android-permissions-allowlist.json');

function argument(name, args = process.argv.slice(2)) {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

export function findUnexpectedPermissions(permissionOutput, allowedPermissions) {
  const declaredPermissions = permissionOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^(?:uses-permission(?:-[\w-]+)?|permission):/.test(line));
  const allowed = new Set(allowedPermissions);
  return [...new Set(declaredPermissions.filter((permission) => !allowed.has(permission)))];
}

function main() {
  const apkArgument = argument('--apk');
  const aapt2Argument = argument('--aapt2');
  if (!apkArgument || !aapt2Argument) throw new Error('Usage: check-apk-permissions.mjs --apk <path> --aapt2 <path>');

  const apkPath = resolve(REPO_ROOT, apkArgument);
  const aapt2Path = resolve(REPO_ROOT, aapt2Argument);
  statSync(apkPath);
  statSync(aapt2Path);
  const allowlist = JSON.parse(readFileSync(ALLOWLIST_PATH, 'utf8'));
  const output = execFileSync(aapt2Path, ['dump', 'permissions', apkPath], { encoding: 'utf8' });
  const unexpected = findUnexpectedPermissions(output, allowlist.permissions);
  if (unexpected.length > 0) {
    throw new Error(`APK declares permissions outside the reviewed allowlist:\n${unexpected.join('\n')}`);
  }
  process.stdout.write(`APK permission declarations match the reviewed allowlist for ${allowlist.appId}.\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`Permission check failed: ${error.message}\n`);
    process.exitCode = 1;
  }
}
