import { resolveLocale, type Locale } from '@djaveb/i18n';

import type { NativeLocaleSettings } from '../../modules/djaveb-bridge/index.ts';

export type MobileLocaleLoadResult = Readonly<
  | { status: 'ready'; locale: Locale }
  | { status: 'unavailable' }
>;

export type MobileLocaleSettingsReader = () => Promise<NativeLocaleSettings>;
export type MobileLocalePreferenceWriter = (locale: Locale) => Promise<string>;

export type MobileLocaleSaveResult = Readonly<
  | { status: 'saved'; locale: Locale }
  | { status: 'failed'; locale: Locale }
>;

export const resolveMobileLocale = (settings: NativeLocaleSettings): Locale => (
  resolveLocale(settings.preferredLocale, settings.systemLocale || 'ar')
);

export const loadMobileLocale = async (
  readSettings: MobileLocaleSettingsReader,
  deadlineMs = 5000,
): Promise<MobileLocaleLoadResult> => {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timeoutId = setTimeout(() => reject(new Error('mobile_locale_timeout')), deadlineMs);
  });

  try {
    const settings = await Promise.race([readSettings(), timeout]);
    return Object.freeze({ status: 'ready', locale: resolveMobileLocale(settings) });
  } catch {
    return Object.freeze({ status: 'unavailable' });
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
  }
};

export const persistMobileLocale = async (
  currentLocale: Locale,
  nextLocale: Locale,
  savePreference: MobileLocalePreferenceWriter,
): Promise<MobileLocaleSaveResult> => {
  try {
    const savedLocale = await savePreference(nextLocale);
    return savedLocale === nextLocale
      ? Object.freeze({ status: 'saved', locale: nextLocale })
      : Object.freeze({ status: 'failed', locale: currentLocale });
  } catch {
    return Object.freeze({ status: 'failed', locale: currentLocale });
  }
};
