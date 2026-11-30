import { z } from 'zod';
import { AnalyticsEventSchema, type AnalyticsEvent } from './analytics-schema.ts';
import { isLocalDevelopmentEvent, validateAnalyticsEvent } from './analytics-validation.ts';

const uuidSchema = z.string().uuid();
const QueueEntrySchema = z.object({
  event: AnalyticsEventSchema,
  queuedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive(),
}).strict();

const SeenEventSchema = z.object({
  eventId: uuidSchema,
  expiresAt: z.number().int().positive(),
}).strict();

const AnalyticsQueueStateSchema = z.object({
  version: z.literal(1),
  installationId: uuidSchema,
  events: z.array(QueueEntrySchema).max(100),
  seenEventIds: z.array(SeenEventSchema).max(500),
  firstOpenInstallationIds: z.array(uuidSchema).max(100),
}).strict();

type PersistedAnalyticsQueueEntry = z.infer<typeof QueueEntrySchema>;
export type AnalyticsQueueEntry = Readonly<{
  event: Readonly<AnalyticsEvent>;
  queuedAt: number;
  expiresAt: number;
}>;

export type AnalyticsQueueStorage = Readonly<{
  getInstallationId: () => Promise<string>;
  readState: (now: number) => Promise<string | null>;
  appendEvent: (request: AnalyticsQueueAppendRequest) => Promise<AnalyticsQueueStorageResult>;
}>;

export type AnalyticsQueueAppendRequest = Readonly<{
  event: AnalyticsEvent;
  queuedAt: number;
  expiresAt: number;
  maxEvents: number;
  maxStateCharacters: number;
}>;

export type AnalyticsQueueStorageResult =
  | 'accepted'
  | 'duplicate_event'
  | 'duplicate_first_open'
  | 'queue_full'
  | 'installation_mismatch'
  | 'storage_error';

export type AnalyticsAppendResult =
  | Readonly<{ status: 'accepted' }>
  | Readonly<{ status: 'duplicate_event' | 'duplicate_first_open' }>
  | Readonly<{ status: 'rejected'; code: 'unsafe_data' | 'invalid_event' | 'not_local_debug' | 'installation_mismatch' | 'event_too_large' | 'queue_full' | 'storage_error' }>;

export type AnalyticsInspection = Readonly<{
  sink: 'local-development';
  available: boolean;
  events: readonly AnalyticsQueueEntry[];
}>;

export type LocalAnalyticsSink = Readonly<{
  record: (input: unknown) => Promise<AnalyticsAppendResult>;
  inspect: () => Promise<AnalyticsInspection>;
  getInstallationId: () => Promise<string | null>;
}>;

export type LocalAnalyticsSinkOptions = Readonly<{
  now?: () => number;
  maxEvents?: number;
  maxEventCharacters?: number;
  maxStateCharacters?: number;
  eventTtlMs?: number;
}>;

const defaultOptions: Required<LocalAnalyticsSinkOptions> = {
  now: () => Date.now(),
  maxEvents: 100,
  maxEventCharacters: 4096,
  maxStateCharacters: 65536,
  eventTtlMs: 24 * 60 * 60 * 1000,
};

const parseState = (serializedState: string | null, installationId: string) => {
  if (serializedState === null) {
    return AnalyticsQueueStateSchema.safeParse({
      version: 1,
      installationId,
      events: [],
      seenEventIds: [],
      firstOpenInstallationIds: [],
    });
  }
  try {
    return AnalyticsQueueStateSchema.safeParse(JSON.parse(serializedState));
  } catch {
    return AnalyticsQueueStateSchema.safeParse(null);
  }
};

const toInspectionEntry = (entry: PersistedAnalyticsQueueEntry): AnalyticsQueueEntry => {
  Object.freeze(entry.event.properties);
  Object.freeze(entry.event);
  return Object.freeze({ event: entry.event, queuedAt: entry.queuedAt, expiresAt: entry.expiresAt });
};

export const createLocalAnalyticsSink = (
  storage: AnalyticsQueueStorage,
  options: LocalAnalyticsSinkOptions = {},
): LocalAnalyticsSink => {
  const settings = { ...defaultOptions, ...options };
  const loadState = async (installationId: string, now: number) => {
    const parsedState = parseState(await storage.readState(now), installationId);
    if (!parsedState.success || parsedState.data.installationId !== installationId) return null;
    return parsedState.data;
  };

  const record = async (input: unknown): Promise<AnalyticsAppendResult> => {
    const validation = validateAnalyticsEvent(input);
    if (!validation.accepted) return { status: 'rejected', code: validation.code };
    if (!isLocalDevelopmentEvent(validation.event)) return { status: 'rejected', code: 'not_local_debug' };
    const serializedEvent = JSON.stringify(validation.event);
    if (serializedEvent.length > settings.maxEventCharacters) return { status: 'rejected', code: 'event_too_large' };

    try {
      const installationId = await storage.getInstallationId();
      if (validation.event.eventName === 'app_first_opened' && validation.event.installationId !== installationId) {
        return { status: 'rejected', code: 'installation_mismatch' };
      }
      const now = settings.now();
      return await storage.appendEvent({
        event: validation.event,
        queuedAt: now,
        expiresAt: now + settings.eventTtlMs,
        maxEvents: settings.maxEvents,
        maxStateCharacters: settings.maxStateCharacters,
      }).then((status) => status === 'accepted' || status === 'duplicate_event' || status === 'duplicate_first_open'
        ? { status }
        : { status: 'rejected', code: status });
    } catch {
      return { status: 'rejected', code: 'storage_error' };
    }
  };

  const inspect = async (): Promise<AnalyticsInspection> => {
    try {
      const installationId = await storage.getInstallationId();
      const now = settings.now();
      const state = await loadState(installationId, now);
      if (state === null) return Object.freeze({ sink: 'local-development', available: false, events: Object.freeze([]) });
      const events = state.events
        .filter((entry) => entry.expiresAt > now)
        .filter((entry) => {
          const validation = validateAnalyticsEvent(entry.event);
          return validation.accepted && isLocalDevelopmentEvent(validation.event);
        })
        .map(toInspectionEntry);
      return Object.freeze({ sink: 'local-development', available: true, events: Object.freeze(events) });
    } catch {
      return Object.freeze({ sink: 'local-development', available: false, events: Object.freeze([]) });
    }
  };

  const getInstallationId = async (): Promise<string | null> => {
    try {
      return await storage.getInstallationId();
    } catch {
      return null;
    }
  };

  return Object.freeze({ record, inspect, getInstallationId });
};
