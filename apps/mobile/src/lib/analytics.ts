import { createUuidFactory, UuidSchema } from '@djaveb/core/ids';
import type { Locale } from '@djaveb/i18n';
import {
  createLocalAnalyticsSink,
  createLogger,
  type AnalyticsQueueStorage,
} from '@djaveb/observability';
import { DjavebBridge } from '../../modules/djaveb-bridge/index.ts';
import { buildOnboardingStartedEvent } from './mobile-onboarding.ts';
import { createMobileStartupInitializer } from './startup.ts';
import mobilePackage from '../../package.json';

const analyticsStorage: AnalyticsQueueStorage = Object.freeze({
  getInstallationId: () => DjavebBridge.getAnalyticsInstallationId(),
  readState: () => DjavebBridge.readAnalyticsQueueState(),
  appendEvent: async (request) => {
    const result = await DjavebBridge.appendAnalyticsEvent(JSON.stringify(request));
    if (
      result === 'accepted'
      || result === 'duplicate_event'
      || result === 'duplicate_first_open'
      || result === 'queue_full'
      || result === 'installation_mismatch'
    ) return result;
    return 'storage_error';
  },
});

export const mobileAnalytics = createLocalAnalyticsSink(analyticsStorage);
export const recordMobileAnalyticsEvent = mobileAnalytics.record;
export const inspectMobileAnalyticsEvents = mobileAnalytics.inspect;
export const getMobileAnalyticsInstallationId = mobileAnalytics.getInstallationId;
const logger = createLogger();
const mobileStartupInitializer = createMobileStartupInitializer({
  createUuid: createUuidFactory(() => DjavebBridge.createAnalyticsUuid()),
  appVersion: mobilePackage.version,
  getInstallationId: async () => {
    const installationId = await getMobileAnalyticsInstallationId();
    return installationId === null ? null : UuidSchema.parse(installationId);
  },
  now: () => new Date().toISOString(),
  record: recordMobileAnalyticsEvent,
});

export const initializeMobileStartup = (locale: Locale) => {
  if (!__DEV__) return Promise.resolve(null);
  return mobileStartupInitializer(locale)
    .then((result) => {
      if (result === null) {
        logger.warn('mobile.startup_analytics_unavailable', { reason: 'installation_id_unavailable' });
        return null;
      }
      const appendResults = [
        ['app_first_opened', result.firstOpen],
        ['app_session_started', result.sessionStarted],
      ] as const;
      for (const [eventName, appendResult] of appendResults) {
        if (appendResult.status === 'rejected') {
          logger.warn('mobile.startup_analytics_rejected', { eventName, code: appendResult.code });
        }
      }
      return result;
    })
    .catch((error: unknown) => {
      logger.error('mobile.startup_analytics_failed', {
        errorName: error instanceof Error ? error.name : 'unknown',
      });
      return null;
    });
};

export const recordMobileOnboardingStarted = async (locale: Locale) => {
  if (!__DEV__) return null;
  try {
    const event = buildOnboardingStartedEvent({
      appVersion: mobilePackage.version,
      eventId: await createUuidFactory(() => DjavebBridge.createAnalyticsUuid())(),
      locale,
      occurredAt: new Date().toISOString(),
    });
    const result = await recordMobileAnalyticsEvent(event);
    if (result.status === 'rejected') {
      logger.warn('mobile.onboarding_analytics_rejected', { code: result.code });
    }
    return result;
  } catch (error: unknown) {
    logger.error('mobile.onboarding_analytics_failed', {
      errorName: error instanceof Error ? error.name : 'unknown',
    });
    return null;
  }
};

const recordConcurrentMobileAnalyticsEvents = (events: readonly unknown[]) => Promise.all(
  events.map((event) => createLocalAnalyticsSink(analyticsStorage).record(event)),
);
const readQueueCounts = (serializedState: string | null) => {
  if (serializedState === null) return null;
  try {
    const state: unknown = JSON.parse(serializedState);
    if (typeof state !== 'object' || state === null || !('events' in state) || !('seenEventIds' in state)) return null;
    if (!('firstOpenInstallationIds' in state)) return null;
    if (!Array.isArray(state.events) || !Array.isArray(state.seenEventIds) || !Array.isArray(state.firstOpenInstallationIds)) return null;
    return {
      eventCount: state.events.length,
      seenEventCount: state.seenEventIds.length,
      firstOpenMarkerPreserved: state.firstOpenInstallationIds.length === 1,
    };
  } catch {
    return null;
  }
};
const verifyExpiryAfterNativeRead = async (event: unknown) => {
  const sink = createLocalAnalyticsSink(analyticsStorage, { eventTtlMs: 10 });
  const appendResult = await sink.record(event);
  await new Promise<void>((resolve) => setTimeout(resolve, 50));
  const inspection = await sink.inspect();
  const counts = readQueueCounts(await analyticsStorage.readState(Date.now()));
  return Object.freeze({
    appendResult,
    inspectionEventCount: inspection.events.length,
    persistedEventCount: counts?.eventCount ?? null,
    persistedSeenEventCount: counts?.seenEventCount ?? null,
    firstOpenMarkerPreserved: counts?.firstOpenMarkerPreserved ?? false,
  });
};

type MobileAnalyticsDebugApi = Readonly<{
  record: typeof recordMobileAnalyticsEvent;
  recordConcurrently: typeof recordConcurrentMobileAnalyticsEvents;
  verifyExpiryAfterNativeRead: typeof verifyExpiryAfterNativeRead;
  inspect: typeof inspectMobileAnalyticsEvents;
  getInstallationId: typeof getMobileAnalyticsInstallationId;
  initializeStartup: typeof initializeMobileStartup;
  recordOnboardingStarted: typeof recordMobileOnboardingStarted;
}>;

declare global {
  var __djavebAnalytics: MobileAnalyticsDebugApi | undefined;
}

if (__DEV__) {
  globalThis.__djavebAnalytics = Object.freeze({
    record: recordMobileAnalyticsEvent,
    recordConcurrently: recordConcurrentMobileAnalyticsEvents,
    verifyExpiryAfterNativeRead,
    inspect: inspectMobileAnalyticsEvents,
    getInstallationId: getMobileAnalyticsInstallationId,
    initializeStartup: initializeMobileStartup,
    recordOnboardingStarted: recordMobileOnboardingStarted,
  });
}
