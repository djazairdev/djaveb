import { formatDateTime, translate, type Locale } from '@djaveb/i18n';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  FEEDBACK_RATING_KEYS,
  buildFeedbackSubmission,
  canCollectFeedback,
  emptyFeedbackDraft,
  feedbackIntentFor,
  feedbackServiceStatus,
  submitFeedback,
} from '../feedback.ts';
import type {
  CallStatusState,
  FeedbackBusinessType,
  FeedbackCallingProcess,
  FeedbackCallVolume,
  FeedbackDraft,
  FeedbackOutcome,
  FeedbackRating,
  FeedbackRatingKey,
  FeedbackVisitorKind,
  FeedbackWriter,
  VerificationIntent,
} from '../types.ts';
import { FeedbackBusinessFields } from './FeedbackBusinessFields';
import { FeedbackRatingField } from './FeedbackRatingField';

export const FeedbackStep = ({
  locale,
  callId,
  terminalCallState,
  grant,
  writer,
  onClose,
}: {
  locale: Locale;
  callId: string;
  terminalCallState: CallStatusState | null;
  grant: string;
  writer: FeedbackWriter | null;
  onClose: () => void;
}) => {
  const [draft, setDraft] = useState<FeedbackDraft>(emptyFeedbackDraft);
  const [outcome, setOutcome] = useState<FeedbackOutcome | null>(null);
  const [inFlight, setInFlight] = useState(false);
  const [submitAttempted, setSubmitAttempted] = useState(false);
  const intentRef = useRef<VerificationIntent | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const visitorBusinessRef = useRef<HTMLInputElement | null>(null);
  const businessTypeRef = useRef<HTMLSelectElement | null>(null);
  const submission = buildFeedbackSubmission(callId, draft);

  useEffect(() => {
    titleRef.current?.focus();
  }, []);

  if (!canCollectFeedback(terminalCallState)) {
    return (
      <div data-testid="feedback-not-completed">
        <h3 ref={titleRef} tabIndex={-1} className="text-lg font-bold text-emerald-950 focus:outline-none">
          {translate(locale, 'landingFeedbackNotCompletedTitle')}
        </h3>
        <div role="alert" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed font-medium text-red-800">
            {translate(locale, 'landingFeedbackNotCompletedBody')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingFeedbackDone')}
        </button>
      </div>
    );
  }

  if (outcome !== null && outcome.outcome === 'received') {
    return (
      <div data-testid="feedback-saved">
        <h3 ref={titleRef} tabIndex={-1} className="text-lg font-bold text-emerald-950 focus:outline-none">
          {translate(locale, 'landingFeedbackSavedTitle')}
        </h3>
        <div role="status" className="mt-3 rounded-md border border-emerald-800/25 bg-emerald-50 px-3 py-2.5">
          <p className="text-xs leading-relaxed font-medium text-emerald-950">
            {translate(locale, 'landingFeedbackSavedBody', { time: formatDateTime(outcome.receipt.receivedAtMs, locale) })}
          </p>
        </div>
        <div data-testid="feedback-pilot-note" className="mt-3 rounded-md border border-emerald-950/10 bg-emerald-950/[0.03] px-3 py-2.5">
          <p className="text-xs font-bold text-emerald-950">{translate(locale, 'landingFeedbackPilotTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-emerald-950/70">
            {translate(locale, 'landingFeedbackPilotBody')}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-4 rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700"
        >
          {translate(locale, 'landingFeedbackDone')}
        </button>
      </div>
    );
  }

  const showVisitorError = submitAttempted && submission.status === 'blocked' && submission.visitorIssue;
  const showBusinessError = submitAttempted && submission.status === 'blocked' && submission.businessIssue;

  const setRating = (ratingKey: FeedbackRatingKey, rating: FeedbackRating) => {
    setOutcome(null);
    setDraft((current) => ({ ...current, ratings: { ...current.ratings, [ratingKey]: rating } }));
  };

  const setVisitorKind = (visitorKind: FeedbackVisitorKind) => {
    setOutcome(null);
    setDraft((current) => ({ ...current, visitorKind }));
  };

  const setBusinessAnswer = (
    field: 'businessType' | 'dailyCallVolume' | 'currentProcess',
    value: FeedbackBusinessType | FeedbackCallVolume | FeedbackCallingProcess,
  ) => {
    setOutcome(null);
    setDraft((current) => ({ ...current, business: { ...current.business, [field]: value } }));
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (inFlight) return;
    setSubmitAttempted(true);
    const attempt = buildFeedbackSubmission(callId, draft);
    if (attempt.status === 'blocked') {
      if (attempt.visitorIssue) visitorBusinessRef.current?.focus();
      else if (attempt.businessIssue) businessTypeRef.current?.focus();
      return;
    }
    const intent = feedbackIntentFor(attempt.body, intentRef.current);
    intentRef.current = intent;
    setInFlight(true);
    const controller = new AbortController();
    submitFeedback({ writer, body: attempt.body, grant, idempotencyKey: intent.key, signal: controller.signal }).then(
      (next) => {
        setOutcome(next);
        setInFlight(false);
      },
    );
  };

  return (
    <form noValidate onSubmit={handleSubmit} data-testid="feedback-step" className="flex min-h-0 flex-1 flex-col">
      <h3 ref={titleRef} tabIndex={-1} className="text-lg font-bold text-emerald-950 focus:outline-none">
        {translate(locale, 'landingFeedbackTitle')}
      </h3>
      <p className="mt-1 text-sm text-emerald-950/70">
        {translate(locale, 'landingFeedbackIntro')}
      </p>
      {FEEDBACK_RATING_KEYS.map((ratingKey) => (
        <FeedbackRatingField
          key={ratingKey}
          locale={locale}
          ratingKey={ratingKey}
          value={draft.ratings[ratingKey]}
          onSelect={setRating}
        />
      ))}
      <fieldset className="mt-4">
        <legend className="text-xs font-semibold text-emerald-950">
          {translate(locale, 'landingFeedbackVisitorQuestion')}
        </legend>
        <div className="mt-2 flex flex-col gap-2">
          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-emerald-950/15 px-3 py-2 hover:bg-emerald-950/[0.03]">
            <input
              ref={visitorBusinessRef}
              type="radio"
              name="feedback-visitor"
              value="business"
              checked={draft.visitorKind === 'business'}
              onChange={() => {
                setVisitorKind('business');
              }}
              aria-invalid={showVisitorError}
              data-testid="feedback-visitor-business"
              className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-800"
            />
            <span className="text-sm text-emerald-950">{translate(locale, 'landingFeedbackVisitorBusiness')}</span>
          </label>
          <label className="flex cursor-pointer items-start gap-2 rounded-md border border-emerald-950/15 px-3 py-2 hover:bg-emerald-950/[0.03]">
            <input
              type="radio"
              name="feedback-visitor"
              value="testing"
              checked={draft.visitorKind === 'testing'}
              onChange={() => {
                setVisitorKind('testing');
              }}
              aria-invalid={showVisitorError}
              data-testid="feedback-visitor-testing"
              className="mt-0.5 h-4 w-4 shrink-0 accent-emerald-800"
            />
            <span className="text-sm text-emerald-950">{translate(locale, 'landingFeedbackVisitorTesting')}</span>
          </label>
        </div>
      </fieldset>
      {showVisitorError ? (
        <p role="alert" className="mt-1 text-xs font-medium text-red-700">
          {translate(locale, 'landingFeedbackVisitorRequired')}
        </p>
      ) : null}
      {draft.visitorKind === 'business' ? (
        <FeedbackBusinessFields
          locale={locale}
          answers={draft.business}
          showError={showBusinessError}
          firstFieldRef={businessTypeRef}
          onAnswer={setBusinessAnswer}
        />
      ) : null}
      <div data-testid="feedback-pilot-note" className="mt-4 rounded-md border border-emerald-950/10 bg-emerald-950/[0.03] px-3 py-2.5">
        <p className="text-xs font-bold text-emerald-950">{translate(locale, 'landingFeedbackPilotTitle')}</p>
        <p className="mt-1 text-xs leading-relaxed text-emerald-950/70">
          {translate(locale, 'landingFeedbackPilotBody')}
        </p>
      </div>
      {feedbackServiceStatus() === 'unavailable' ? (
        <div className="mt-3 rounded-md border border-amber-500/30 bg-amber-50 px-3 py-2.5">
          <p className="text-xs font-bold text-amber-900">{translate(locale, 'landingFeedbackUnavailableTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-900/80">
            {translate(locale, 'landingFeedbackUnavailableBody')}
          </p>
        </div>
      ) : null}
      {outcome !== null && outcome.outcome === 'unavailable' ? (
        <div role="alert" data-testid="feedback-unavailable" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs font-bold text-red-800">{translate(locale, 'landingFeedbackUnavailableTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-red-800/80">
            {translate(locale, 'landingFeedbackUnavailableBody')}
          </p>
        </div>
      ) : null}
      {outcome !== null && outcome.outcome === 'failed' ? (
        <div role="alert" data-testid="feedback-error" className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2.5">
          <p className="text-xs font-bold text-red-800">{translate(locale, 'landingFeedbackFailedTitle')}</p>
          <p className="mt-1 text-xs leading-relaxed text-red-800/80">
            {translate(locale, 'landingFeedbackFailedBody', { message: outcome.message })}
          </p>
        </div>
      ) : null}
      <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={onClose}
          data-testid="feedback-skip"
          className="rounded-md border border-emerald-950/20 px-4 py-2.5 text-sm font-semibold text-emerald-950 hover:bg-emerald-950/5"
        >
          {translate(locale, 'landingFeedbackSkip')}
        </button>
        <button
          type="submit"
          disabled={inFlight}
          data-testid="feedback-submit"
          className="rounded-md bg-emerald-800 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {translate(locale, 'landingFeedbackSubmit')}
        </button>
      </div>
    </form>
  );
};
