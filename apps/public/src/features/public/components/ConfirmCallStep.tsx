import { translate, type Locale } from '@djaveb/i18n';
import { useRef, useState, type FormEvent } from 'react';
import { buildVerificationSubmission, demoVerificationServiceStatus, toNationalDisplay } from '../api.ts';
import type {
  VerificationCallLanguage,
  VerificationCallType,
  VerificationDraft,
} from '../types.ts';
import { TurnstileWidget } from './TurnstileWidget';

const templateLabels: Record<VerificationCallType, 'landingDemoCallTypeOrderConfirmation'> = {
  'order-confirmation': 'landingDemoCallTypeOrderConfirmation',
};

const languageLabels: Record<
  VerificationCallLanguage,
  'landingDemoCallLanguageDarija' | 'landingDemoCallLanguageArabic' | 'landingDemoCallLanguageFrench'
> = {
  darija: 'landingDemoCallLanguageDarija',
  arabic: 'landingDemoCallLanguageArabic',
  french: 'landingDemoCallLanguageFrench',
};

export const ConfirmCallStep = ({
  locale,
  draft,
  turnstileSiteKey,
  onDraftChange,
  onCancel,
}: {
  locale: Locale;
  draft: VerificationDraft;
  turnstileSiteKey: string | null;
  onDraftChange: (patch: Partial<VerificationDraft>) => void;
  onCancel: () => void;
}) => {
  const [token, setToken] = useState('');
  const [numberTouched, setNumberTouched] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [submitCount, setSubmitCount] = useState(0);
  const numberRef = useRef<HTMLInputElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);

  const submission = buildVerificationSubmission(draft, token);
  const showNumberError = numberTouched && submission.status === 'blocked' && submission.phoneIssue;
  const showConsentError = submitAttempted && !draft.consent;
  const normalizedPhone = submission.status === 'ready' ? submission.request.phone : submission.normalizedPhone;

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSubmitAttempted(true);
    setNumberTouched(true);
    if (submission.status === 'blocked') {
      if (submission.phoneIssue) numberRef.current?.focus();
      else if (submission.consentIssue) consentRef.current?.focus();
      return;
    }
    setSubmitCount((current) => current + 1);
    if (demoVerificationServiceStatus() === 'unavailable') setSubmitFailed(true);
  };

  return (
    <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
      <h3 className="text-lg font-bold text-emerald-950">
        {translate(locale, 'landingVerifyConfirmTitle')}
      </h3>
      <p className="mt-1 text-sm text-emerald-950/70">
        {translate(locale, 'landingVerifyConfirmIntro')}
      </p>
      <dl className="mt-4 grid grid-cols-2 gap-3">
        <div className="rounded-md border border-emerald-950/10 bg-emerald-950/[0.03] px-3 py-2">
          <dt className="text-[11px] font-semibold tracking-wide text-emerald-950/60 uppercase">
            {translate(locale, 'landingVerifyTemplateLabel')}
          </dt>
          <dd className="mt-0.5 text-sm font-semibold text-emerald-950">
            {translate(locale, templateLabels[draft.callType])}
          </dd>
        </div>
        <div className="rounded-md border border-emerald-950/10 bg-emerald-950/[0.03] px-3 py-2">
          <dt className="text-[11px] font-semibold tracking-wide text-emerald-950/60 uppercase">
            {translate(locale, 'landingVerifyLanguageLabel')}
          </dt>
          <dd className="mt-0.5 text-sm font-semibold text-emerald-950">
            {translate(locale, languageLabels[draft.callLanguage])}
          </dd>
        </div>
      </dl>
      <label htmlFor="verify-number" className="mt-4 text-xs font-semibold text-emerald-950">
        {translate(locale, 'landingVerifyNumberLabel')}
      </label>
      <div dir="ltr" className="mt-1 flex overflow-hidden rounded-md border border-emerald-950/20 bg-white focus-within:border-emerald-700">
        <span aria-hidden="true" className="flex items-center bg-emerald-950/[0.06] px-2 text-sm font-semibold text-emerald-950">+213</span>
        <input
          ref={numberRef}
          id="verify-number"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          dir="ltr"
          value={toNationalDisplay(draft.phone)}
          onChange={(event) => {
            onDraftChange({ phone: event.target.value });
          }}
          onBlur={() => {
            setNumberTouched(true);
          }}
          aria-invalid={showNumberError}
          aria-describedby={showNumberError ? 'verify-number-error' : normalizedPhone === null ? undefined : 'verify-number-summary'}
          className="min-w-0 flex-1 bg-transparent px-2 py-2 text-left text-sm text-emerald-950 focus:outline-none"
        />
      </div>
      {showNumberError ? (
        <p id="verify-number-error" role="alert" className="mt-1 text-xs font-medium text-red-700">
          {translate(locale, 'landingDemoCallPhoneError')}
        </p>
      ) : null}
      {!showNumberError && normalizedPhone !== null ? (
        <p id="verify-number-summary" role="status" dir="ltr" className="mt-1 text-xs text-emerald-950/70 [unicode-bidi:isolate]">
          {translate(locale, 'landingVerifyNormalizedTo', { phone: normalizedPhone })}
        </p>
      ) : null}
      <div className="mt-4 flex items-start gap-2">
        <input
          ref={consentRef}
          id="verify-consent"
          type="checkbox"
          checked={draft.consent}
          onChange={(event) => {
            onDraftChange({ consent: event.target.checked });
          }}
          aria-invalid={showConsentError}
          aria-describedby={showConsentError ? 'verify-consent-error' : 'verify-carrier-charges'}
          className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-800"
        />
        <label htmlFor="verify-consent" className="flex-1 text-xs leading-relaxed text-balance text-emerald-950">
          {translate(locale, 'landingVerifyConsentLabel')}
        </label>
      </div>
      {showConsentError ? (
        <p id="verify-consent-error" role="alert" className="mt-1 text-xs font-medium text-red-700">
          {translate(locale, 'landingDemoCallConsentError')}
        </p>
      ) : null}
      <p id="verify-carrier-charges" className="mt-2 text-xs leading-relaxed text-emerald-950/70">
        {translate(locale, 'landingVerifyCarrierCharges')}
      </p>
      <TurnstileWidget locale={locale} siteKey={turnstileSiteKey} resetSignal={submitCount} onTokenChange={setToken} />
      <div className="mt-4 rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2.5">
        <p className="text-xs font-bold text-amber-900">{translate(locale, 'landingVerifyServiceUnavailableTitle')}</p>
        <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
          {translate(locale, 'landingVerifyServiceUnavailableBody')}
        </p>
      </div>
      {submitFailed ? (
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs font-bold text-red-800">{translate(locale, 'landingVerifyServiceUnavailableTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-red-800/80">
            {translate(locale, 'landingVerifyServiceUnavailableBody')}
          </p>
        </div>
      ) : null}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <button
          type="button"
          id="verify-cancel"
          onClick={onCancel}
          className="rounded-md border border-emerald-950/20 px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-950/5"
        >
          {translate(locale, 'landingVerifyCancel')}
        </button>
        <button
          type="submit"
          id="verify-send"
          aria-describedby="verify-carrier-charges"
          className="rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingVerifySendCode')}
        </button>
      </div>
    </form>
  );
};
