import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { getIdentityProbeCleanupKey, getIdentityProbeStatusKey } from '../src/features/setup/identity-probe-status.ts';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('startup failure remains visible when temporary-service cleanup is uncertain', () => {
  const result = { status: 'service_start_failed', cleanup: 'failed' };
  assert.equal(
    getIdentityProbeStatusKey(result, false),
    's02IdentityServiceStartFailed',
  );
  assert.equal(getIdentityProbeCleanupKey(result.cleanup), 's02IdentityCleanupFailed');
});

test('Shizuku identity probe allows only shell UID and keeps privileged operations out', () => {
  const policy = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuUserServiceIdentity.kt');
  const userService = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuIdentityUserService.kt');
  const telecomBinderProbe = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuTelecomBinderProbe.kt');
  const probe = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuUserServiceProbe.kt');
  const preflight = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuPreflightState.kt');
  const snapshot = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuCapabilitySnapshot.kt');
  const managerVersion = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuManagerVersion.kt');
  const bridgeTypes = read('modules/djaveb-bridge/index.ts');
  const outcome = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuProbeOutcome.kt');
  const argumentsFactory = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/ShizukuIdentityUserServiceArguments.kt');
  const module = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  const aidl = read('modules/djaveb-bridge/android/src/main/aidl/dev/djaveb/bridge/IShizukuIdentityUserService.aidl');
  const configPlugin = read('plugins/withSetupReadiness.cjs');

  assert.match(policy, /SHELL_UID = 2000/);
  assert.match(policy, /uid == SHELL_UID/);
  assert.match(userService, /Process\.myUid\(\)/);
  assert.match(userService, /constructor\(context: Context\) : super\(\)/);
  assert.match(userService, /constructor\(\) : super\(\)/);
  assert.match(argumentsFactory, /\.tag\("djaveb_shizuku_identity_probe"\)\s*\.version\(1\)\s*\.processNameSuffix\(PROCESS_NAME_SUFFIX\)\s*\.daemon\(false\)/);
  assert.match(probe, /ShizukuIdentityUserServiceArguments\.create\(/);
  assert.match(probe, /Shizuku\.bindUserService\(arguments, request\.connection\)/);
  assert.match(probe, /Shizuku\.unbindUserService\(request\.arguments, request\.connection, true\)/);
  assert.match(outcome, /!permissionGranted/);
  assert.match(outcome, /ShizukuUserServiceIdentityPolicy\.inspect/);
  assert.match(outcome, /cleanupState != "confirmed"/);
  assert.match(aidl, /int getUserServiceUid\(\) = 1;/);
  assert.match(aidl, /Bundle getReadOnlyCapabilitySnapshot\(int selectedSimSlot\) = 2;/);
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
  assert.match(userService, /checkSelfPermission\(permissionName\)/);
  assert.match(userService, /CALL_AUDIO_INTERCEPTION_PERMISSION = "android\.permission\.CALL_AUDIO_INTERCEPTION"/);
  assert.match(userService, /callAudioInterceptionPermission/);
  assert.match(snapshot, /put\("callAudioInterceptionPermission", callAudioInterceptionPermission\)/);
  assert.match(snapshot, /callAudioInterceptionPermission = readState\(bundle, "callAudioInterceptionPermission", permissionStates\)/);
  assert.match(bridgeTypes, /callAudioInterceptionPermission: 'granted' \| 'denied' \| 'not_checkable'/);
  assert.match(userService, /FEATURE_TELEPHONY_CALLING/);
  assert.match(userService, /telecomManager\.isInCall/);
  assert.match(userService, /telecomManager\.callCapablePhoneAccounts/);
  assert.match(userService, /Process\.myUid\(\) == ShizukuUserServiceIdentityPolicy\.SHELL_UID/);
  assert.match(telecomBinderProbe, /Build\.VERSION\.SDK_INT != 33/);
  assert.match(telecomBinderProbe, /ApplicationInfo\.FLAG_DEBUGGABLE/);
  assert.match(telecomBinderProbe, /Process\.myUid\(\)/);
  assert.match(telecomBinderProbe, /packageManager\.getApplicationInfo\(SHELL_PACKAGE, 0\)/);
  assert.match(telecomBinderProbe, /Binder\.clearCallingIdentity\(\)/);
  assert.match(telecomBinderProbe, /Binder\.getCallingUid\(\)/);
  assert.match(telecomBinderProbe, /\.interfaceDescriptor/);
  assert.match(telecomBinderProbe, /getCallStateUsingPackage/);
  assert.doesNotMatch(telecomBinderProbe, /placeCall\(|endCall\(|ACTION_CALL|Log\./);
  assert.match(preflight, /isGranted: Boolean\?/);
  assert.match(preflight, /isAvailable: Boolean\?/);
  assert.match(preflight, /isInCall: Boolean\?/);
  assert.match(snapshot, /NOT_CHECKABLE/);
  assert.match(managerVersion, /versionName/);
  assert.match(probe, /service_start_failed/);
  assert.match(probe, /getReadOnlyCapabilitySnapshot\(selectedSimSlot\)/);
  assert.doesNotMatch(userService + probe + telecomBinderProbe, /placeCall\(|endCall\(|ACTION_CALL|AudioRecord|AudioTrack|MediaRecorder|startRecording\(|startPlayback\(|getLine1Number|getPhoneNumber|iccId|telephony\.call/);
});

test('setup screen exposes a deliberate identity check and remains localized', () => {
  const screen = read('src/features/setup/components/DeviceSetupScreen.tsx');
  const probeRow = read('src/features/setup/components/ShizukuIdentityProbeRow.tsx');
  const probeStatus = read('src/features/setup/identity-probe-status.ts');
  const report = read('src/features/setup/components/ShizukuCapabilityReport.tsx');
  const catalog = read('../../libs/i18n/src/setup-catalog.ts');
  const hooks = read('src/features/setup/hooks.ts');
  const appConfig = JSON.parse(read('app.json')).expo;

  assert.match(screen, /<ShizukuIdentityProbeRow/);
  assert.match(probeRow, /onPress=\{\(\) => void setup\.verifyShizukuIdentity\(\)\}/);
  assert.match(probeRow, /shizukuPermission === 'granted'/);
  assert.match(hooks, /onSetupEvidenceInvalidated[\s\S]*?resetIdentityProbe\(\)/);
  assert.match(hooks, /setIdentityProbe\(null\)/);
  assert.match(probeRow, /s02IdentityExplanation/);
  assert.match(probeRow, /ShizukuCapabilityReport/);
  assert.match(probeStatus, /result\?\.status === 'service_start_failed'\) return 's02IdentityServiceStartFailed'/);
  assert.match(report, /s02PreflightDisclaimer/);
  assert.match(report, /s02PermissionCallAudioInterception/);
  assert.match(report, /s02TelecomCallState/);
  assert.match(report, /s02ShizukuManagerVersion/);
  assert.match(catalog, /s02RowIdentity:/);
  assert.match(catalog, /s02IdentityVerified:/);
  assert.match(catalog, /s02IdentityExplanation:/);
  assert.equal((catalog.match(/s02IdentityExplanation:/g) ?? []).length, 3);
  for (const key of ['s02PreflightDisclaimer', 's02IdentityServiceStartFailed', 's02PermissionCallPhone', 's02PermissionCallAudioInterception', 's02TelecomCallState']) {
    assert.equal((catalog.match(new RegExp(`${key}:`, 'g')) ?? []).length, 3);
  }
  assert.deepEqual(appConfig.android.permissions, [
    'android.permission.READ_PHONE_STATE',
    'android.permission.SEND_SMS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  ]);
});
