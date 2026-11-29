import type { Locale } from '@djaveb/i18n';
import type { Uuid } from '@djaveb/core/ids';

type OnboardingEventInput = Readonly<{
  appVersion: string;
  eventId: Uuid;
  locale: Locale;
  occurredAt: string;
}>;

export const buildOnboardingStartedEvent = ({ appVersion, eventId, locale, occurredAt }: OnboardingEventInput) => ({
  eventId,
  eventName: 'onboarding_started' as const,
  schemaVersion: 1 as const,
  occurredAt,
  source: 'mobile' as const,
  environment: 'development' as const,
  mode: 'not_applicable' as const,
  appVersion,
  locale,
  properties: { step: 'welcome' as const },
});

export const createWelcomeEntryRecorder = <TResult,>(record: (locale: Locale) => Promise<TResult>) => {
  let entryEvent: Promise<TResult> | null = null;
  return (locale: Locale): Promise<TResult> => {
    entryEvent ??= Promise.resolve().then(() => record(locale));
    return entryEvent;
  };
};
