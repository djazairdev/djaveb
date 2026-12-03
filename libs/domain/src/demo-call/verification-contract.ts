import { IdentifierSchema } from '@djaveb/core';
import { z } from 'zod';

import { DemoCallRequestSchema } from './schemas.ts';

const epochMillisecondsSchema = z.number().int().nonnegative().safe();
const challengeVersionSchema = z.number().int().positive().safe();

export const DemoVerificationGrantSchema = z.string()
  .length(43)
  .regex(/^[A-Za-z0-9_-]{43}$/);

export const DemoVerificationIdempotencyKeySchema = z.uuidv4();

export const DemoVerificationTurnstileTokenSchema = z.string().trim().min(1).max(2048);

export const DemoVerificationOtpSchema = z.string().regex(/^[0-9]{6}$/);

export const DemoVerificationTurnstileConfigSchema = z.object({
  siteKey: z.string().min(1),
  action: z.literal('demo_phone_verification'),
}).strict();

export const DemoVerificationCreateRequestSchema = DemoCallRequestSchema;

export const DemoVerificationCreateHeadersSchema = z.object({
  'cf-turnstile-response': DemoVerificationTurnstileTokenSchema,
  'idempotency-key': DemoVerificationIdempotencyKeySchema,
}).strict();

export const DemoVerificationReadHeadersSchema = z.object({
  authorization: z.string().regex(/^Bearer [A-Za-z0-9_-]{43}$/),
}).strict();

export const DemoVerificationSessionHeadersSchema = DemoVerificationReadHeadersSchema.extend(
  DemoVerificationCreateHeadersSchema.shape,
);

export const DemoVerificationPathParamsSchema = z.object({ verificationId: IdentifierSchema }).strict();

const DemoVerificationChallengeSchema = z.object({
  challengeVersion: challengeVersionSchema,
  deliveryStatus: z.enum(['pending', 'sent', 'failed', 'expired', 'ambiguous']),
  codeExpiresAtMs: epochMillisecondsSchema,
  resendAvailableAtMs: epochMillisecondsSchema.nullable(),
  canResend: z.boolean(),
  attemptsRemaining: z.number().int().positive().safe(),
}).strict();

const DemoVerificationSnapshotBaseSchema = z.object({
  verificationId: IdentifierSchema,
  serverNowMs: epochMillisecondsSchema,
  grantExpiresAtMs: epochMillisecondsSchema,
}).strict();

export const DemoVerificationCallHandoffSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('call_unavailable'),
    reasonCode: z.enum([
      'CALL_DISPATCH_DISABLED',
      'GATEWAY_UNAVAILABLE',
      'SPEND_LIMIT_REACHED',
      'CALL_QUOTA_EXHAUSTED',
      'CALL_POLICY_DENIED',
    ]),
  }).strict(),
  z.object({
    status: z.literal('call_queued'),
    callId: IdentifierSchema,
  }).strict(),
]);

export const DemoVerificationSnapshotSchema = z.discriminatedUnion('status', [
  DemoVerificationSnapshotBaseSchema.extend({
    status: z.literal('pending_delivery'),
    challenge: DemoVerificationChallengeSchema.extend({ deliveryStatus: z.literal('pending') }),
  }).strict(),
  DemoVerificationSnapshotBaseSchema.extend({
    status: z.literal('awaiting_code'),
    challenge: DemoVerificationChallengeSchema.extend({
      deliveryStatus: z.enum(['sent', 'failed', 'expired', 'ambiguous']),
    }),
  }).strict(),
  DemoVerificationSnapshotBaseSchema.extend({
    status: z.literal('verified'),
    callHandoff: DemoVerificationCallHandoffSchema,
  }).strict(),
  DemoVerificationSnapshotBaseSchema.extend({
    status: z.literal('expired'),
    challenge: DemoVerificationChallengeSchema,
  }).strict(),
  DemoVerificationSnapshotBaseSchema.extend({
    status: z.literal('exhausted'),
    challenge: DemoVerificationChallengeSchema.extend({
      attemptsRemaining: z.literal(0),
      canResend: z.literal(false),
      resendAvailableAtMs: z.null(),
    }),
  }).strict(),
  DemoVerificationSnapshotBaseSchema.extend({
    status: z.literal('invalidated'),
    invalidatedAtMs: epochMillisecondsSchema,
  }).strict(),
]);

