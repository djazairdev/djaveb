import { translate, type Locale } from '@djaveb/i18n';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { stepForVerification, type DemoVerificationTurnstileConfig } from '../api.ts';
import { useCallStatusPoll } from '../call-status.ts';
import type { ActiveVerification, PendingVerificationInvalidation, VerificationDraft, VerificationIntent, VerificationIntentKind, VerificationStepId } from '../types.ts';
import { CallHandoffStep } from './CallHandoffStep';
import { CallStatusStep } from './CallStatusStep';
import { ConfirmCallStep } from './ConfirmCallStep';
import { FeedbackStep } from './FeedbackStep';
import { OtpCodeStep } from './OtpCodeStep';

const steps: ReadonlyArray<{
  id: VerificationStepId;
  labelKey:
    | 'landingVerifyStepConfirm'
    | 'landingVerifyStepCode'
    | 'landingVerifyStepCall'
    | 'landingVerifyStepFeedback';
}> = [
  { id: 'confirm', labelKey: 'landingVerifyStepConfirm' },
  { id: 'code', labelKey: 'landingVerifyStepCode' },
  { id: 'call', labelKey: 'landingVerifyStepCall' },
  { id: 'feedback', labelKey: 'landingVerifyStepFeedback' },
];

export const VerificationModal = ({
  locale,
  draft,
  turnstileConfig,
  verification,
  pendingInvalidation,
  onDraftChange,
  onStoreIntent,
  onCreate,
  onConfirm,
  onResend,
  onRefresh,
  isSubmitting,
  requestFailed,
  createIntent,
  onStoreCreateIntent,
  onRestartVerification,
  onClose,
}: {
  locale: Locale;
  draft: VerificationDraft;
  turnstileConfig: DemoVerificationTurnstileConfig | null;
  verification: ActiveVerification | null;
  pendingInvalidation: PendingVerificationInvalidation | null;
  onDraftChange: (patch: Partial<VerificationDraft>) => void;
  onStoreIntent: (kind: VerificationIntentKind, intent: VerificationIntent) => void;
  onCreate: (input: { request: import('@djaveb/api-client').DemoVerificationCreateRequest; token: string; idempotencyKey: string }) => Promise<import('../types.ts').VerificationCreateResult>;
  onConfirm: (input: { code: string; challengeVersion: number; token: string; intent: VerificationIntent }) => Promise<void>;
  onResend: (input: { challengeVersion: number; token: string; intent: VerificationIntent }) => Promise<void>;
  onRefresh: () => Promise<void>;
  isSubmitting: boolean;
  requestFailed: boolean;
  createIntent: VerificationIntent | null;
  onStoreCreateIntent: (intent: VerificationIntent) => void;
  onRestartVerification: () => void;
  onClose: () => void;
}) => {
  const verifiedSnapshot = verification !== null && verification.snapshot.status === 'verified'
    ? verification.snapshot
    : null;
  const callHandoff = verifiedSnapshot === null ? null : verifiedSnapshot.callHandoff;
  const queuedCallId = callHandoff !== null && callHandoff.status === 'call_queued' ? callHandoff.callId : null;
  const unavailableHandoff = callHandoff !== null && callHandoff.status === 'call_unavailable' ? callHandoff : null;
  const callRead = useCallStatusPoll(null, verification);
  const [completedCallId, setCompletedCallId] = useState<string | null>(null);
  const showFeedback = queuedCallId !== null && completedCallId === queuedCallId;
  const activeStep: VerificationStepId = showFeedback
    ? 'feedback'
    : stepForVerification(verification === null ? null : verification.snapshot);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const panel = panelRef.current;
    if (panel === null) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    titleRef.current?.focus();
    const focusables = () => {
      const items = panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      return Array.from(items).filter((item) => item.getAttribute('aria-hidden') !== 'true');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== 'Tab') return;
      const items = focusables();
      const first = items[0];
      const last = items[items.length - 1];
      if (first === undefined || last === undefined) {
        event.preventDefault();
        return;
      }
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mounted, onClose]);

  const liveCallStep = verifiedSnapshot !== null && queuedCallId !== null && verification !== null ? (
    <CallStatusStep
      locale={locale}
      snapshot={verifiedSnapshot}
      snapshotReceivedAtMs={verification.receivedAtMs}
      read={callRead}
      onCompleted={() => {
        setCompletedCallId(queuedCallId);
      }}
      onRestart={onRestartVerification}
      onClose={onClose}
    />
  ) : null;
  const activeIndex = steps.findIndex((step) => step.id === activeStep);
  const progressLabel = translate(locale, 'landingVerifyProgressLabel', {
    current: String(activeIndex + 1),
    total: String(steps.length),
    step: translate(locale, steps[activeIndex]?.labelKey ?? 'landingVerifyStepConfirm'),
  });

  if (!mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-50">
      <div aria-hidden="true" onClick={onClose} className="djaveb-modal-backdrop absolute inset-0 bg-emerald-950/60" />
      <div className="pointer-events-none absolute inset-0 flex items-stretch justify-center sm:items-center sm:p-6">
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby="verify-dialog-title"
          data-testid="verification-dialog"
          className="djaveb-modal-panel pointer-events-auto flex h-dvh w-full flex-col overflow-hidden bg-white sm:h-auto sm:max-h-[calc(100dvh-3rem)] sm:max-w-lg sm:rounded-2xl sm:shadow-2xl"
        >
          <div className="flex items-start justify-between gap-4 px-5 pt-[max(1.25rem,env(safe-area-inset-top))] sm:pt-5">
            <h2 ref={titleRef} id="verify-dialog-title" tabIndex={-1} className="text-xl font-bold text-emerald-950 focus:outline-none">
              {translate(locale, 'landingVerifyDialogTitle')}
            </h2>
            <button
              type="button"
              onClick={onClose}
              aria-label={translate(locale, 'landingVerifyClose')}
              data-testid="verification-close"
              className="rounded-md border border-emerald-950/20 px-2.5 py-1 text-sm font-bold text-emerald-950 hover:bg-emerald-950/5"
            >
              <span aria-hidden="true">×</span>
            </button>
          </div>
          <nav aria-label={progressLabel} className="px-5 pt-4">
            <ol className="flex items-start gap-1">
              {steps.map((step, index) => {
                const isActive = step.id === activeStep;
                return (
                  <li
                    key={step.id}
                    aria-current={isActive ? 'step' : undefined}
                    aria-disabled={!isActive}
                    className="flex min-w-0 flex-1 flex-col items-center gap-1 text-center"
                  >
                    <span
                      aria-hidden="true"
                      className={isActive
                        ? 'flex h-7 w-7 items-center justify-center rounded-full bg-emerald-800 text-xs font-bold text-white'
                        : 'flex h-7 w-7 items-center justify-center rounded-full bg-emerald-950/10 text-xs font-bold text-emerald-950/50'}
                    >
                      {index + 1}
                    </span>
                    <span className={isActive ? 'text-[11px] leading-tight font-semibold text-emerald-950' : 'text-[11px] leading-tight text-emerald-950/50'}>
                      {translate(locale, step.labelKey)}
                    </span>
                    <span className="sr-only">
                      {translate(locale, isActive ? 'landingVerifyStepCurrent' : 'landingVerifyStepUpcoming')}
                    </span>
                  </li>
                );
              })}
            </ol>
            <div
              role="progressbar"
              aria-label={progressLabel}
              aria-valuemin={1}
              aria-valuemax={steps.length}
              aria-valuenow={activeIndex + 1}
              className="relative mt-3 h-1 overflow-hidden rounded-full bg-emerald-950/10"
            >
              <div
                aria-hidden="true"
                style={{ width: `${((activeIndex + 1) / steps.length) * 100}%` }}
                className="djaveb-modal-progress-fill absolute inset-y-0 start-0 rounded-full bg-emerald-700"
              />
            </div>
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:pb-5">
            {activeStep === 'confirm' && pendingInvalidation !== null ? (
              <div role="status" data-testid="pending-invalidation-notice" className="mb-3 rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2.5">
                <p className="text-xs font-bold text-amber-900">{translate(locale, 'landingVerifyServiceUnavailableTitle')}</p>
                <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
                  {translate(locale, 'landingVerifyServiceUnavailableBody')}
                </p>
              </div>
            ) : null}
            {activeStep === 'confirm' ? (
              <ConfirmCallStep
                locale={locale}
                draft={draft}
                turnstileConfig={turnstileConfig}
                onDraftChange={onDraftChange}
                onCreate={onCreate}
                isSubmitting={isSubmitting}
                submitError={requestFailed}
                createIntent={createIntent}
                onStoreCreateIntent={onStoreCreateIntent}
                onCancel={onClose}
              />
            ) : null}
            {activeStep === 'code' && verification !== null ? (
              <OtpCodeStep
                locale={locale}
                verification={verification}
                turnstileConfig={turnstileConfig}
                onStoreIntent={onStoreIntent}
                onConfirm={onConfirm}
                onResend={onResend}
                onRefresh={onRefresh}
                onRestartVerification={onRestartVerification}
              />
            ) : null}
            {activeStep === 'call' ? liveCallStep : null}
            {activeStep === 'call' && unavailableHandoff !== null ? (
              <CallHandoffStep locale={locale} handoff={unavailableHandoff} onDone={onClose} />
            ) : null}
            {activeStep === 'feedback' && showFeedback && verification !== null && queuedCallId !== null ? (
              <FeedbackStep
                locale={locale}
                callId={queuedCallId}
                terminalCallState={callRead.report?.state ?? null}
                grant={verification.grant}
                writer={null}
                onClose={onClose}
              />
            ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
