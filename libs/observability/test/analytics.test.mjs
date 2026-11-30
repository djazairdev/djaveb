import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  createLocalAnalyticsSink,
  validateAnalyticsEvent,
} from '../src/index.ts';

const installationId = '123e4567-e89b-12d3-a456-426614174000';
const eventId = '123e4567-e89b-12d3-a456-426614174001';

const appFirstOpened = (overrides = {}) => ({
  eventId,
  eventName: 'app_first_opened',
  schemaVersion: 1,
  occurredAt: '2026-11-28T10:00:00.000Z',
  source: 'mobile',
  environment: 'development',
  mode: 'simulation',
  installationId,
  properties: { locale: 'ar' },
  ...overrides,
});

const mobileEvent = (eventName, properties, overrides = {}) => ({
  ...appFirstOpened(),
  eventName,
  properties,
  ...overrides,
});

const createMemoryStorage = (options = {}) => {
  let state = null;
  let writeCount = 0;
  let shouldFailWrite = false;
  return {
    getInstallationId: async () => installationId,
    readState: async (now = Date.now()) => {
      if (state === null) return null;
      const current = JSON.parse(state);
      const events = current.events.filter((entry) => entry.expiresAt > now);
      const seenEventIds = current.seenEventIds.filter((entry) => entry.expiresAt > now);
      if (events.length !== current.events.length || seenEventIds.length !== current.seenEventIds.length) {
        state = JSON.stringify({ ...current, events, seenEventIds });
      }
      return state;
    },
    appendEvent: async ({ event, queuedAt, expiresAt, maxEvents, maxStateCharacters }) => {
      writeCount += 1;
      if (shouldFailWrite) {
        shouldFailWrite = false;
        return 'storage_error';
      }
      const current = state ? JSON.parse(state) : {
        version: 1,
        installationId,
        events: [],
        seenEventIds: [],
        firstOpenInstallationIds: [],
      };
      const retainedEvents = current.events.filter((entry) => entry.expiresAt > queuedAt);
      const retainedIds = current.seenEventIds.filter((entry) => entry.expiresAt > queuedAt);
      if (retainedIds.some((entry) => entry.eventId === event.eventId)) return 'duplicate_event';
      if (event.eventName === 'app_first_opened' && current.firstOpenInstallationIds.includes(installationId)) {
        return 'duplicate_first_open';
      }
      if (retainedEvents.length >= maxEvents) return 'queue_full';
      const nextState = {
        version: 1,
        installationId,
        events: [...retainedEvents, { event, queuedAt, expiresAt }],
        seenEventIds: [...retainedIds, { eventId: event.eventId, expiresAt }],
        firstOpenInstallationIds: event.eventName === 'app_first_opened'
          ? [...current.firstOpenInstallationIds, installationId]
          : current.firstOpenInstallationIds,
      };
      if (JSON.stringify(nextState).length > maxStateCharacters) return 'queue_full';
      state = JSON.stringify(nextState);
      return 'accepted';
    },
    setFailWrite: () => { shouldFailWrite = true; },
    getWriteCount: () => writeCount,
    getState: () => state,
    ...options,
  };
};

