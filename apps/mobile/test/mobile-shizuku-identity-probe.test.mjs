import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('Shizuku identity probe allows only shell UID and keeps privileged operations out', () => {
  const policy = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuUserServiceIdentity.kt');
  const userService = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuIdentityUserService.kt');
  const probe = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuUserServiceProbe.kt');
  const outcome = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuProbeOutcome.kt');
  const argumentsFactory = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuIdentityUserServiceArguments.kt');
  const module = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  const aidl = read('modules/djaveb-bridge/android/src/main/aidl/dev/djaveb/bridge/IShizukuIdentityUserService.aidl');
  const configPlugin = read('plugins/withSetupReadiness.cjs');

  assert.match(policy, /SHELL_UID = 2000/);
  assert.match(policy, /uid == SHELL_UID/);
  assert.match(userService, /Process\.myUid\(\)/);
  assert.match(argumentsFactory, /\.tag\("djaveb_shizuku_identity_probe"\)\s*\.version\(1\)\s*\.processNameSuffix\(PROCESS_NAME_SUFFIX\)\s*\.daemon\(false\)/);
  assert.match(probe, /ShizukuIdentityUserServiceArguments\.create\(/);
  assert.match(probe, /Shizuku\.bindUserService\(arguments, request\.connection\)/);
  assert.match(probe, /Shizuku\.unbindUserService\(request\.arguments, request\.connection, true\)/);
  assert.match(outcome, /!permissionGranted/);
  assert.match(outcome, /ShizukuUserServiceIdentityPolicy\.inspect/);
  assert.match(outcome, /cleanupState != "confirmed"/);
  assert.match(aidl, /int getUserServiceUid\(\) = 1;/);
  assert.match(aidl, /void destroy\(\) = 16777114;/);
  assert.match(probe, /if \(request\.cleanupStarted\) \{\s+complete\(request, "confirmed"\)/);
  assert.match(probe, /cleanupTimeout = Runnable \{[\s\S]*?complete\(request, "failed"\)/);
  assert.doesNotMatch(probe, /unbindUserService\([\s\S]{0,140}complete\(request, "confirmed"\)/);
  assert.match(configPlugin, /withMainApplication[\s\S]*?ShizukuProvider\.disableAutomaticSuiInitialization\(\)/);
  assert.match(configPlugin, /attachBaseContext\(base: Context\)/);
  assert.match(configPlugin, /ShizukuProvider\.disableAutomaticSuiInitialization\(\)\\n    super\.attachBaseContext/);
  assert.doesNotMatch(configPlugin, /Sui\.init\(/);
  assert.match(module, /AsyncFunction\("verifyShizukuUserServiceIdentity"\)/);
  assert.match(module, /Function\("cancelShizukuUserServiceIdentityProbe"\)/);
  assert.doesNotMatch(userService + probe, /ACTION_CALL|CALL_PHONE|AudioRecord|AudioTrack|MediaRecorder|AppOpsManager|INTERACT_ACROSS_USERS|setUid|Process\.set/);
});

test('setup screen exposes a deliberate identity check and remains localized', () => {
  const screen = read('src/features/setup/components/DeviceSetupScreen.tsx');
  const probeRow = read('src/features/setup/components/ShizukuIdentityProbeRow.tsx');
  const catalog = read('../../libs/i18n/src/setup-catalog.ts');
  const hooks = read('src/features/setup/hooks.ts');
  const appConfig = JSON.parse(read('app.json')).expo;

  assert.match(screen, /<ShizukuIdentityProbeRow/);
  assert.match(probeRow, /onPress=\{\(\) => void setup\.verifyShizukuIdentity\(\)\}/);
  assert.match(probeRow, /shizukuPermission === 'granted'/);
  assert.match(hooks, /onSetupEvidenceInvalidated[\s\S]*?resetIdentityProbe\(\)/);
  assert.match(hooks, /setIdentityProbe\(null\)/);
  assert.match(probeRow, /s02IdentityExplanation/);
  assert.match(catalog, /s02RowIdentity:/);
  assert.match(catalog, /s02IdentityVerified:/);
  assert.match(catalog, /s02IdentityExplanation:/);
  assert.equal((catalog.match(/s02IdentityExplanation:/g) ?? []).length, 3);
  assert.deepEqual(appConfig.android.permissions, []);
});
