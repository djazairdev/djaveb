import { DemoCallRequestSchema } from '@djaveb/api-client';
import { translate, type Locale } from '@djaveb/i18n';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { demoVerificationApi, type DemoVerificationTurnstileConfig } from '../api.ts';
import { useVerificationModal } from '../hooks.ts';
import type { VerificationCallLanguage, VerificationCallType, VerificationCreateResult } from '../types.ts';
import djLogo from '../../../assets/dj-logo.png';
import { VerificationModal } from './VerificationModal';

const languageOptions: ReadonlyArray<{ value: VerificationCallLanguage; labelKey: 'landingDemoCallLanguageDarija' | 'landingDemoCallLanguageArabic' | 'landingDemoCallLanguageFrench' }> = [
  { value: 'darija', labelKey: 'landingDemoCallLanguageDarija' },
  { value: 'arabic', labelKey: 'landingDemoCallLanguageArabic' },
  { value: 'french', labelKey: 'landingDemoCallLanguageFrench' },
];

export const CallMeForm = ({ locale }: { locale: Locale }) => {
  const [callType, setCallType] = useState<VerificationCallType>('order-confirmation');
  const [callLanguage, setCallLanguage] = useState<VerificationCallLanguage>('darija');
  const [phone, setPhone] = useState('');
  const [phoneError, setPhoneError] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const turnstileConfigRequestRef = useRef<Promise<DemoVerificationTurnstileConfig> | null>(null);
  const languageRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const { session, open, close, updateDraft, storeIntent, storeCreateIntent, changeNumber, attachVerification, updateSnapshot, clearPendingInvalidation } = useVerificationModal();
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const [turnstileConfig, setTurnstileConfig] = useState<DemoVerificationTurnstileConfig | null>(null);
  const [turnstileConfigFailed, setTurnstileConfigFailed] = useState(false);
  const [requestFailed, setRequestFailed] = useState(false);

  useEffect(() => {
    if (session === null || turnstileConfig !== null) return;
    let current = true;
    turnstileConfigRequestRef.current ??= demoVerificationApi.getDemoVerificationTurnstileConfig();
    void turnstileConfigRequestRef.current.then((configuration) => {
      if (current) setTurnstileConfig(configuration);
    }).catch(() => {
      turnstileConfigRequestRef.current = null;
      if (current) setTurnstileConfigFailed(true);
    });
    return () => { current = false; };
  }, [session, turnstileConfig]);

  const createVerification = useCallback(async (input: { request: import('@djaveb/api-client').DemoVerificationCreateRequest; token: string; idempotencyKey: string }): Promise<VerificationCreateResult> => {
    setRequestFailed(false);
    try {
      const pending = sessionRef.current?.pendingInvalidation;
      if (pending !== null && pending !== undefined) {
        await demoVerificationApi.invalidateDemoVerification(pending.verificationId, pending.grant, input.token, pending.intent.key);
        clearPendingInvalidation();
        return 'fresh_challenge_required';
      }
      const response = await demoVerificationApi.createDemoVerification(input.request, input.token, input.idempotencyKey);
      attachVerification({
        phone: input.request.phone,
        verificationId: response.snapshot.verificationId,
        grant: response.grant,
        snapshot: response.snapshot,
        receivedAtMs: Date.now(),
        confirmIntent: null,
        resendIntent: null,
        invalidateIntent: null,
      });
      return 'created';
    } catch (error) {
      setRequestFailed(true);
      throw error;
    }
  }, [clearPendingInvalidation, attachVerification]);

  const confirmVerification = useCallback(async (input: { code: string; challengeVersion: number; token: string; intent: { fingerprint: string; key: string } }) => {
    if (session?.verification === null || session?.verification === undefined) return;
    try {
      const response = await demoVerificationApi.confirmDemoVerification(
        session.verification.verificationId,
        session.verification.grant,
        { code: input.code, expectedChallengeVersion: input.challengeVersion },
        input.token,
        input.intent.key,
      );
      setRequestFailed(false);
      updateSnapshot(response.snapshot);
    } catch (error) {
      setRequestFailed(true);
      throw error;
    }
  }, [session, updateSnapshot]);

  const resendVerification = useCallback(async (input: { challengeVersion: number; token: string; intent: { fingerprint: string; key: string } }) => {
    if (session?.verification === null || session?.verification === undefined) return;
    try {
      const response = await demoVerificationApi.resendDemoVerification(
        session.verification.verificationId,
        session.verification.grant,
        input.challengeVersion,
        input.token,
        input.intent.key,
      );
      setRequestFailed(false);
      updateSnapshot(response.snapshot);
    } catch (error) {
      setRequestFailed(true);
      throw error;
    }
  }, [session, updateSnapshot]);

  const refreshVerification = useCallback(async () => {
    const verification = sessionRef.current?.verification;
    if (verification === null || verification === undefined) return;
    const response = await demoVerificationApi.getDemoVerification(verification.verificationId, verification.grant);
    updateSnapshot(response.snapshot);
  }, [updateSnapshot]);

  const selectedIndex = languageOptions.findIndex((option) => option.value === callLanguage);

  const focusLanguage = (index: number) => {
    const clamped = (index + languageOptions.length) % languageOptions.length;
    const option = languageOptions[clamped];
    if (option === undefined) return;
    setCallLanguage(option.value);
    languageRefs.current[clamped]?.focus();
  };

  const handleLanguageKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      focusLanguage(selectedIndex + 1);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      focusLanguage(selectedIndex - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusLanguage(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusLanguage(languageOptions.length - 1);
    }
  };

  const closeModal = useCallback(() => {
    close();
    submitRef.current?.focus();
  }, [close]);

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = DemoCallRequestSchema.safeParse({
      callType,
      callLanguage,
      phone,
      consent: true,
    });
    if (!result.success) {
      setPhoneError(true);
      phoneRef.current?.focus();
      return;
    }
    setPhoneError(false);
    open({ locale, callType, callLanguage, phone: result.data.phone });
  };

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-[18px] bg-transparent text-white lg:[zoom:2]">
      <form noValidate onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 lg:p-3">
        <img src={djLogo} alt="Djaveb" width={2170} height={725} className="mx-auto h-auto w-56 lg:w-36 xl:w-44" />
        <h2 className="mt-4 text-center text-2xl leading-snug font-bold lg:text-lg xl:text-xl">
          {translate(locale, 'landingDemoCallTitle')}
        </h2>
        <p className="mt-1 text-center text-xs leading-relaxed text-balance text-white/85 lg:text-[12px] lg:leading-relaxed">
          {translate(locale, 'landingDemoCallSubtitle')}
        </p>
        <label htmlFor="demo-call-type" className="mt-4 text-xs font-semibold lg:text-[11px]">
          {translate(locale, 'landingDemoCallTypeLabel')}
        </label>
        <select
          id="demo-call-type"
          value={callType}
          onChange={(event) => {
            if (event.target.value === 'order-confirmation') setCallType(event.target.value);
          }}
          className="mt-1 w-full rounded-md border border-white/20 bg-white/10 px-2 py-2 text-sm text-white lg:py-1.5 lg:text-xs"
        >
          <option value="order-confirmation">{translate(locale, 'landingDemoCallTypeOrderConfirmation')}</option>
        </select>
        <span id="demo-call-language-label" className="mt-3 text-xs font-semibold lg:text-[11px]">
          {translate(locale, 'landingDemoCallLanguageLabel')}
        </span>
        <div
          role="radiogroup"
          aria-labelledby="demo-call-language-label"
          onKeyDown={handleLanguageKeyDown}
          className="mt-1 flex rounded-lg bg-white/10 p-1"
        >
          {languageOptions.map((option, index) => {
            const isSelected = option.value === callLanguage;
            return (
              <button
                key={option.value}
                ref={(element) => {
                  languageRefs.current[index] = element;
                }}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => setCallLanguage(option.value)}
                className={isSelected ? 'flex-1 rounded-md bg-blue-600 px-1 py-1.5 text-[11px] font-semibold text-white lg:text-[10px]' : 'flex-1 rounded-md px-1 py-1.5 text-[11px] font-medium text-white/70 hover:text-white lg:text-[10px]'}
              >
                {translate(locale, option.labelKey)}
              </button>
            );
          })}
        </div>
        <label htmlFor="demo-call-phone" className="mt-3 text-xs font-semibold lg:text-[11px]">
          {translate(locale, 'landingDemoCallPhoneLabel')}
        </label>
        <div dir="ltr" className="mt-1 flex overflow-hidden rounded-md border border-white/20 bg-white/10 focus-within:border-cyan-300">
          <span className="flex items-center bg-white/15 px-2 text-sm font-semibold text-white lg:text-xs">+213</span>
          <input
            ref={phoneRef}
            id="demo-call-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            dir="ltr"
            value={phone}
            onChange={(event) => {
              setPhone(event.target.value);
              if (phoneError) setPhoneError(false);
            }}
            placeholder={translate(locale, 'landingDemoCallPhonePlaceholder')}
            aria-invalid={phoneError}
            aria-describedby={phoneError ? 'demo-call-phone-hint demo-call-phone-error' : 'demo-call-phone-hint'}
            className="min-w-0 flex-1 bg-transparent px-2 py-2 text-left text-sm text-white placeholder:text-white/40 focus:outline-none lg:py-1.5 lg:text-xs"
          />
        </div>
        <p id="demo-call-phone-hint" className="mt-1 text-[11px] leading-relaxed text-white/75 [unicode-bidi:isolate] lg:text-[11px]">
          {translate(locale, 'landingDemoCallPhoneHint')}
        </p>
        {phoneError ? (
          <p id="demo-call-phone-error" role="alert" className="mt-1 text-[11px] font-medium text-red-300 lg:text-[10px]">
            {translate(locale, 'landingDemoCallPhoneError')}
          </p>
        ) : null}
        <button ref={submitRef} type="submit" className="mt-4 w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 lg:py-2 lg:text-xs">
          {translate(locale, 'landingDemoCallSubmit')}
        </button>
        <p className="mt-2 text-center text-[11px] text-white/60 lg:text-[10px]">
          {translate(locale, 'landingDemoCallNote')}
        </p>
      </form>
      {session === null ? null : (
        <VerificationModal
          locale={locale}
          draft={session.draft}
          turnstileConfig={turnstileConfig}
          verification={session.verification}
          pendingInvalidation={session.pendingInvalidation}
          onDraftChange={updateDraft}
          onStoreIntent={storeIntent}
          createIntent={session.createIntent}
          onStoreCreateIntent={storeCreateIntent}
          onCreate={createVerification}
          onConfirm={confirmVerification}
          onResend={resendVerification}
          onRefresh={refreshVerification}
          isSubmitting={false}
          requestFailed={requestFailed || turnstileConfigFailed}
          onRestartVerification={changeNumber}
          onClose={closeModal}
        />
      )}
    </div>
  );
};
