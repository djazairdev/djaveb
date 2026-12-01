import { IdentifierSchema, MoneySchema } from '@djaveb/core';
import { z } from 'zod';

export const DzdMoneySchema = MoneySchema.extend({
  amount_minor: z.number().int().safe().nonnegative(),
  currency: z.literal('DZD'),
}).strict();

export const CallQuotaPolicySchema = z.object({
  attemptLimit: z.literal(1),
  maxCallDurationSeconds: z.literal(120),
  maxConcurrentCalls: z.literal(1),
  resetMode: z.literal('manual'),
  globalSpendCap: DzdMoneySchema,
  timezone: z.literal('Africa/Algiers'),
  callWindowStart: z.literal('07:00'),
  callWindowEnd: z.literal('18:00'),
  automaticRetries: z.literal(false),
}).strict();

export const CallQuotaUsageSchema = z.object({
  status: z.enum(['configured', 'blocked']),
  attemptsUsed: z.number().int().nonnegative(),
  attemptsRemaining: z.number().int().nonnegative(),
  attemptLimit: z.literal(1),
  resetCount: z.number().int().nonnegative(),
  maxCallDurationSeconds: z.literal(120),
  activeCall: z.boolean(),
  organizationSpendSettled: DzdMoneySchema,
  organizationSpendReserved: DzdMoneySchema,
  blockedReasons: z.array(z.enum([
    'CALL_ROUTE_UNAVAILABLE',
    'COST_CEILING_UNAVAILABLE',
    'DESTINATION_REVIEW_REQUIRED',
    'CONSENT_REVIEW_REQUIRED',
    'DEVICE_CAPABILITY_UNVERIFIED',
  ])),
}).strict();

export const CallQuotaResponseSchema = z.object({
  policy: CallQuotaPolicySchema,
  quota: CallQuotaUsageSchema,
}).strict();

export const CallAttemptSchema = z.object({
  id: IdentifierSchema,
  status: z.enum(['reserved', 'dispatched', 'connected', 'unknown', 'settled', 'overrun', 'released']),
  reservedCost: DzdMoneySchema,
  actualCost: DzdMoneySchema.nullable(),
  createdAt: z.number().int().nonnegative(),
  dispatchedAt: z.number().int().nonnegative().nullable(),
  settledAt: z.number().int().nonnegative().nullable(),
}).strict();

export const CallAttemptListResponseSchema = z.object({
  attempts: z.array(CallAttemptSchema).max(100),
}).strict();

export const AddCallDestinationRequestSchema = z.object({
  destination: z.string().trim().regex(/^\+[1-9]\d{7,14}$/),
}).strict();

export const CallDestinationSchema = z.object({
  id: IdentifierSchema,
  maskedDestination: z.string().regex(/^\+\*{4,12}\d{2,4}$/),
  status: z.enum(['pending_review', 'eligible', 'revoked']),
  createdAt: z.number().int().nonnegative(),
}).strict();

export const CallDestinationListResponseSchema = z.object({
  destinations: z.array(CallDestinationSchema),
}).strict();

export const CallDestinationResponseSchema = z.object({
  destination: CallDestinationSchema,
}).strict();

export const CallDestinationRemovalResponseSchema = z.object({
  removed: z.literal(true),
}).strict();

export const CallQuotaResetRequestSchema = z.object({}).strict();

export const CallQuotaResetResponseSchema = z.object({
  organizationId: IdentifierSchema,
  resetCount: z.number().int().positive(),
  attemptsRemaining: z.literal(1),
}).strict();

export const CallAttemptReconciliationRequestSchema = z.object({
  attemptId: IdentifierSchema,
  disposition: z.enum(['not_dispatched', 'dispatched']),
  actualCost: DzdMoneySchema,
  source: z.enum(['confirmed_not_dispatched', 'carrier_statement', 'provider_invoice']),
}).strict().superRefine((input, context) => {
  if (input.disposition === 'not_dispatched' && input.actualCost.amount_minor !== 0) {
    context.addIssue({ code: 'custom', path: ['actualCost'], message: 'A non-dispatched attempt cannot incur call cost.' });
  }
  if ((input.disposition === 'not_dispatched') !== (input.source === 'confirmed_not_dispatched')) {
    context.addIssue({ code: 'custom', path: ['source'], message: 'The reconciliation source must match the attempt disposition.' });
  }
});

export const CallAttemptReconciliationResponseSchema = z.object({
  result: z.enum(['reconciled', 'overrun']),
  attemptId: IdentifierSchema,
}).strict();

export type CallQuotaPolicy = z.infer<typeof CallQuotaPolicySchema>;
export type CallQuotaUsage = z.infer<typeof CallQuotaUsageSchema>;
export type AddCallDestinationRequest = z.infer<typeof AddCallDestinationRequestSchema>;
export type CallDestination = z.infer<typeof CallDestinationSchema>;
export type CallQuotaResetRequest = z.infer<typeof CallQuotaResetRequestSchema>;
export type CallAttemptReconciliationRequest = z.infer<typeof CallAttemptReconciliationRequestSchema>;
export type CallAttempt = z.infer<typeof CallAttemptSchema>;
