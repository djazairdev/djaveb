import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AnalyticsEventSchema } from '@djaveb/observability';
import { createMobileStartupInitializer } from '../src/lib/startup.ts';

const appRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (path) => readFileSync(resolve(appRoot, path), 'utf8');

test('startup instrumentation is called once without delaying root registration', () => {
  const entry = read('index.ts');
  const analytics = read('src/lib/analytics.ts');

  assert.match(entry, /registerRootComponent\(App\)/);
  assert.doesNotMatch(entry, /initializeMobileStartup/);
  assert.match(analytics, /if \(!__DEV__\) return Promise\.resolve\(null\)/);
  assert.match(analytics, /initializeStartup: typeof initializeMobileStartup/);
  assert.doesNotMatch(entry, /AppState|await initializeMobileStartup/);
});

test('startup events are schema-valid, first-open is deduplicated, and sessions are idempotent per runtime', async () => {
  const installationId = '123e4567-e89b-12d3-a456-426614174000';
  const generatedIds = [
    '123e4567-e89b-12d3-a456-426614174001',
    '123e4567-e89b-12d3-a456-426614174002',
    '123e4567-e89b-12d3-a456-426614174003',
    '123e4567-e89b-12d3-a456-426614174004',
    '123e4567-e89b-12d3-a456-426614174005',
    '123e4567-e89b-12d3-a456-426614174006',
  ];
  const persistedEvents = [];
  const attemptedEvents = [];
  let hasFirstOpen = false;
  const dependencies = {
    createUuid: async () => generatedIds.shift(),
    appVersion: '0.1.0',
    getInstallationId: async () => installationId,
    now: () => '2026-11-28T12:00:00.000Z',
    record: async (event) => {
      assert.equal(AnalyticsEventSchema.safeParse(event).success, true);
      attemptedEvents.push(event);
      if (event.eventName === 'app_first_opened' && hasFirstOpen) {
        return { status: 'duplicate_first_open' };
      }
      persistedEvents.push(event);
      if (event.eventName === 'app_first_opened') hasFirstOpen = true;
      return { status: 'accepted' };
    },
  };
  const firstRuntime = createMobileStartupInitializer(dependencies);
  const firstRun = firstRuntime('fr');
  const repeatedRun = firstRuntime('en');
  assert.equal(firstRun, repeatedRun);
  const firstRuntimeResult = await firstRun;

  assert.equal(firstRuntimeResult?.firstOpen.status, 'accepted');
  assert.equal(firstRuntimeResult?.sessionStarted.status, 'accepted');
  assert.equal(attemptedEvents.length, 2);
  assert.equal(persistedEvents.length, 2);

  const nextRuntime = createMobileStartupInitializer(dependencies);
  const nextRuntimeResult = await nextRuntime('en');

  assert.equal(nextRuntimeResult?.firstOpen.status, 'duplicate_first_open');
  assert.equal(nextRuntimeResult?.sessionStarted.status, 'accepted');
  assert.equal(attemptedEvents.length, 4);
  assert.equal(persistedEvents.length, 3);
  assert.equal(persistedEvents.filter((event) => event.eventName === 'app_first_opened').length, 1);

  const sessionEvents = persistedEvents.filter((event) => event.eventName === 'app_session_started');
  assert.equal(sessionEvents.length, 2);
  assert.notEqual(sessionEvents[0].sessionId, sessionEvents[0].eventId);
  assert.notEqual(sessionEvents[0].sessionId, sessionEvents[1].sessionId);
  for (const event of persistedEvents) {
    assert.equal(event.source, 'mobile');
    assert.equal(event.environment, 'development');
    assert.equal(event.mode, 'not_applicable');
    assert.equal(event.appVersion, '0.1.0');
  }
  assert.equal(persistedEvents[0].properties.locale, 'fr');
  assert.equal(persistedEvents[1].properties.locale, 'fr');
  assert.equal(persistedEvents[2].properties.locale, 'en');
});

test('startup skips event writes when the installation identifier is unavailable', async () => {
  let eventWriteCount = 0;
  const initialize = createMobileStartupInitializer({
    createUuid: async () => '123e4567-e89b-12d3-a456-426614174001',
    appVersion: '0.1.0',
    getInstallationId: async () => null,
    now: () => '2026-11-28T12:00:00.000Z',
    record: async () => {
      eventWriteCount += 1;
      return { status: 'accepted' };
    },
  });

  assert.equal(await initialize('ar'), null);
  assert.equal(eventWriteCount, 0);
});
