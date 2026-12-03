import { translate, type Locale } from '@djaveb/i18n';
import { useEffect, useRef } from 'react';
import type { UnavailableCallHandoff } from '../types.ts';

const reasonKeys = {
  CALL_DISPATCH_DISABLED: 'landingVerifyReasonCallDispatchDisabled',
  GATEWAY_UNAVAILABLE: 'landingVerifyReasonGatewayUnavailable',
  SPEND_LIMIT_REACHED: 'landingVerifyReasonSpendLimitReached',
  CALL_QUOTA_EXHAUSTED: 'landingVerifyReasonCallQuotaExhausted',
  CALL_POLICY_DENIED: 'landingVerifyReasonCallPolicyDenied',
} as const;

export const CallHandoffStep = ({
  locale,
  handoff,
  onDone,
}: {
  locale: Locale;
  handoff: UnavailableCallHandoff;
  onDone: () => void;
}) => {
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  return (
    <div data-testid="call-handoff" data-reason-code={handoff.reasonCode}>
      <h3 ref={titleRef} tabIndex={-1} className="text-lg font-bold text-emerald-950 focus:outline-none">
        {translate(locale, 'landingVerifyCallUnavailableTitle')}
      </h3>
      <div role="status" className="mt-3 rounded-md border border-emerald-800/25 bg-emerald-50 px-3 py-2.5">
        <p className="text-xs leading-relaxed font-medium text-emerald-950">
          {translate(locale, reasonKeys[handoff.reasonCode])}
        </p>
      </div>
      <button
        type="button"
        onClick={onDone}
        className="mt-4 rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
      >
        {translate(locale, 'landingVerifyClose')}
      </button>
    </div>
  );
};
