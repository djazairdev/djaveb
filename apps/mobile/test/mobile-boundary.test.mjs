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

test('mobile shell starts on the headless welcome route without product UI', () => {
  const app = read('App.tsx');
  const routeState = read('src/lib/navigation-state.ts');
  const moduleSource = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  const moduleConfig = JSON.parse(read('modules/djaveb-bridge/expo-module.config.json'));
  const appConfig = JSON.parse(read('app.json')).expo;
  const allowlist = JSON.parse(read('android-permissions-allowlist.json'));

  assert.match(app, /initialMobileRouteState\.route/);
  assert.match(app, /return null/);
  assert.doesNotMatch(app, /<SafeAreaView|<Text|<Button|DjavebBridge/);
  assert.match(routeState, /route: 'welcome'/);
  assert.match(moduleSource, /Name\("DjavebBridge"\)/);
  assert.match(moduleSource, /Function\("ping"\)/);
  assert.deepEqual(moduleConfig.platforms, ['android']);
  assert.deepEqual(appConfig.android.permissions, []);
  assert.deepEqual(appConfig.android.blockedPermissions, [
    'android.permission.READ_EXTERNAL_STORAGE',
    'android.permission.WRITE_EXTERNAL_STORAGE',
    'android.permission.VIBRATE',
  ]);
  for (const blockedPermission of appConfig.android.blockedPermissions) {
    assert.ok(!allowlist.permissions.some((entry) => entry.includes(blockedPermission)));
  }
  assert.ok(appConfig.plugins.includes('expo-dev-client'));
  assert.doesNotMatch(app, /fetch\s*\(|WebSocket|Shizuku|READ_PHONE_STATE|CALL_PHONE|AudioRecord/);
  assert.doesNotMatch(moduleSource, /android\.Manifest\.permission|AudioRecord|TelephonyManager|Shizuku|OkHttp|HttpClient/);
});
