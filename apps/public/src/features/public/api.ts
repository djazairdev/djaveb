import {
  DemoVerificationIdempotencyKeySchema,
  DemoVerificationOperations,
  DemoVerificationOtpSchema,
  DemoVerificationTurnstileTokenSchema,
  type DemoVerificationSessionHeaders,
  type DemoVerificationSnapshot,
} from '@djaveb/api-client';
import { normalizeLocalizedNumberInput } from '@djaveb/i18n';

import type {
  ActiveVerification,
  ConfirmCodeSubmission,
  OtpCodeEvent,
  OtpCodeState,
  PendingVerificationInvalidation,
  ResendCodeSubmission,
  TurnstileEvent,
  TurnstileStatus,
  VerificationCodeView,
  VerificationDraft,
  VerificationIntent,
  VerificationStepId,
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

export const OTP_CODE_LENGTH = 6;

/** Returns the empty six-digit code state. */
export const emptyOtpCode = (): OtpCodeState => ({ digits: '' });

/** Normalizes raw typing or pasted text to at most six ASCII code digits. */
export const reduceOtpCode = (state: OtpCodeState, event: OtpCodeEvent): OtpCodeState => {
  if (event.type === 'clear') return { digits: '' };
  const digits = normalizeLocalizedNumberInput(event.value, 'ar').replace(/[^0-9]/g, '').slice(0, OTP_CODE_LENGTH);
  return digits === state.digits ? state : { digits };
};

/** Reports whether the code state holds a submittable six-digit code. */
export const isOtpCodeComplete = (state: OtpCodeState): boolean =>
  DemoVerificationOtpSchema.safeParse(state.digits).success;

/**
 * Reports whether a genuine input event should auto-submit its normalized
 * code. Snapshot transitions must never consult this helper: the caller
 * passes the submitted guard so a rejected or stale code cannot resubmit
 * from a render effect, while retyping after a guard reset submits again.
 */
export const shouldAutoSubmitOtpInput = (submittedDigits: string | null, next: OtpCodeState): boolean =>
  submittedDigits !== next.digits && isOtpCodeComplete(next);

/** Isolates an embedded left-to-right value so surrounding text cannot reorder it. */
export const isolateLtr = (value: string): string => `\u2066${value}\u2069`;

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

/** Creates a random idempotency key accepted by the verification contract. */
export const createIdempotencyKey = (): string =>
  DemoVerificationIdempotencyKeySchema.parse(globalThis.crypto.randomUUID());

/** Reuses the stored key for an identical retry or mints one for a new intent. */
export const intentKeyFor = (intent: VerificationIntent | null, fingerprint: string): VerificationIntent =>
  intent !== null && intent.fingerprint === fingerprint ? intent : { fingerprint, key: createIdempotencyKey() };

/** Converts a server timestamp into whole seconds remaining on the client clock. */
export const secondsUntilServerMoment = (
  targetMs: number,
  serverNowMs: number,
  receivedAtMs: number,
  nowMs: number,
): number => Math.max(0, Math.ceil((targetMs - serverNowMs - (nowMs - receivedAtMs)) / 1000));

/** Derives the code-step view from a server snapshot without overriding it. */
export const describeVerificationCode = (verification: ActiveVerification, nowMs: number): VerificationCodeView => {
  const snapshot = verification.snapshot;
  const grantExpired = snapshot.serverNowMs + (nowMs - verification.receivedAtMs) > snapshot.grantExpiresAtMs;
  if (snapshot.status === 'verified' || snapshot.status === 'invalidated') {
    return {
      status: snapshot.status,
      delivery: null,
      challengeVersion: null,
      attemptsRemaining: null,
      codeExpired: false,
      grantExpired,
      resendInSeconds: null,
      canResendNow: false,
    };
  }
  const challenge = snapshot.challenge;
  const resendInSeconds = challenge.resendAvailableAtMs === null
    ? null
    : secondsUntilServerMoment(challenge.resendAvailableAtMs, snapshot.serverNowMs, verification.receivedAtMs, nowMs);
  return {
    status: snapshot.status,
    delivery: challenge.deliveryStatus,
    challengeVersion: challenge.challengeVersion,
    attemptsRemaining: challenge.attemptsRemaining,
    codeExpired: snapshot.status === 'expired' || challenge.deliveryStatus === 'expired',
    grantExpired,
    resendInSeconds,
    canResendNow: challenge.canResend && (resendInSeconds === null || resendInSeconds <= 0),
  };
};

/** Detects a rejected code from a server-reported drop in attempts remaining. */
export const detectInvalidAttempt = (previousAttempts: number | null, nextAttempts: number | null): boolean =>
  previousAttempts !== null && nextAttempts !== null && nextAttempts < previousAttempts;

/** Builds a validated confirm payload bound to the snapshot challenge version. */
export const buildConfirmSubmission = (
  verification: ActiveVerification,
  code: string,
): ConfirmCodeSubmission | null => {
  const snapshot = verification.snapshot;
  if (snapshot.status === 'verified' || snapshot.status === 'invalidated') return null;
  const body = DemoVerificationOperations.confirm.body.safeParse({
    expectedChallengeVersion: snapshot.challenge.challengeVersion,
    code,
  });
  if (!body.success) return null;
  const version = snapshot.challenge.challengeVersion;
  return { body: body.data, intent: intentKeyFor(verification.confirmIntent, `${verification.verificationId}:${version}:${code}`) };
};

/** Builds a validated resend payload bound to the snapshot challenge version. */
export const buildResendSubmission = (verification: ActiveVerification): ResendCodeSubmission | null => {
  const snapshot = verification.snapshot;
  if (snapshot.status === 'verified' || snapshot.status === 'invalidated') return null;
  const version = snapshot.challenge.challengeVersion;
  return {
    body: DemoVerificationOperations.resend.body.parse({ expectedChallengeVersion: version }),
    intent: intentKeyFor(verification.resendIntent, `${verification.verificationId}:${version}:resend`),
  };
};

/** Builds the change-number invalidation intent for the active verification. */
export const buildInvalidateSubmission = (verification: ActiveVerification): VerificationIntent =>
  intentKeyFor(verification.invalidateIntent, `${verification.verificationId}:invalidate`);

/**
 * Plans the change-number transition by building the pending invalidation
 * record before the active verification is discarded, so the A16 transport
 * can dispatch it once live submission exists.
 */
export const planChangeNumber = (
  verification: ActiveVerification | null,
): PendingVerificationInvalidation | null => {
  if (verification === null) return null;
  return {
    verificationId: verification.verificationId,
    phone: verification.phone,
    intent: buildInvalidateSubmission(verification),
  };
};

/** Derives the session path for a verification from the shared contract paths. */
export const verificationSessionPath = (verificationId: string): string => {
  const params = DemoVerificationOperations.status.params.parse({ verificationId });
  return `${DemoVerificationOperations.create.path}/${encodeURIComponent(params.verificationId)}`;
};

/** Builds validated session headers carrying grant, challenge token, and key. */
export const buildSessionHeaders = (
  grant: string,
  turnstileToken: string,
  idempotencyKey: string,
): DemoVerificationSessionHeaders | null => {
  const headers = DemoVerificationOperations.confirm.headers.safeParse({
    authorization: `Bearer ${grant}`,
    'cf-turnstile-response': turnstileToken,
    'idempotency-key': idempotencyKey,
  });
  return headers.success ? headers.data : null;
};

/** Applies a fresh snapshot, dropping intent keys bound to a retired challenge. */
export const refreshVerificationSnapshot = (
  verification: ActiveVerification,
  snapshot: DemoVerificationSnapshot,
  receivedAtMs: number,
): ActiveVerification => {
  const previous = verification.snapshot;
  const retired = previous.status !== 'verified' && previous.status !== 'invalidated'
    && snapshot.status !== 'verified' && snapshot.status !== 'invalidated'
    && snapshot.challenge.challengeVersion !== previous.challenge.challengeVersion;
  return {
    ...verification,
    snapshot,
    receivedAtMs,
    confirmIntent: retired ? null : verification.confirmIntent,
    resendIntent: retired ? null : verification.resendIntent,
  };
};

/** Routes the modal to the step owned by the current verification snapshot. */
export const stepForVerification = (snapshot: DemoVerificationSnapshot | null): VerificationStepId => {
  if (snapshot === null || snapshot.status === 'invalidated') return 'confirm';
  if (snapshot.status === 'verified') return 'call';
  return 'code';
};

/** Returns a draft that drops the old consent binding for a new verification. */
export const changeNumberDraft = (draft: VerificationDraft): VerificationDraft => ({ ...draft, consent: false });
