import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('native capability report distinguishes telephony hardware from call-audio support', () => {
  const nativeCapabilities = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/NativeTelephonyCapabilities.kt');
  const nativeModule = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  const bridgeSurface = read('modules/djaveb-bridge/index.ts');

  assert.match(nativeCapabilities, /PackageManager\.FEATURE_TELEPHONY/);
  assert.match(nativeCapabilities, /hasSystemFeature\(PackageManager\.FEATURE_TELEPHONY\)/);
  assert.match(nativeCapabilities, /callAudioCompatibility: String = CALL_AUDIO_COMPATIBILITY_UNKNOWN/);
  assert.match(nativeCapabilities, /liveCallRoutingAvailable: Boolean = false/);
  assert.match(nativeModule, /AsyncFunction\("getNativeTelephonyCapabilities"\)/);
  assert.match(bridgeSurface, /callAudioCompatibility: 'unknown'/);
  assert.match(bridgeSurface, /liveCallRoutingAvailable: false/);
  assert.match(bridgeSurface, /__DEV__/);
  assert.doesNotMatch(nativeModule, /AsyncFunction\("(?:startCall|routeCall|dial|executeCall)"\)/);
  assert.doesNotMatch(bridgeSurface, /(?:startNativeCall|routeNativeCall|dialNativeCall)/);
});

test('native capability boundary contains no call, audio-capture, or Shizuku operation', () => {
  const productionNativeSource = [
    read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/NativeTelephonyCapabilities.kt'),
  ].join('\n');
  const appConfig = JSON.parse(read('app.json')).expo;

  assert.doesNotMatch(productionNativeSource, /TelephonyManager|ACTION_CALL|CALL_PHONE|READ_PHONE_STATE|AudioRecord|AudioTrack|Shizuku/);
  assert.deepEqual(appConfig.android.permissions, [
    'android.permission.READ_PHONE_STATE',
    'android.permission.SEND_SMS',
    'android.permission.POST_NOTIFICATIONS',
    'android.permission.FOREGROUND_SERVICE',
    'android.permission.FOREGROUND_SERVICE_REMOTE_MESSAGING',
  ]);
  assert.doesNotMatch(productionNativeSource, /startCall|routeCall|dial/);
});
