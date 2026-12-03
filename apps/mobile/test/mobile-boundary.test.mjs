import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('mobile uses the exact Expo SDK-compatible scaffold versions', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies.expo, '58.0.26');
  assert.equal(pkg.dependencies['expo-dev-client'], '58.0.21');
  assert.equal(pkg.dependencies['expo-modules-core'], '58.1.0');
  assert.equal(pkg.dependencies['react-native'], '0.88.1');
  assert.equal(pkg.dependencies.react, '19.3.1');
  assert.equal(pkg.devDependencies['@types/react'], '19.3.3');
  assert.deepEqual(Object.values(pkg.dependencies).filter((version) => version.startsWith('^') || version.startsWith('~')), []);
  assert.match(pkg.scripts['build:android:release'], /assembleRelease/);
  assert.match(pkg.scripts['build:android:release'], /lintRelease/);
  assert.doesNotMatch(pkg.scripts['build:android:release'], /\s-x\s+lint(?:Vital\w+)?/);
  assert.match(pkg.scripts['build:android:debug'], /assembleDebug/);
});

test('mobile starts on welcome and continues to native readiness with only scoped device permissions', () => {
  const app = read('App.tsx');
  const routeState = read('src/lib/navigation-state.ts');
  const moduleSource = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  const moduleTypeSurface = read('modules/djaveb-bridge/index.ts');
  const setupReadiness = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/NativeSetupReadiness.kt');
  const localeState = read('src/lib/use-mobile-locale.ts');
  const nativeLocaleStore = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/NativeSetupReadiness.kt');
  const welcomeScreen = read('src/features/onboarding/components/WelcomeScreen.tsx');
  const welcomeLanguageSelector = read('src/features/onboarding/components/WelcomeLanguageSelector.tsx');
  const simReadinessRow = read('src/features/setup/components/SimReadinessRow.tsx');
  const pluginSource = read('plugins/withSetupReadiness.cjs');
  const moduleConfig = JSON.parse(read('modules/djaveb-bridge/expo-module.config.json'));
  const appConfig = JSON.parse(read('app.json')).expo;
  const allowlist = JSON.parse(read('android-permissions-allowlist.json'));

  assert.match(app, /initialMobileRouteState/);
  assert.match(app, /WelcomeScreen/);
  assert.match(app, /DeviceSetupScreen/);
  assert.match(routeState, /route: 'welcome'/);
  assert.match(routeState, /continueToDeviceSetup/);
  assert.match(localeState, /loadMobileLocale/);
  assert.match(localeState, /persistMobileLocale/);
  assert.match(nativeLocaleStore, /fun saveLocale[\s\S]*?\.commit\(\)/);
  assert.match(welcomeScreen, /minHeight: 48/);
  assert.match(welcomeScreen, /minHeight: 56/);
  assert.match(welcomeScreen, /paddingBottom: 48/);
  assert.match(welcomeLanguageSelector, /backgroundColor: 'transparent'/);
  assert.match(welcomeLanguageSelector, /gap: 0/);
  assert.match(moduleSource, /Name\("DjavebBridge"\)/);
  assert.match(moduleSource, /Function\("ping"\)/);
  assert.match(moduleSource, /AsyncFunction\("getSetupReadiness"\)/);
  assert.ok(moduleSource.indexOf('PhonePermissionRequestDispatcher.dispatch') < moduleSource.indexOf('recordRequestHistory = { NativeSetupReadiness.markPhonePermissionRequested(context) }'));
  assert.match(moduleSource, /PERMISSION_SERVICE_UNAVAILABLE/);
  assert.match(moduleSource, /PHONE_PERMISSION_DISPATCH_FAILED/);
  assert.match(moduleTypeSurface, /globalThis\.__djavebNativeSetupReadiness/);
  assert.match(setupReadiness, /moe\.shizuku\.privileged\.api/);
  assert.match(setupReadiness, /READ_PHONE_STATE/);
  assert.doesNotMatch(setupReadiness, /phoneNumber|iccid|subscriptionId/i);
  assert.ok(setupReadiness.indexOf('if (!telephonyAvailable)') < setupReadiness.indexOf('if (!phonePermissionGranted)'));
  assert.match(simReadinessRow, /simListState === 'unsupported'[\s\S]*?s02Unsupported/);
  assert.match(simReadinessRow, /simListState !== 'unsupported'[\s\S]*?phoneStatePermission !== 'granted'/);
  assert.match(pluginSource, /moe\.shizuku\.privileged\.api/);
  assert.match(pluginSource, /rikka\.shizuku\.ShizukuProvider/);
  assert.match(pluginSource, /android\.permission\.INTERACT_ACROSS_USERS_FULL/);
  assert.deepEqual(moduleConfig.platforms, ['android']);
  assert.deepEqual(appConfig.android.permissions, [
    'android.permission.READ_PHONE_STATE',
    'android.permission.SEND_SMS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  ]);
  assert.deepEqual(appConfig.android.blockedPermissions, [
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.VIBRATE',
  ]);
  for (const blockedPermission of appConfig.android.blockedPermissions) {
    assert.ok(!allowlist.permissions.some((entry) => entry.includes(blockedPermission)));
  }
  assert.ok(appConfig.plugins.includes('expo-dev-client'));
  assert.ok(appConfig.plugins.includes('./plugins/withSetupReadiness.cjs'));
  assert.ok(allowlist.permissions.includes("uses-permission: name='android.permission.READ_PHONE_STATE'"));
  for (const permission of ['SEND_SMS', 'POST_NOTIFICATIONS', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_REMOTE_MESSAGING']) {
    assert.ok(allowlist.permissions.includes("uses-permission: name='android.permission." + permission + "'"));
  }
  assert.doesNotMatch(app, /fetch\s*\(|WebSocket|Shizuku|READ_PHONE_STATE|CALL_PHONE|AudioRecord/);
  assert.doesNotMatch(moduleSource + setupReadiness, /ACTION_CALL|CALL_PHONE|AudioRecord|AudioTrack|MediaRecorder|TelephonyManager/);
});

test('readiness recheck is disabled while any check or permission action is active', () => {
  const screen = read('src/features/setup/components/DeviceSetupScreen.tsx');
  assert.match(screen, /disabled=\{setup\.nativeCheckState === 'checking' \|\| setup\.apiReachability === 'checking' \|\| setup\.permissionActionState === 'checking' \|\| setup\.simSelectionPending\}/);
});

test('SIM radio options are disabled while a selection is pending', () => {
  const simRow = read('src/features/setup/components/SimReadinessRow.tsx');
  const hooks = read('src/features/setup/hooks.ts');
  assert.match(simRow, /accessibilityState=\{\{ selected: readiness\.selectedSimSlot === sim\.slotIndex, disabled: setup\.simSelectionPending \}\}/);
  assert.match(simRow, /disabled=\{setup\.simSelectionPending\}/);
  assert.match(hooks, /nativeRequestGuard\.run\([\s\S]*?DjavebBridge\.selectSetupSim\(slotIndex\)/);
  assert.match(hooks, /if \(!isLatest \|\| selectionFailed\) await refreshNative\(\)/);
});