test('known catalog events accept only their declared property shapes', () => {
  const samples = [
    ['landing_viewed', { campaignId: 'unknown', locale: 'ar', consentState: 'not_requested' }, { source: 'web' }],
    ['demo_cta_clicked', { locale: 'fr', location: 'hero', consentState: 'granted' }, { source: 'web' }],
    ['apk_download_requested', { releaseId: 'release_1', responseStatus: 'success' }, { source: 'web' }],
    ['apk_download_served', { releaseId: 'release_1', responseStatus: 'success' }, { source: 'api' }],
    ['app_session_started', { locale: 'ar' }, { sessionId: '123e4567-e89b-12d3-a456-426614174002' }],
    ['onboarding_started', { step: 'welcome' }],
    ['onboarding_step_completed', { step: 'compatibility', elapsed: 'under_10s' }],
    ['compatibility_checked', { status: 'unknown', reasonCode: 'unknown_device' }, { source: 'device' }],
    ['shizuku_setup_started', { state: 'started' }],
    ['shizuku_setup_completed', { state: 'completed', elapsed: '10_30s' }],
    ['permission_prompted', { capability: 'shizuku' }],
    ['permission_granted', { capability: 'shizuku' }],
    ['permission_denied', { capability: 'microphone' }],
    ['device_ready', { reasonCode: 'available', state: 'ready' }, { source: 'device' }],
    ['device_unavailable', { reasonCode: 'service_unavailable', state: 'unavailable' }, { source: 'api' }],
    ['template_viewed', { templateId: 'order-confirmation', templateVersion: 1, capability: 'simulation' }],
    ['template_selected', { templateId: 'order-confirmation', templateVersion: 1, capability: 'simulation' }],
    ['demo_input_validated', { valid: false, reasonCode: 'invalid_input' }],
    ['demo_authorization_requested', { templateId: 'order-confirmation', templateVersion: 1, mode: 'simulation' }],
    ['demo_authorization_granted', { reasonCode: 'available' }, { source: 'api' }],
    ['demo_authorization_denied', { reasonCode: 'permission_denied' }, { source: 'api' }],
    ['call_attempt_started', { attemptId: '123e4567-e89b-12d3-a456-426614174003' }, { source: 'device' }],
    ['call_connected', { attemptId: '123e4567-e89b-12d3-a456-426614174003' }, { source: 'api' }],
    ['call_attempt_ended', { attemptId: '123e4567-e89b-12d3-a456-426614174003', duration: 'under_30s' }, { source: 'device' }],
    ['workflow_run_completed', { templateId: 'order-confirmation', templateVersion: 1, result: 'confirmed', mode: 'simulation', technicalStatus: 'completed' }, { source: 'workflow' }],
    ['workflow_run_failed', { templateId: 'order-confirmation', templateVersion: 1, result: 'technical_failure', mode: 'simulation', technicalStatus: 'failed' }, { source: 'workflow' }],
    ['first_live_call_completed', { technicalStatus: 'completed' }, { mode: 'live_test', source: 'api', trialId: '123e4567-e89b-12d3-a456-426614174008' }],
    ['repeat_live_call_completed', { technicalStatus: 'completed' }, { mode: 'live_test', source: 'api', trialId: '123e4567-e89b-12d3-a456-426614174009' }],
    ['demo_outcome_verified', { result: 'confirmed' }, { source: 'workflow' }],
    ['call_stopped', { reasonCode: 'user_stopped' }, { source: 'device' }],
    ['opt_out_registered', { reasonCode: 'not_applicable' }, { source: 'api' }],
    ['quota_exhausted', { remainingAllowance: 0 }, { source: 'api' }],
    ['feedback_submitted', { category: 'usability', rating: 5, success: true }, { source: 'api' }],
    ['pilot_request_submitted', { businessSector: 'retail', desiredWorkflow: 'order-confirmation', dailyCallRange: '0_10', dedicatedDevice: 'yes', success: true }, { source: 'api' }],
    ['support_request_submitted', { category: 'setup', success: true }, { source: 'api' }],
    ['data_deletion_requested', { type: 'delete', success: true }, { source: 'api' }],
  ];

  for (const [name, properties, overrides] of samples) {
    const input = mobileEvent(name, properties, overrides);
    if (name === 'app_session_started') input.installationId = installationId;
    if (name === 'demo_authorization_granted') {
      input.runId = '123e4567-e89b-12d3-a456-426614174004';
    }
    assert.equal(validateAnalyticsEvent(input).accepted, true, name);
  }

  const authorizationWithoutRun = mobileEvent('demo_authorization_granted', { reasonCode: 'available' });
  assert.equal(validateAnalyticsEvent(authorizationWithoutRun).accepted, false);
});

