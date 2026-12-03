import assert from 'node:assert/strict';
import { test } from 'node:test';

import { DemoVerificationIdempotencyKeySchema } from '@djaveb/api-client';

import {
  areFeedbackRatingsValid,
  buildBusinessBody,
  buildFeedbackSubmission,
  canCollectFeedback,
  emptyBusinessAnswers,
  emptyFeedbackDraft,
  emptyFeedbackRatings,
  feedbackFailureMessage,
  feedbackFingerprint,
  feedbackIntentFor,
  feedbackServiceStatus,
  isFeedbackBusinessType,
  isFeedbackCallVolume,
  isFeedbackCallingProcess,
  isFeedbackRating,
  isFeedbackVisitorKind,
  submitFeedback,
} from '../src/features/public/feedback.ts';

const CALL_ID = 'call_demo001';
const GRANT = 'g'.repeat(43);

const testingDraft = () => ({
  ...emptyFeedbackDraft(),
  ratings: { overall: 5, darija: 4, voice: null, speed: 3 },
  visitorKind: 'testing',
});

const businessDraft = () => ({
  ...emptyFeedbackDraft(),
  ratings: { overall: 4, darija: 5, voice: 4, speed: 4 },
  visitorKind: 'business',
  business: { businessType: 'online-store', dailyCallVolume: 'volume-11-50', currentProcess: 'manual-calls' },
});

test('live feedback submission stays unavailable until the backend contract lands', () => {
  assert.equal(feedbackServiceStatus(), 'unavailable');
});

test('empty drafts hold no ratings and no answers', () => {
  assert.deepEqual(emptyFeedbackRatings(), { overall: null, darija: null, voice: null, speed: null });
  assert.deepEqual(emptyBusinessAnswers(), { businessType: null, dailyCallVolume: null, currentProcess: null });
  assert.deepEqual(emptyFeedbackDraft(), {
    ratings: { overall: null, darija: null, voice: null, speed: null },
    visitorKind: null,
    business: { businessType: null, dailyCallVolume: null, currentProcess: null },
  });
});

test('rating validator accepts only integers from 1 to 5', () => {
  for (const rating of [1, 2, 3, 4, 5]) assert.equal(isFeedbackRating(rating), true);
  for (const rating of [0, 6, -1, 1.5, '3', null, undefined, true, {}, []]) {
    assert.equal(isFeedbackRating(rating), false);
  }
  assert.equal(areFeedbackRatingsValid({ overall: 1, darija: null, voice: 5, speed: 3 }), true);
  assert.equal(areFeedbackRatingsValid({ overall: 0, darija: null, voice: null, speed: null }), false);
  assert.equal(areFeedbackRatingsValid({ overall: null, darija: null, voice: null, speed: 6 }), false);
});

test('choice validators accept only approved qualification values', () => {
  assert.equal(isFeedbackVisitorKind('business'), true);
  assert.equal(isFeedbackVisitorKind('testing'), true);
  assert.equal(isFeedbackVisitorKind('owner'), false);
  assert.equal(isFeedbackVisitorKind(null), false);
  for (const value of ['online-store', 'local-shop', 'restaurant-cafe', 'services', 'other']) {
    assert.equal(isFeedbackBusinessType(value), true);
  }
  assert.equal(isFeedbackBusinessType('pharmacy'), false);
  for (const value of ['volume-0-10', 'volume-11-50', 'volume-51-200', 'volume-200-plus']) {
    assert.equal(isFeedbackCallVolume(value), true);
  }
  assert.equal(isFeedbackCallVolume('volume-1000-plus'), false);
  for (const value of ['manual-calls', 'customer-messages', 'no-followup', 'other-process']) {
    assert.equal(isFeedbackCallingProcess(value), true);
  }
  assert.equal(isFeedbackCallingProcess('robocalls'), false);
});

