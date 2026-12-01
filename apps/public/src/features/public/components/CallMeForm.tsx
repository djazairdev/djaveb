import { DemoCallRequestSchema } from '@djaveb/api-client';
import { translate, type Locale } from '@djaveb/i18n';
import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import djLogo from '../../../assets/dj-logo.png';

type CallLanguage = 'darija' | 'arabic' | 'french';

const languageOptions: ReadonlyArray<{ value: CallLanguage; labelKey: 'landingDemoCallLanguageDarija' | 'landingDemoCallLanguageArabic' | 'landingDemoCallLanguageFrench' }> = [
  { value: 'darija', labelKey: 'landingDemoCallLanguageDarija' },
  { value: 'arabic', labelKey: 'landingDemoCallLanguageArabic' },
  { value: 'french', labelKey: 'landingDemoCallLanguageFrench' },
];

export const CallMeForm = ({ locale }: { locale: Locale }) => {
  const [callLanguage, setCallLanguage] = useState<CallLanguage>('darija');
  const [phone, setPhone] = useState('');
  const [consent, setConsent] = useState(false);
  const [phoneError, setPhoneError] = useState(false);
  const [consentError, setConsentError] = useState(false);
  const [showUnavailable, setShowUnavailable] = useState(false);
  const phoneRef = useRef<HTMLInputElement>(null);
  const consentRef = useRef<HTMLInputElement>(null);
  const languageRefs = useRef<Array<HTMLButtonElement | null>>([]);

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

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const result = DemoCallRequestSchema.safeParse({
      callType: 'order-confirmation',
      callLanguage,
      phone,
      consent,
    });
    if (result.success) {
      setPhoneError(false);
      setConsentError(false);
      setShowUnavailable(true);
      return;
    }
    let nextPhoneError = false;
    let nextConsentError = false;
    for (const issue of result.error.issues) {
      if (issue.path[0] === 'phone') nextPhoneError = true;
      if (issue.path[0] === 'consent') nextConsentError = true;
    }
    if (!nextPhoneError && !nextConsentError) nextPhoneError = true;
    setPhoneError(nextPhoneError);
    setConsentError(nextConsentError);
    setShowUnavailable(false);
    if (nextPhoneError) phoneRef.current?.focus();
    else if (nextConsentError) consentRef.current?.focus();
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
          defaultValue="order-confirmation"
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
        <div className="mt-3 flex items-start gap-2">
          <input
            ref={consentRef}
            id="demo-call-consent"
            type="checkbox"
            checked={consent}
            onChange={(event) => {
              setConsent(event.target.checked);
              if (consentError) setConsentError(false);
            }}
            aria-invalid={consentError}
            aria-describedby={consentError ? 'demo-call-consent-error' : undefined}
            className="mt-0.5 h-4 w-4 shrink-0 accent-blue-600"
          />
          <label htmlFor="demo-call-consent" className="flex-1 text-[11px] leading-relaxed text-balance text-white/90 lg:text-[11px]">
            {translate(locale, 'landingDemoCallConsentLabel')}
          </label>
        </div>
        {consentError ? (
          <p id="demo-call-consent-error" role="alert" className="mt-1 text-[11px] font-medium text-red-300 lg:text-[10px]">
            {translate(locale, 'landingDemoCallConsentError')}
          </p>
        ) : null}
        <button type="submit" className="mt-4 w-full rounded-md bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500 lg:py-2 lg:text-xs">
          {translate(locale, 'landingDemoCallSubmit')}
        </button>
        <p className="mt-2 rounded-md border border-amber-300/30 bg-amber-400/10 px-2 py-1.5 text-center text-[11px] leading-relaxed text-amber-100 lg:text-[10px]">
          {translate(locale, 'landingDemoCallUnavailableNotice')}
        </p>
        <p className="mt-2 text-center text-[11px] text-white/60 lg:text-[10px]">
          {translate(locale, 'landingDemoCallNote')}
        </p>
        {showUnavailable ? (
          <div role="status" className="mt-3 rounded-md border border-white/20 bg-white/10 px-3 py-2.5">
            <p className="text-xs font-bold lg:text-[11px]">{translate(locale, 'landingDemoCallUnavailableTitle')}</p>
            <p className="mt-1 text-[11px] leading-relaxed text-white/85 lg:text-[10px]">
              {translate(locale, 'landingDemoCallUnavailableBody')}
            </p>
          </div>
        ) : null}
      </form>
    </div>
  );
};
