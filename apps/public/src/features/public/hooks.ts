import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { DemoVerificationSnapshot } from '@djaveb/api-client';
import type { Locale } from '@djaveb/i18n';

import { changeNumberDraft, initialTurnstileStatus, planChangeNumber, reduceTurnstileStatus, refreshVerificationSnapshot } from './api.ts';
import type {
  ActiveVerification,
  PendingVerificationInvalidation,
  TurnstileStatus,
  VerificationDraft,
  VerificationIntent,
  VerificationIntentKind,
  VerificationModalPrefill,
} from './types.ts';

interface TurnstileWidgetOptions {
  sitekey: string;
  language: string;
  callback: (token: string) => void;
  'expired-callback': () => void;
  'error-callback': () => void;
  'timeout-callback': () => void;
}

interface TurnstileApi {
  render: (container: HTMLElement, options: TurnstileWidgetOptions) => string;
  reset: (widgetId: string) => void;
  remove: (widgetId: string) => void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

let turnstileScriptPromise: Promise<TurnstileApi> | null = null;

/**
 * Loads the Cloudflare Turnstile explicit-render script once per page.
 */
const loadTurnstileScript = (): Promise<TurnstileApi> => {
  if (typeof window === 'undefined') return Promise.reject(new Error('Turnstile requires a browser.'));
  if (window.turnstile !== undefined) return Promise.resolve(window.turnstile);
  if (turnstileScriptPromise === null) {
    turnstileScriptPromise = new Promise<TurnstileApi>((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => {
        if (window.turnstile !== undefined) resolve(window.turnstile);
        else {
          turnstileScriptPromise = null;
          reject(new Error('Turnstile did not initialize.'));
        }
      };
      script.onerror = () => {
        turnstileScriptPromise = null;
        reject(new Error('Turnstile could not be loaded.'));
      };
      document.head.append(script);
    });
  }
  return turnstileScriptPromise;
};

export interface TurnstileController {
  status: TurnstileStatus;
  token: string;
  containerRef: RefObject<HTMLDivElement | null>;
  retry: () => void;
  reset: () => void;
}

/**
 * Drives one Turnstile widget from script load through verify, expiry,
 * failure, and retry. The token and status live only in memory.
 */
export const useTurnstileController = (siteKey: string | null, locale: Locale): TurnstileController => {
  const [status, setStatus] = useState<TurnstileStatus>(() => initialTurnstileStatus(siteKey));
  const [token, setToken] = useState('');
  const [attempt, setAttempt] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (siteKey === null || siteKey.length === 0) {
      setStatus('unavailable');
      return;
    }
    setStatus((current) => current === 'unavailable' ? 'loading' : reduceTurnstileStatus(current, 'start'));
    let active = true;
    void loadTurnstileScript().then((turnstile) => {
      if (!active || containerRef.current === null) return;
      widgetIdRef.current = turnstile.render(containerRef.current, {
        sitekey: siteKey,
        language: locale,
        callback: (nextToken: string) => {
          setToken(nextToken);
          setStatus((current) => reduceTurnstileStatus(current, 'verified'));
        },
        'expired-callback': () => {
          setToken('');
          setStatus((current) => reduceTurnstileStatus(current, 'expired'));
        },
        'error-callback': () => {
          setToken('');
          setStatus((current) => reduceTurnstileStatus(current, 'errored'));
        },
        'timeout-callback': () => {
          setToken('');
          setStatus((current) => reduceTurnstileStatus(current, 'errored'));
        },
      });
      setStatus((current) => reduceTurnstileStatus(current, 'loaded'));
    }).catch(() => {
      if (!active) return;
      setToken('');
      setStatus((current) => reduceTurnstileStatus(current, 'failed'));
    });
    return () => {
      active = false;
      if (widgetIdRef.current !== null && window.turnstile !== undefined) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, locale, attempt]);

  const retry = useCallback(() => {
    setAttempt((current) => current + 1);
  }, []);

  const reset = useCallback(() => {
    setToken('');
    setStatus((current) => reduceTurnstileStatus(current, 'reset'));
    if (widgetIdRef.current !== null && window.turnstile !== undefined) {
      window.turnstile.reset(widgetIdRef.current);
    }
  }, []);

  return { status, token, containerRef, retry, reset };
};

export interface VerificationModalSession {
  prefill: VerificationModalPrefill;
  draft: VerificationDraft;
  verification: ActiveVerification | null;
  pendingInvalidation: PendingVerificationInvalidation | null;
  createIntent: VerificationIntent | null;
}

