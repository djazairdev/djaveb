import type {
  CallStatusState,
  FeedbackBusinessAnswers,
  FeedbackBusinessBody,
  FeedbackBusinessType,
  FeedbackCallingProcess,
  FeedbackCallVolume,
  FeedbackDraft,
  FeedbackOutcome,
  FeedbackRating,
  FeedbackRatingKey,
  FeedbackRatings,
  FeedbackSubmission,
  FeedbackSubmissionBody,
  FeedbackVisitorKind,
  FeedbackWriter,
  VerificationIntent,
} from './types.ts';
import { intentKeyFor } from './api.ts';

export const FEEDBACK_RATING_KEYS: ReadonlyArray<FeedbackRatingKey> = ['overall', 'darija', 'voice', 'speed'];

export const FEEDBACK_RATING_VALUES: ReadonlyArray<FeedbackRating> = [1, 2, 3, 4, 5];

const visitorKinds: ReadonlyArray<FeedbackVisitorKind> = ['business', 'testing'];

const businessTypes: ReadonlyArray<FeedbackBusinessType> = [
  'online-store',
  'local-shop',
  'restaurant-cafe',
  'services',
  'other',
];

const callVolumes: ReadonlyArray<FeedbackCallVolume> = [
  'volume-0-10',
  'volume-11-50',
  'volume-51-200',
  'volume-200-plus',
];

const callingProcesses: ReadonlyArray<FeedbackCallingProcess> = [
  'manual-calls',
  'customer-messages',
  'no-followup',
  'other-process',
];

/**
 * Reports whether live feedback submission is available.
 * The feedback API contract and typed client methods own the live path;
 * until they land the release UI must render the honest unavailable state
 * and never claim feedback was saved.
 */
export const feedbackServiceStatus = (): 'unavailable' => 'unavailable';

/** Returns the empty feedback draft with no ratings and no answers. */
export const emptyFeedbackDraft = (): FeedbackDraft => ({
  ratings: { overall: null, darija: null, voice: null, speed: null },
  visitorKind: null,
  business: { businessType: null, dailyCallVolume: null, currentProcess: null },
});

/** Returns the empty ratings record. */
export const emptyFeedbackRatings = (): FeedbackRatings => ({ overall: null, darija: null, voice: null, speed: null });

/** Returns the empty business answers record. */
export const emptyBusinessAnswers = (): FeedbackBusinessAnswers => ({
  businessType: null,
  dailyCallVolume: null,
  currentProcess: null,
});

/** Reports whether a value is one of the two approved visitor kinds. */
export const isFeedbackVisitorKind = (value: unknown): value is FeedbackVisitorKind =>
  typeof value === 'string' && (visitorKinds as ReadonlyArray<string>).includes(value);

/** Reports whether a value is an approved rating from 1 to 5. */
export const isFeedbackRating = (value: unknown): value is FeedbackRating =>
  typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 5;

/** Reports whether a value is an approved business type choice. */
export const isFeedbackBusinessType = (value: unknown): value is FeedbackBusinessType =>
  typeof value === 'string' && (businessTypes as ReadonlyArray<string>).includes(value);

/** Reports whether a value is an approved daily call volume choice. */
export const isFeedbackCallVolume = (value: unknown): value is FeedbackCallVolume =>
  typeof value === 'string' && (callVolumes as ReadonlyArray<string>).includes(value);

/** Reports whether a value is an approved calling process choice. */
export const isFeedbackCallingProcess = (value: unknown): value is FeedbackCallingProcess =>
  typeof value === 'string' && (callingProcesses as ReadonlyArray<string>).includes(value);

/**
 * Reports whether every rating in the record is either unset or an
 * approved 1-to-5 value.
 */
export const areFeedbackRatingsValid = (ratings: FeedbackRatings): boolean =>
  FEEDBACK_RATING_KEYS.every((key) => ratings[key] === null || isFeedbackRating(ratings[key]));

/**
 * Validates the business answers and returns the submittable body when
 * every business question holds an approved choice.
 */