test('testing visitors submit without ratings and without business answers', () => {
  const submission = buildFeedbackSubmission(CALL_ID, { ...emptyFeedbackDraft(), visitorKind: 'testing' });
  assert.equal(submission.status, 'ready');
  assert.deepEqual(submission.body, {
    callId: CALL_ID,
    ratings: { overall: null, darija: null, voice: null, speed: null },
    visitorKind: 'testing',
    business: null,
  });
});

test('partial ratings submit unchanged for testing visitors', () => {
  const submission = buildFeedbackSubmission(CALL_ID, testingDraft());
  assert.equal(submission.status, 'ready');
  assert.deepEqual(submission.body.ratings, { overall: 5, darija: 4, voice: null, speed: 3 });
  assert.equal(submission.body.business, null);
});

test('business visitors submit only with all three business answers', () => {
  const submission = buildFeedbackSubmission(CALL_ID, businessDraft());
  assert.equal(submission.status, 'ready');
  assert.deepEqual(submission.body.business, {
    businessType: 'online-store',
    dailyCallVolume: 'volume-11-50',
    currentProcess: 'manual-calls',
  });
  for (const field of ['businessType', 'dailyCallVolume', 'currentProcess']) {
    const draft = businessDraft();
    draft.business[field] = null;
    const blocked = buildFeedbackSubmission(CALL_ID, draft);
    assert.equal(blocked.status, 'blocked');
    assert.equal(blocked.businessIssue, true);
    assert.equal(blocked.visitorIssue, false);
  }
});

test('missing visitor kind blocks without a business issue', () => {
  const submission = buildFeedbackSubmission(CALL_ID, emptyFeedbackDraft());
  assert.equal(submission.status, 'blocked');
  assert.equal(submission.visitorIssue, true);
  assert.equal(submission.businessIssue, false);
});

test('unasked business answers are dropped for testing visitors', () => {
  const draft = { ...testingDraft(), business: businessDraft().business };
  const submission = buildFeedbackSubmission(CALL_ID, draft);
  assert.equal(submission.status, 'ready');
  assert.equal(submission.body.business, null);
});

test('empty call id and invalid values block submission', () => {
  const emptyCall = buildFeedbackSubmission('', testingDraft());
  assert.equal(emptyCall.status, 'blocked');
  assert.equal(emptyCall.callIssue, true);
  const badRating = testingDraft();
  badRating.ratings.overall = 0;
  assert.equal(buildFeedbackSubmission(CALL_ID, badRating).status, 'blocked');
  const badKind = testingDraft();
  badKind.visitorKind = 'owner';
  assert.equal(buildFeedbackSubmission(CALL_ID, badKind).status, 'blocked');
  const badBusiness = businessDraft();
  badBusiness.business.businessType = 'pharmacy';
  const blocked = buildFeedbackSubmission(CALL_ID, badBusiness);
  assert.equal(blocked.status, 'blocked');
  assert.equal(blocked.businessIssue, true);
  assert.equal(buildBusinessBody(businessDraft().business) !== null, true);
  assert.equal(buildBusinessBody(emptyBusinessAnswers()), null);
});

test('submission body carries only the approved feedback fields', () => {
  const submission = buildFeedbackSubmission(CALL_ID, businessDraft());
  assert.equal(submission.status, 'ready');
  assert.deepEqual(Object.keys(submission.body).sort(), ['business', 'callId', 'ratings', 'visitorKind']);
  assert.deepEqual(Object.keys(submission.body.ratings).sort(), ['darija', 'overall', 'speed', 'voice']);
  assert.deepEqual(Object.keys(submission.body.business ?? {}).sort(), [
    'businessType',
    'currentProcess',
    'dailyCallVolume',
  ]);
  const serialized = JSON.stringify(submission.body);
  assert.doesNotMatch(serialized, /transcript/i);
  assert.doesNotMatch(serialized, /audio/i);
});

