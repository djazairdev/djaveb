import type { Uuid } from '@djaveb/core/ids';
import type { Locale } from '@djaveb/i18n';
import type { AnalyticsAppendResult } from '@djaveb/observability';

type StartupAnalyticsEventResults = Readonly<{
  firstOpen: AnalyticsAppendResult;
  sessionStarted: AnalyticsAppendResult;
}>;

type StartupAnalyticsDependencies = Readonly<{
  createUuid: () => Promise<Uuid>;
  appVersion: string;
  getInstallationId: () => Promise<Uuid | null>;
  now: () => string;
  record: (event: unknown) => Promise<AnalyticsAppendResult>;
}>;

const buildStartupEvent = (eventId: Uuid, installationId: Uuid, appVersion: string, occurredAt: string, locale: Locale) => ({
  eventId,
  eventName: 'app_first_opened' as const,
  schemaVersion: 1 as const,
  occurredAt,
  source: 'mobile' as const,
  environment: 'development' as const,
  mode: 'not_applicable' as const,
  appVersion,
  installationId,
  properties: { locale },
});

export const createMobileStartupInitializer = (
  dependencies: StartupAnalyticsDependencies,
) => {
  let initializationPromise: Promise<StartupAnalyticsEventResults | null> | null = null;

  const initialize = async (locale: Locale): Promise<StartupAnalyticsEventResults | null> => {
    const installationId = await dependencies.getInstallationId();
    if (installationId === null) return null;

    const firstOpen = await dependencies.record(buildStartupEvent(
      await dependencies.createUuid(),
      installationId,
      dependencies.appVersion,
      dependencies.now(),
      locale,
    ));
    const sessionId = await dependencies.createUuid();
    const sessionEventId = await dependencies.createUuid();
    const sessionStarted = await dependencies.record({
      eventId: sessionEventId,
      eventName: 'app_session_started',
      schemaVersion: 1,
      occurredAt: dependencies.now(),
      source: 'mobile',
      environment: 'development',
      mode: 'not_applicable',
      appVersion: dependencies.appVersion,
      installationId,
      sessionId,
      properties: { locale },
    });

    return Object.freeze({ firstOpen, sessionStarted });
  };

  return (locale: Locale): Promise<StartupAnalyticsEventResults | null> => {
    initializationPromise ??= initialize(locale);
    return initializationPromise;
  };
};