test('event source and cross-field semantics match the event catalog', () => {
  const invalidEvents = [
    appFirstOpened({ source: 'workflow' }),
    mobileEvent('call_attempt_started', { attemptId: eventId }, { source: 'workflow' }),
    mobileEvent('demo_cta_clicked', { locale: 'en', location: 'try_demo', consentState: 'granted' }, { source: 'web' }),
    mobileEvent('compatibility_checked', { status: 'ready', reasonCode: 'available' }),
    mobileEvent('device_ready', { state: 'unavailable', reasonCode: 'service_unavailable' }, { source: 'device' }),
    mobileEvent('device_unavailable', { state: 'ready', reasonCode: 'available' }, { source: 'device' }),
    mobileEvent('workflow_run_completed', {
      templateId: 'order-confirmation', templateVersion: 1, result: 'confirmed', mode: 'simulation', technicalStatus: 'failed',
    }, { source: 'workflow' }),
    mobileEvent('first_live_call_completed', { technicalStatus: 'completed' }, { source: 'api', mode: 'live_test' }),
    mobileEvent('first_live_call_completed', { technicalStatus: 'failed' }, {
      source: 'api', mode: 'live_test', trialId: '123e4567-e89b-12d3-a456-426614174008',
    }),
    mobileEvent('repeat_live_call_completed', { technicalStatus: 'failed' }, {
      source: 'api', mode: 'live_test', trialId: '123e4567-e89b-12d3-a456-426614174009',
    }),
    appFirstOpened({ deviceModel: 'John Smith' }),
  ];

  for (const event of invalidEvents) assert.equal(validateAnalyticsEvent(event).accepted, false);
  assert.equal(validateAnalyticsEvent(mobileEvent('first_live_call_completed', { technicalStatus: 'completed' }, {
    mode: 'live_test', source: 'api', trialId: '123e4567-e89b-12d3-a456-426614174008',
  })).accepted, true);
});

test('sensitive and unknown analytics data is rejected without echoing the value', () => {
  const unsafeInputs = [
    appFirstOpened({ phone: '+213555123456' }),
    appFirstOpened({ email: 'person@example.com' }),
    appFirstOpened({ audio: 'base64-audio' }),
    appFirstOpened({ transcript: 'spoken words' }),
    appFirstOpened({ properties: { locale: 'ar', metadata: { phone: '0555123456' } } }),
    appFirstOpened({ deviceModel: 'person@example.com' }),
    appFirstOpened({ campaignId: 'campaign0555123456' }),
    appFirstOpened({ campaignId: 'unapproved_campaign' }),
    appFirstOpened({ unexpected: 'value' }),
    appFirstOpened({ properties: { locale: 'ar', unexpected: 'value' } }),
  ];

  for (const input of unsafeInputs) {
    const result = validateAnalyticsEvent(input);
    assert.equal(result.accepted, false);
    assert.doesNotMatch(JSON.stringify(result), /person@example\.com|0555123456|spoken words|base64-audio/);
  }
});

test('local sink rejects live events and invalid events without persistence', async () => {
  const storage = createMemoryStorage();
  const sink = createLocalAnalyticsSink(storage);
  const unsafe = appFirstOpened({ phone: '0555123456' });
  const live = appFirstOpened({ mode: 'live_test' });

  assert.deepEqual(await sink.record(unsafe), { status: 'rejected', code: 'unsafe_data' });
  assert.deepEqual(await sink.record(live), { status: 'rejected', code: 'not_local_debug' });
  assert.equal(storage.getWriteCount(), 0);
});