export const buildBusinessBody = (answers: FeedbackBusinessAnswers): FeedbackBusinessBody | null => {
  if (!isFeedbackBusinessType(answers.businessType)) return null;
  if (!isFeedbackCallVolume(answers.dailyCallVolume)) return null;
  if (!isFeedbackCallingProcess(answers.currentProcess)) return null;
  return {
    businessType: answers.businessType,
    dailyCallVolume: answers.dailyCallVolume,
    currentProcess: answers.currentProcess,
  };
};

/**
 * Builds the canonical fingerprint for a feedback body so identical
 * retries reuse one idempotency key while any changed answer mints a new
 * one.
 */
export const feedbackFingerprint = (body: FeedbackSubmissionBody): string => JSON.stringify([
  body.callId,
  body.visitorKind,
  body.ratings.overall,
  body.ratings.darija,
  body.ratings.voice,
  body.ratings.speed,
  body.business === null
    ? null
    : [body.business.businessType, body.business.dailyCallVolume, body.business.currentProcess],
]);

/**
 * Reuses the stored key for an identical feedback retry or mints one for
 * new answers.
 */
export const feedbackIntentFor = (
  body: FeedbackSubmissionBody,
  previous: VerificationIntent | null,
): VerificationIntent => intentKeyFor(previous, feedbackFingerprint(body));

/**
 * Validates a feedback draft against the approved fields. Ratings stay
 * optional and may all be unset; the visitor kind is required; business
 * answers are required only for business visitors and are dropped for
 * testers so unasked answers are never submitted.
 */
export const buildFeedbackSubmission = (callId: string, draft: FeedbackDraft): FeedbackSubmission => {
  const callIssue = callId.length === 0;
  const kind = draft.visitorKind;
  if (!isFeedbackVisitorKind(kind)) {
    return { status: 'blocked', callIssue, visitorIssue: true, businessIssue: false };
  }
  const ratingsIssue = !areFeedbackRatingsValid(draft.ratings);
  if (kind === 'testing') {
    if (callIssue || ratingsIssue) {
      return { status: 'blocked', callIssue, visitorIssue: ratingsIssue, businessIssue: false };
    }
    return {
      status: 'ready',
      body: { callId, ratings: draft.ratings, visitorKind: kind, business: null },
    };
  }
  const business = buildBusinessBody(draft.business);
  const businessIssue = business === null;
  if (callIssue || ratingsIssue || businessIssue) {
    return { status: 'blocked', callIssue, visitorIssue: ratingsIssue, businessIssue };
  }
  return {
    status: 'ready',
    body: { callId, ratings: draft.ratings, visitorKind: kind, business },
  };
};

/**
 * Reports whether feedback may be collected for a terminal call state.
 * Only confirmed successful completion opens the feedback step; a failed
 * or unknown outcome must never be presented as a completed conversation.
 */
export const canCollectFeedback = (terminalCallState: CallStatusState | null): boolean =>
  terminalCallState === 'completed';

/**
 * Reports the failure message carried by a thrown submission error so the
 * UI can display the actual server failure.
 */
export const feedbackFailureMessage = (error: unknown): string =>
  error instanceof Error && error.message.length > 0 ? error.message : 'REQUEST_FAILED';

/**
 * Submits validated feedback through an injected writer bound to the
 * verification grant. A null writer reports the honest unavailable state
 * without sending anything; a resolving writer returns its actual server
 * acknowledgement and a rejecting writer returns its actual failure.
 */
export const submitFeedback = async (input: {
  writer: FeedbackWriter | null;
  body: FeedbackSubmissionBody;
  grant: string;
  idempotencyKey: string;
  signal: AbortSignal;
}): Promise<FeedbackOutcome> => {
  if (input.writer === null) return { outcome: 'unavailable' };
  try {
    const receipt = await input.writer.send({
      body: input.body,
      grant: input.grant,
      idempotencyKey: input.idempotencyKey,
      signal: input.signal,
    });
    return { outcome: 'received', receipt };
  } catch (error) {
    return { outcome: 'failed', message: feedbackFailureMessage(error) };
  }
};
