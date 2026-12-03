import { translate, type Locale } from '@djaveb/i18n';
import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import {
  buildConfirmSubmission,
  buildResendSubmission,
  demoVerificationServiceStatus,
  describeVerificationCode,
  detectInvalidAttempt,
  isOtpCodeComplete,
  isolateLtr,
  reduceOtpCode,
  shouldAutoSubmitOtpInput,
} from '../api.ts';
import { useNowMs } from '../hooks.ts';
import type { ActiveVerification, VerificationIntent, VerificationIntentKind } from '../types.ts';

const deliveryKeys = {
  pending: 'landingVerifyDeliveryPending',
  sent: 'landingVerifyDeliverySent',
  failed: 'landingVerifyDeliveryFailed',
  expired: 'landingVerifyCodeExpired',
  ambiguous: 'landingVerifyDeliveryAmbiguous',
} as const;

export const OtpCodeStep = ({
  locale,
  verification,
  onStoreIntent,
  onRestartVerification,
}: {
  locale: Locale;
  verification: ActiveVerification;
  onStoreIntent: (kind: VerificationIntentKind, intent: VerificationIntent) => void;
  onRestartVerification: () => void;
}) => {
  const [code, dispatchCode] = useReducer(reduceOtpCode, { digits: '' });
  const nowMs = useNowMs();
  const view = describeVerificationCode(verification, nowMs);
  const [inFlight, setInFlight] = useState(false);
  const [unavailableAttempt, setUnavailableAttempt] = useState(false);
  const [invalidNotice, setInvalidNotice] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const submittedRef = useRef<string | null>(null);
  const attemptsRef = useRef<number | null>(null);
  const versionRef = useRef<number | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (versionRef.current !== null && view.challengeVersion !== versionRef.current) {
      versionRef.current = view.challengeVersion;
      attemptsRef.current = view.attemptsRemaining;
      submittedRef.current = null;
      setInvalidNotice(false);
      setUnavailableAttempt(false);
      dispatchCode({ type: 'clear' });
      return;
    }
    versionRef.current = view.challengeVersion;
    if (detectInvalidAttempt(attemptsRef.current, view.attemptsRemaining)) {
      attemptsRef.current = view.attemptsRemaining;
      submittedRef.current = null;
      setInvalidNotice(true);
      dispatchCode({ type: 'clear' });
      return;
    }
    attemptsRef.current = view.attemptsRemaining;
  }, [view.challengeVersion, view.attemptsRemaining]);

  const complete = isOtpCodeComplete(code);

  const submitCode = (digits: string) => {
    if (inFlight || !isOtpCodeComplete({ digits })) return;
    setInFlight(true);
    try {
      const submission = buildConfirmSubmission(verification, digits);
      if (submission === null) return;
      submittedRef.current = digits;
      onStoreIntent('confirm', submission.intent);
      if (demoVerificationServiceStatus() === 'unavailable') setUnavailableAttempt(true);
    } finally {
      setInFlight(false);
    }
  };

  const handleInput = (value: string) => {
    const next = reduceOtpCode(code, { type: 'change', value });
    dispatchCode({ type: 'change', value });
    if (shouldAutoSubmitOtpInput(submittedRef.current, next)) submitCode(next.digits);
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (complete) submitCode(code.digits);
  };

  const resendCode = () => {
    if (inFlight || !view.canResendNow) return;
    setInFlight(true);
    try {
      const submission = buildResendSubmission(verification);
      if (submission === null) return;
      onStoreIntent('resend', submission.intent);
      if (demoVerificationServiceStatus() === 'unavailable') setUnavailableAttempt(true);
    } finally {
      setInFlight(false);
    }
  };

  if (view.grantExpired) {
    return (
      <div>
        <h3 className="text-lg font-bold text-emerald-950">
          {translate(locale, 'landingVerifyCodeTitle')}
        </h3>
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed font-medium text-red-800">
            {translate(locale, 'landingVerifySessionExpired')}
          </p>
        </div>
        <button
          type="button"
          onClick={onRestartVerification}
          className="mt-4 rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingVerifyCancel')}
        </button>
      </div>
    );
  }

  if (view.status === 'exhausted') {
    return (
      <div>
        <h3 className="text-lg font-bold text-emerald-950">
          {translate(locale, 'landingVerifyCodeTitle')}
        </h3>
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed font-medium text-red-800">
            {translate(locale, 'landingVerifyCodeExhausted')}
          </p>
        </div>
        <button
          type="button"
          onClick={onRestartVerification}
          className="mt-4 rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingVerifyCancel')}
        </button>
      </div>
    );
  }

  const showCountdown = !view.canResendNow && (view.resendInSeconds ?? 0) > 0;

  return (
    <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <h3 className="text-lg font-bold text-emerald-950">
        {translate(locale, 'landingVerifyCodeTitle')}
      </h3>
      <p className="mt-1 text-sm text-emerald-950/70">
        {translate(locale, 'landingVerifyCodeIntro', { phone: isolateLtr(verification.phone) })}
      </p>
      {view.delivery === null ? null : (
        <p role="status" data-testid="otp-delivery" className="mt-2 text-xs font-medium text-emerald-900">
          {translate(locale, deliveryKeys[view.delivery], { phone: isolateLtr(verification.phone) })}
        </p>
      )}
      {view.attemptsRemaining === null ? null : (
        <p role="status" className="mt-1 text-xs text-emerald-950/70">
          {translate(locale, 'landingVerifyAttemptsRemaining', { remaining: String(view.attemptsRemaining) })}
        </p>
      )}
      <label htmlFor="otp-code" className="mt-4 text-xs font-semibold text-emerald-950">
        {translate(locale, 'landingVerifyCodeLabel')}
      </label>
      <input
        ref={inputRef}
        id="otp-code"
        type="text"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        autoCorrect="off"
        autoCapitalize="off"
        spellCheck={false}
        dir="ltr"
        value={code.digits}
        disabled={inFlight}
        onChange={(event) => {
          handleInput(event.target.value);
        }}
        aria-invalid={invalidNotice}
        aria-describedby="otp-status"
        data-testid="otp-code-input"
        className="djaveb-otp-input mt-2 rounded-md border border-emerald-950/20 bg-white"
      />
      <div id="otp-status" aria-live="polite" className="mt-2">
        {invalidNotice ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {translate(locale, 'landingVerifyCodeInvalid')}
          </p>
        ) : null}
        {!invalidNotice && view.codeExpired ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {translate(locale, 'landingVerifyCodeExpired')}
          </p>
        ) : null}
      </div>
      <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2.5">
        <p className="text-xs font-bold text-amber-900">{translate(locale, 'landingVerifyServiceUnavailableTitle')}</p>
        <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
          {translate(locale, 'landingVerifyServiceUnavailableBody')}
        </p>
      </div>
      {unavailableAttempt ? (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs font-bold text-red-800">{translate(locale, 'landingVerifyServiceUnavailableTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-red-800/80">
            {translate(locale, 'landingVerifyServiceUnavailableBody')}
          </p>
        </div>
      ) : null}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={resendCode}
          disabled={!view.canResendNow || inFlight}
          data-testid="otp-resend"
          className="rounded-md border border-emerald-950/20 px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-950/5 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {translate(locale, 'landingVerifyResendCode')}
        </button>
        <button
          type="submit"
          disabled={!complete || inFlight}
          data-testid="otp-verify"
          className="rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {translate(locale, 'landingVerifyVerifyCode')}
        </button>
      </div>
      {showCountdown ? (
        <p role="status" className="mt-2 text-center text-xs text-emerald-950/70 sm:text-right">
          {translate(locale, 'landingVerifyResendCountdown', { seconds: String(view.resendInSeconds ?? 0) })}
        </p>
      ) : null}
      <button
        type="button"
        onClick={onRestartVerification}
        data-testid="otp-change-number"
        className="mt-3 rounded-md px-4 py-2 text-sm font-semibold text-emerald-900 underline-offset-2 hover:underline"
      >
        {translate(locale, 'landingVerifyChangeNumber')}
      </button>
    </form>
  );
};