export interface VerificationModalController {
  session: VerificationModalSession | null;
  open: (prefill: VerificationModalPrefill) => void;
  close: () => void;
  updateDraft: (patch: Partial<VerificationDraft>) => void;
  attachVerification: (verification: ActiveVerification) => void;
  updateSnapshot: (snapshot: DemoVerificationSnapshot) => void;
  storeIntent: (kind: VerificationIntentKind, intent: VerificationIntent) => void;
  storeCreateIntent: (intent: VerificationIntent) => void;
  changeNumber: () => void;
  clearPendingInvalidation: () => void;
}

/**
 * Owns the verification modal session. The draft survives transient failures
 * and reopening for the same number; a new destination restarts consent.
 */
export const useVerificationModal = (): VerificationModalController => {
  const [session, setSession] = useState<VerificationModalSession | null>(null);
  const lastSessionRef = useRef<VerificationModalSession | null>(null);

  const open = useCallback((prefill: VerificationModalPrefill) => {
    const previous = lastSessionRef.current;
    if (
      previous !== null
      && previous.prefill.callType === prefill.callType
      && previous.prefill.callLanguage === prefill.callLanguage
      && previous.prefill.phone === prefill.phone
    ) {
      setSession({
        prefill,
        draft: previous.draft,
        verification: previous.verification,
        pendingInvalidation: previous.pendingInvalidation,
        createIntent: previous.createIntent,
      });
      return;
    }
    setSession({
      prefill,
      draft: {
        callType: prefill.callType,
        callLanguage: prefill.callLanguage,
        phone: prefill.phone,
        consent: false,
      },
      verification: null,
      pendingInvalidation: previous?.pendingInvalidation ?? null,
      createIntent: null,
    });
  }, []);

  const close = useCallback(() => {
    setSession((current) => {
      if (current !== null) lastSessionRef.current = current;
      return null;
    });
  }, []);

  const updateDraft = useCallback((patch: Partial<VerificationDraft>) => {
    setSession((current) => (
      current === null
        ? current
        : {
          prefill: current.prefill,
          draft: { ...current.draft, ...patch },
          verification: current.verification,
          pendingInvalidation: current.pendingInvalidation,
          createIntent: current.createIntent,
        }
    ));
  }, []);

  const attachVerification = useCallback((verification: ActiveVerification) => {
    setSession((current) => (
      current === null
        ? current
        : {
          prefill: current.prefill,
          draft: current.draft,
          verification,
          pendingInvalidation: current.pendingInvalidation,
          createIntent: null,
        }
    ));
  }, []);

  const updateSnapshot = useCallback((snapshot: DemoVerificationSnapshot) => {
    setSession((current) => (
      current === null || current.verification === null
        ? current
        : { ...current, verification: refreshVerificationSnapshot(current.verification, snapshot, Date.now()) }
    ));
  }, []);

  const storeIntent = useCallback((kind: VerificationIntentKind, intent: VerificationIntent) => {
    setSession((current) => {
      if (current === null || current.verification === null) return current;
      const verification = current.verification;
      const next = kind === 'confirm'
        ? { ...verification, confirmIntent: intent }
        : kind === 'resend'
          ? { ...verification, resendIntent: intent }
          : { ...verification, invalidateIntent: intent };
      return { ...current, verification: next };
    });
  }, []);

  const storeCreateIntent = useCallback((intent: VerificationIntent) => {
    setSession((current) => current === null ? current : { ...current, createIntent: intent });
  }, []);

  const changeNumber = useCallback(() => {
    setSession((current) => {
      if (current === null) return current;
      const pending = planChangeNumber(current.verification);
      return {
        prefill: current.prefill,
        draft: changeNumberDraft(current.draft),
        verification: null,
        pendingInvalidation: pending ?? current.pendingInvalidation,
        createIntent: null,
      };
    });
  }, []);

  const clearPendingInvalidation = useCallback(() => {
    setSession((current) => current === null ? current : { ...current, pendingInvalidation: null });
  }, []);

  return { session, open, close, updateDraft, attachVerification, updateSnapshot, storeIntent, storeCreateIntent, changeNumber, clearPendingInvalidation };
};

/** Returns a client clock that refreshes server-derived countdowns twice a second. */
export const useNowMs = (): number => {
  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => {
      clearInterval(timer);
    };
  }, []);
  return nowMs;
};