test('identical retries reuse one idempotency key while new answers mint a new one', () => {
  const first = buildFeedbackSubmission(CALL_ID, businessDraft());
  assert.equal(first.status, 'ready');
  const initial = feedbackIntentFor(first.body, null);
  assert.equal(DemoVerificationIdempotencyKeySchema.safeParse(initial.key).success, true);
  const retry = feedbackIntentFor(first.body, initial);
  assert.equal(retry.key, initial.key);
  const changed = businessDraft();
  changed.ratings.overall = 1;
  const resubmission = buildFeedbackSubmission(CALL_ID, changed);
  assert.equal(resubmission.status, 'ready');
  assert.notEqual(feedbackFingerprint(resubmission.body), feedbackFingerprint(first.body));
  const rotated = feedbackIntentFor(resubmission.body, initial);
  assert.notEqual(rotated.key, initial.key);
  assert.equal(DemoVerificationIdempotencyKeySchema.safeParse(rotated.key).success, true);
});

test('only confirmed successful completion opens feedback collection', () => {
  assert.equal(canCollectFeedback('completed'), true);
  for (const state of ['queued', 'dialing', 'ringing', 'connected', 'failed', null]) {
    assert.equal(canCollectFeedback(state), false);
  }
});

test('null writer reports unavailable without sending anything', async () => {
  let calls = 0;
  const submission = buildFeedbackSubmission(CALL_ID, testingDraft());
  assert.equal(submission.status, 'ready');
  const outcome = await submitFeedback({
    writer: null,
    body: submission.body,
    grant: GRANT,
    idempotencyKey: feedbackIntentFor(submission.body, null).key,
    signal: AbortSignal.timeout(1000),
  });
  assert.deepEqual(outcome, { outcome: 'unavailable' });
  assert.equal(calls, 0);
});

test('resolving writer returns its actual server acknowledgement', async () => {
  const submission = buildFeedbackSubmission(CALL_ID, businessDraft());
  assert.equal(submission.status, 'ready');
  const intent = feedbackIntentFor(submission.body, null);
  const seen = [];
  const outcome = await submitFeedback({
    writer: {
      send: async (input) => {
        seen.push(input);
        return { receivedAtMs: 1_700_000_200_000 };
      },
    },
    body: submission.body,
    grant: GRANT,
    idempotencyKey: intent.key,
    signal: AbortSignal.timeout(1000),
  });
  assert.deepEqual(outcome, { outcome: 'received', receipt: { receivedAtMs: 1_700_000_200_000 } });
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].body, submission.body);
  assert.equal(seen[0].grant, GRANT);
  assert.equal(seen[0].idempotencyKey, intent.key);
});

test('rejecting writer returns its actual failure message', async () => {
  const submission = buildFeedbackSubmission(CALL_ID, testingDraft());
  assert.equal(submission.status, 'ready');
  const intent = feedbackIntentFor(submission.body, null);
  const failed = await submitFeedback({
    writer: {
      send: async () => {
        throw new Error('CALL_NOT_COMPLETED');
      },
    },
    body: submission.body,
    grant: GRANT,
    idempotencyKey: intent.key,
    signal: AbortSignal.timeout(1000),
  });
  assert.deepEqual(failed, { outcome: 'failed', message: 'CALL_NOT_COMPLETED' });
  const opaque = await submitFeedback({
    writer: {
      send: async () => {
        throw 500;
      },
    },
    body: submission.body,
    grant: GRANT,
    idempotencyKey: intent.key,
    signal: AbortSignal.timeout(1000),
  });
  assert.deepEqual(opaque, { outcome: 'failed', message: 'REQUEST_FAILED' });
});

test('failure messages fall back without leaking non-error values', () => {
  assert.equal(feedbackFailureMessage(new Error('SERVER_REJECTED')), 'SERVER_REJECTED');
  assert.equal(feedbackFailureMessage(new Error('')), 'REQUEST_FAILED');
  assert.equal(feedbackFailureMessage(null), 'REQUEST_FAILED');
  assert.equal(feedbackFailureMessage('boom'), 'REQUEST_FAILED');
});
