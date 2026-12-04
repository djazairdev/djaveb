import { useCallback, useEffect, useRef, useState } from 'react';
import type { DemoVerificationSnapshot } from '@djaveb/api-client';

import {
  changeNumberDraft,
  planChangeNumber,
  refreshVerificationSnapshot,
} from './api.ts';
import type {
  ActiveVerification,
  PendingVerificationInvalidation,
  VerificationDraft,
  VerificationIntent,
  VerificationIntentKind,
  VerificationModalPrefill,
} from './types.ts';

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