test('sink deduplicates event IDs and first-open markers across instances', async () => {
  const storage = createMemoryStorage();
  const firstSink = createLocalAnalyticsSink(storage);
  const firstEvent = appFirstOpened();

  assert.deepEqual(await firstSink.record(firstEvent), { status: 'accepted' });
  assert.deepEqual(await firstSink.record(firstEvent), { status: 'duplicate_event' });

  const secondSink = createLocalAnalyticsSink(storage);
  const repeatedFirstOpen = appFirstOpened({ eventId: '123e4567-e89b-12d3-a456-426614174005' });
  assert.deepEqual(await secondSink.record(repeatedFirstOpen), { status: 'duplicate_first_open' });
  assert.equal((await secondSink.inspect()).events.length, 1);
});

test('concurrent first-open writes accept only one event', async () => {
  const sink = createLocalAnalyticsSink(createMemoryStorage());
  const events = [
    appFirstOpened(),
    appFirstOpened({ eventId: '123e4567-e89b-12d3-a456-426614174007' }),
  ];
  const results = await Promise.all(events.map((event) => sink.record(event)));

  assert.deepEqual(results.map((result) => result.status).sort(), ['accepted', 'duplicate_first_open']);
  assert.equal((await sink.inspect()).events.length, 1);
});

test('local inspection returns a bounded immutable snapshot that expires events', async () => {
  const storage = createMemoryStorage();
  let now = 1000;
  const sink = createLocalAnalyticsSink(storage, { now: () => now, maxEvents: 1, eventTtlMs: 100 });
  const first = mobileEvent('onboarding_started', { step: 'welcome' });
  const second = mobileEvent('template_selected', {
    templateId: 'order-confirmation',
    templateVersion: 1,
    capability: 'simulation',
  }, { eventId: '123e4567-e89b-12d3-a456-426614174006' });

  assert.deepEqual(await sink.record(first), { status: 'accepted' });
  assert.deepEqual(await sink.record(second), { status: 'rejected', code: 'queue_full' });
  const snapshot = await sink.inspect();
  assert.equal(snapshot.sink, 'local-development');
  assert.equal(snapshot.events.length, 1);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.events), true);
  assert.equal(Object.isFrozen(snapshot.events[0].event.properties), true);

  now = 1200;
  assert.equal((await sink.inspect()).events.length, 0);
});

test('concurrent first-open writes from separate sinks share storage deduplication', async () => {
  const storage = createMemoryStorage();
  const sinks = [createLocalAnalyticsSink(storage), createLocalAnalyticsSink(storage)];
  const events = [
    appFirstOpened(),
    appFirstOpened({ eventId: '123e4567-e89b-12d3-a456-426614174010' }),
  ];
  const results = await Promise.all(sinks.map((sink, index) => sink.record(events[index])));

  assert.deepEqual(results.map((result) => result.status).sort(), ['accepted', 'duplicate_first_open']);
  assert.equal(JSON.parse(storage.getState()).events.length, 1);
});

test('read prunes expired events and IDs but preserves first-open deduplication', async () => {
  const storage = createMemoryStorage();
  let now = 1000;
  const sink = createLocalAnalyticsSink(storage, { now: () => now, eventTtlMs: 100 });

  assert.deepEqual(await sink.record(appFirstOpened()), { status: 'accepted' });
  now = 1200;
  assert.equal((await sink.inspect()).events.length, 0);
  const persisted = JSON.parse(storage.getState());
  assert.deepEqual(persisted.events, []);
  assert.deepEqual(persisted.seenEventIds, []);
  assert.deepEqual(persisted.firstOpenInstallationIds, [installationId]);
  assert.deepEqual(await sink.record(appFirstOpened({ eventId: '123e4567-e89b-12d3-a456-426614174011' })), {
    status: 'duplicate_first_open',
  });
});

test('failed atomic append does not consume first-open deduplication', async () => {
  const storage = createMemoryStorage();
  const sink = createLocalAnalyticsSink(storage);
  storage.setFailWrite();

  assert.deepEqual(await sink.record(appFirstOpened()), { status: 'rejected', code: 'storage_error' });
  assert.deepEqual(await sink.record(appFirstOpened()), { status: 'accepted' });
});
