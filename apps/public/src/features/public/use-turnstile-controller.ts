import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { Locale } from '@djaveb/i18n';

import {
  initialTurnstileStatus,
  reduceTurnstileStatus,
  type DemoVerificationTurnstileConfig,
} from './api.ts';
import type { TurnstileStatus } from './types.ts';

interface TurnstileWidgetOptions {
  sitekey: string;
  action: DemoVerificationTurnstileConfig['action'];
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

/** Loads the Cloudflare Turnstile explicit-render script once per page. */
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

interface TurnstileController {
  status: TurnstileStatus;
  token: string;
  containerRef: RefObject<HTMLDivElement | null>;
  retry: () => void;
  reset: () => void;
}

/** Drives one Turnstile widget through validation, expiry, and retry. */
export const useTurnstileController = (
  configuration: DemoVerificationTurnstileConfig | null,
  locale: Locale,
): TurnstileController => {
  const [status, setStatus] = useState<TurnstileStatus>(() => initialTurnstileStatus(configuration?.siteKey ?? null));
  const [token, setToken] = useState('');
  const [attempt, setAttempt] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (configuration === null || configuration.siteKey.length === 0) {
      setStatus('unavailable');
      return;
    }
    setStatus((current) => current === 'unavailable' ? 'loading' : reduceTurnstileStatus(current, 'start'));
    let active = true;
    void loadTurnstileScript().then((turnstile) => {
      if (!active || containerRef.current === null) return;
      widgetIdRef.current = turnstile.render(containerRef.current, {
        sitekey: configuration.siteKey,
        action: configuration.action,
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
  }, [configuration, locale, attempt]);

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