export const DemoVerificationCreateResponseSchema = z.object({
  grant: DemoVerificationGrantSchema,
  snapshot: DemoVerificationSnapshotSchema,
}).strict();

export const DemoVerificationStatusResponseSchema = z.object({
  snapshot: DemoVerificationSnapshotSchema,
}).strict();

export const DemoVerificationResendRequestSchema = z.object({
  expectedChallengeVersion: challengeVersionSchema,
}).strict();

export const DemoVerificationConfirmRequestSchema = z.object({
  expectedChallengeVersion: challengeVersionSchema,
  code: DemoVerificationOtpSchema,
}).strict();

export const DemoVerificationInvalidateRequestSchema = z.object({}).strict();

const verificationCollectionPath = '/api/v1/demo-verifications';
const verificationSessionPath = `${verificationCollectionPath}/:verificationId`;

export const DemoVerificationOperations = {
  create: {
    method: 'POST',
    path: verificationCollectionPath,
    headers: DemoVerificationCreateHeadersSchema,
    body: DemoVerificationCreateRequestSchema,
    response: DemoVerificationCreateResponseSchema,
  },
  status: {
    method: 'GET',
    path: verificationSessionPath,
    params: DemoVerificationPathParamsSchema,
    headers: DemoVerificationReadHeadersSchema,
    response: DemoVerificationStatusResponseSchema,
  },
  resend: {
    method: 'POST',
    path: `${verificationSessionPath}/resend`,
    params: DemoVerificationPathParamsSchema,
    headers: DemoVerificationSessionHeadersSchema,
    body: DemoVerificationResendRequestSchema,
    response: DemoVerificationStatusResponseSchema,
  },
  confirm: {
    method: 'POST',
    path: `${verificationSessionPath}/confirm`,
    params: DemoVerificationPathParamsSchema,
    headers: DemoVerificationSessionHeadersSchema,
    body: DemoVerificationConfirmRequestSchema,
    response: DemoVerificationStatusResponseSchema,
  },
  invalidate: {
    method: 'POST',
    path: `${verificationSessionPath}/invalidate`,
    params: DemoVerificationPathParamsSchema,
    headers: DemoVerificationSessionHeadersSchema,
    body: DemoVerificationInvalidateRequestSchema,
    response: DemoVerificationStatusResponseSchema,
  },
} as const;

export type DemoVerificationCreateRequest = z.infer<typeof DemoVerificationCreateRequestSchema>;
export type DemoVerificationCreateHeaders = z.infer<typeof DemoVerificationCreateHeadersSchema>;
export type DemoVerificationSessionHeaders = z.infer<typeof DemoVerificationSessionHeadersSchema>;
export type DemoVerificationReadHeaders = z.infer<typeof DemoVerificationReadHeadersSchema>;
export type DemoVerificationCreateResponse = z.infer<typeof DemoVerificationCreateResponseSchema>;
export type DemoVerificationSnapshot = z.infer<typeof DemoVerificationSnapshotSchema>;
export type DemoVerificationStatusResponse = z.infer<typeof DemoVerificationStatusResponseSchema>;
export type DemoVerificationResendRequest = z.infer<typeof DemoVerificationResendRequestSchema>;
export type DemoVerificationConfirmRequest = z.infer<typeof DemoVerificationConfirmRequestSchema>;
export type DemoVerificationInvalidateRequest = z.infer<typeof DemoVerificationInvalidateRequestSchema>;
