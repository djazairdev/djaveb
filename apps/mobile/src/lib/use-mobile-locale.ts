import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locale } from '@djaveb/i18n';

import { DjavebBridge } from '../../modules/djaveb-bridge/index.ts';
import { loadMobileLocale, persistMobileLocale } from './mobile-locale.ts';

export type MobileLocaleState = Readonly<
  | { status: 'loading' }
  | { status: 'ready'; locale: Locale; saveFailed: boolean }
  | { status: 'recovery'; locale: 'ar'; saveFailed: boolean }
>;

export const useMobileLocale = () => {
  const [state, setState] = useState<MobileLocaleState>({ status: 'loading' });
  const [isSaving, setIsSaving] = useState(false);
  const saveInProgress = useRef(false);

  const readLocale = useCallback(() => loadMobileLocale(
    () => DjavebBridge.getLocaleSettings(),
  ), []);

  useEffect(() => {
    let isCurrent = true;
    void readLocale().then((result) => {
      if (!isCurrent) return;
      setState(result.status === 'ready'
        ? { status: 'ready', locale: result.locale, saveFailed: false }
        : { status: 'recovery', locale: 'ar', saveFailed: false });
    });
    return () => {
      isCurrent = false;
    };
  }, [readLocale]);

  const selectLocale = useCallback(async (locale: Locale): Promise<boolean> => {
    if (saveInProgress.current) return false;
    saveInProgress.current = true;
    setIsSaving(true);
    try {
      const currentLocale = state.status === 'ready' ? state.locale : 'ar';
      const result = await persistMobileLocale(
        currentLocale,
        locale,
        (nextLocale) => DjavebBridge.savePreferredLocale(nextLocale),
      );
      if (result.status === 'saved') {
        setState({ status: 'ready', locale: result.locale, saveFailed: false });
        return true;
      }
      setState((current) => current.status === 'ready'
        ? { ...current, saveFailed: true }
        : { status: 'recovery', locale: 'ar', saveFailed: true });
      return false;
    } finally {
      saveInProgress.current = false;
      setIsSaving(false);
    }
  }, [state]);

  const retryLocaleLoad = useCallback(async () => {
    if (saveInProgress.current) return;
    setState({ status: 'loading' });
    const result = await readLocale();
    setState(result.status === 'ready'
      ? { status: 'ready', locale: result.locale, saveFailed: false }
      : { status: 'recovery', locale: 'ar', saveFailed: false });
  }, [readLocale]);

  return { isSaving, retryLocaleLoad, selectLocale, state } as const;
};
