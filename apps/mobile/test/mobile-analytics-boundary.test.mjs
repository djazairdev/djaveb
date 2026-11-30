import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('mobile analytics is local, debug inspectable, and has no network or console path', () => {
  const adapter = read('src/lib/analytics.ts');
  const bridge = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  assert.match(adapter, /createLocalAnalyticsSink/);
  assert.match(adapter, /globalThis\.__djavebAnalytics/);
  assert.match(adapter, /recordConcurrently/);
  assert.match(adapter, /verifyExpiryAfterNativeRead/);
  assert.match(adapter, /if \(__DEV__\)/);
  assert.doesNotMatch(adapter, /fetch\s*\(|WebSocket|XMLHttpRequest|console\./);
  assert.doesNotMatch(bridge, /fetch\s*\(|WebSocket|OkHttp|HttpClient/);
});

test('native analytics storage is app private and asynchronous', () => {
  const nativeStore = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/AnalyticsPreferenceStore.kt');
  const bridge = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  assert.match(nativeStore, /Context\.MODE_PRIVATE/);
  assert.match(nativeStore, /\.commit\(\)/);
  assert.match(bridge, /AsyncFunction\("getAnalyticsInstallationId"\)/);
  assert.match(bridge, /AsyncFunction\("readAnalyticsQueueState"\)/);
  assert.match(bridge, /AsyncFunction\("appendAnalyticsEvent"\)/);
  assert.match(nativeStore, /fun appendEvent\(/);
  assert.match(nativeStore, /synchronized\(preferences\)/);
  assert.match(nativeStore, /fun readQueueState\(\): String\?/);
  assert.match(nativeStore, /System\.currentTimeMillis\(\)/);
});

test('startup UUIDs use the core factory and the existing native bridge', () => {
  const adapter = read('src/lib/analytics.ts');
  const bridge = read('modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/DjavebBridgeModule.kt');
  const mobileTsconfig = JSON.parse(read('tsconfig.json'));

  assert.match(adapter, /createUuidFactory\(\(\) => DjavebBridge\.createAnalyticsUuid\(\)\)/);
  assert.match(adapter, /@djaveb\/core\/ids/);
  assert.match(bridge, /AsyncFunction\("createAnalyticsUuid"\)/);
  assert.deepEqual(mobileTsconfig.compilerOptions.paths['@djaveb/core/ids'], ['../../libs/core/src/ids.ts']);
});
