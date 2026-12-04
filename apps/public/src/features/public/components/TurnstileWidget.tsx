import { translate, type Locale } from '@djaveb/i18n';
import { useEffect } from 'react';
import type { DemoVerificationTurnstileConfig } from '../api.ts';
import { useTurnstileController } from '../use-turnstile-controller.ts';

export const TurnstileWidget = ({
  locale,
  configuration,
  resetSignal,
  onTokenChange,
}: {
  locale: Locale;
  configuration: DemoVerificationTurnstileConfig | null;
  resetSignal: number;
  onTokenChange: (token: string) => void;
}) => {
  const { status, token, containerRef, retry, reset } = useTurnstileController(configuration, locale);

  useEffect(() => {
    onTokenChange(token);
  }, [token, onTokenChange]);

  useEffect(() => {
    if (resetSignal > 0) reset();
  }, [resetSignal, reset]);

  const canRetry = configuration !== null && (status === 'error' || status === 'expired');

  return (
    <section aria-labelledby="verify-turnstile-title" className="mt-4">
      <h3 id="verify-turnstile-title" className="text-xs font-semibold text-emerald-950">
        {translate(locale, 'landingVerifySecurityTitle')}
      </h3>
      <div
        ref={containerRef}
        id="verify-turnstile"
        data-testid="turnstile-widget"
        data-status={status}
        dir="ltr"
        className="mt-2 flex min-h-16 items-center justify-center rounded-md border border-emerald-950/10 bg-emerald-950/[0.03]"
      />
      <div aria-live="polite" className="mt-2">
        {status === 'loading' ? (
          <p role="status" className="text-xs text-emerald-950/70">
            {translate(locale, 'landingVerifySecurityLoading')}
          </p>
        ) : null}
        {status === 'ready' ? (
          <p role="status" className="text-xs text-emerald-950/70">
            {translate(locale, 'landingVerifySecurityReady')}
          </p>
        ) : null}
        {status === 'verified' ? (
          <p role="status" className="text-xs font-medium text-emerald-700">
            {translate(locale, 'landingVerifySecurityVerified')}
          </p>
        ) : null}
        {status === 'error' ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {translate(locale, 'landingVerifySecurityError')}
          </p>
        ) : null}
        {status === 'expired' ? (
          <p role="alert" className="text-xs font-medium text-red-700">
            {translate(locale, 'landingVerifySecurityExpired')}
          </p>
        ) : null}
        {status === 'unavailable' ? (
          <p role="status" className="text-xs text-emerald-950/70">
            {translate(locale, 'landingVerifySecurityUnavailable')}
          </p>
        ) : null}
      </div>
      {canRetry ? (
        <button
          type="button"
          onClick={retry}
          className="mt-2 rounded-md border border-emerald-800 px-4 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-50"
        >
          {translate(locale, 'landingVerifySecurityRetry')}
        </button>
      ) : null}
    </section>
  );
};
