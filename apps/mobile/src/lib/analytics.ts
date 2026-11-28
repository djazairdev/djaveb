import {
  createLocalAnalyticsSink,
  type AnalyticsQueueStorage,
} from '@djaveb/observability';
import { DjavebBridge } from '../../modules/djaveb-bridge/index.ts';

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
  });
}
