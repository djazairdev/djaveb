import {
  DemoVerificationOperations,
  DemoVerificationTurnstileTokenSchema,
} from '@djaveb/api-client';

import type {
  TurnstileEvent,
  TurnstileStatus,
  VerificationDraft,
  VerificationSubmission,
} from './types.ts';

/**
 * Validates a verification draft against the shared DemoVerificationOperations
 * contract and reports which requirement blocks submission.
 */
export const buildVerificationSubmission = (
  draft: VerificationDraft,
  turnstileToken: string,
): VerificationSubmission => {
  const body = DemoVerificationOperations.create.body;
  const full = body.safeParse(draft);
  const turnstileIssue = !DemoVerificationTurnstileTokenSchema.safeParse(turnstileToken).success;
  if (full.success && !turnstileIssue) {
    return { status: 'ready', request: full.data, turnstileToken };
  }
  const phoneProbe = body.safeParse({ ...draft, consent: true });
  const normalizedPhone = phoneProbe.success ? phoneProbe.data.phone : null;
  let phoneIssue = false;
  let consentIssue = false;
  if (!full.success) {
    for (const issue of full.error.issues) {
      if (issue.path[0] === 'phone') phoneIssue = true;
      if (issue.path[0] === 'consent') consentIssue = true;
    }
    if (!phoneIssue && !consentIssue) phoneIssue = true;
  }
  return { status: 'blocked', phoneIssue, consentIssue, turnstileIssue, normalizedPhone };
};

/**
 * Reports the initial Turnstile widget status for the configured site key.
 */
export const initialTurnstileStatus = (siteKey: string | null): TurnstileStatus =>
  siteKey === null || siteKey.length === 0 ? 'unavailable' : 'loading';

/**
 * Advances the Turnstile widget status machine without touching the DOM,
 * so every transition stays unit-testable.
 */
export const reduceTurnstileStatus = (status: TurnstileStatus, event: TurnstileEvent): TurnstileStatus => {
  switch (event) {
    case 'start':
      return status === 'unavailable' ? 'unavailable' : 'loading';
    case 'loaded':
      return status === 'loading' ? 'ready' : status;
    case 'failed':
      return status === 'unavailable' ? 'unavailable' : 'error';
    case 'verified':
      return status === 'unavailable' ? 'unavailable' : 'verified';
    case 'expired':
      return status === 'verified' || status === 'ready' ? 'expired' : status;
    case 'errored':
      return status === 'unavailable' ? 'unavailable' : 'error';
    case 'reset':
      return status === 'unavailable' ? 'unavailable' : 'ready';
    case 'retry':
      return status === 'unavailable' ? 'unavailable' : 'loading';
  }
};

/**
 * Reports whether live demo-verification submission is available.
 * The A16a admission routes and typed client methods own the live path;
 * until they land the release UI must render the honest unavailable state.
 */
export const demoVerificationServiceStatus = (): 'unavailable' => 'unavailable';

/**
 * Displays a prefixed Algerian number beside the +213 addon as the
 * nine-digit national significant number, so the field never repeats
 * the prefix. Anything else renders unchanged for the user to edit.
 */
export const toNationalDisplay = (phone: string): string => {
  const compact = phone.replace(/[\s\-.()]/g, '');
  const national = /^(?:\+213|00213|213)0?([567]\d{8})$/.exec(compact)?.[1];
  return national === undefined ? phone : national;
};
