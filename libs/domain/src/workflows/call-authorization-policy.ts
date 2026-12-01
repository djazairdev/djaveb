import { z } from 'zod';

export const CallAuthorizationDenialSchema = z.enum([
  'OWNER_POLICY_UNAPPROVED',
  'DESTINATION_ELIGIBILITY_UNAVAILABLE',
  'CONSENT_EVIDENCE_MISSING',
  'QUIET_HOURS_POLICY_UNAPPROVED',
  'LOCAL_INTENT_REQUIRED',
  'DEVICE_CAPABILITY_UNVERIFIED',
  'CALL_ROUTE_UNAVAILABLE',
  'QUOTA_UNAVAILABLE',
]);

export const CallAuthorizationDecisionSchema = z.object({
  authorized: z.literal(false),
  reasons: z.array(CallAuthorizationDenialSchema).min(1),
}).strict();

export const UnavailableQuotaSchema = z.object({
  status: z.literal('unavailable'),
  availableUnits: z.literal(0),
  reason: z.literal('QUOTA_UNAVAILABLE'),
}).strict();

export type CallAuthorizationDecision = z.infer<typeof CallAuthorizationDecisionSchema>;
export type UnavailableQuota = z.infer<typeof UnavailableQuotaSchema>;

export const evaluateCallAuthorizationPolicy = (): CallAuthorizationDecision => CallAuthorizationDecisionSchema.parse({
  authorized: false,
  reasons: [
    'OWNER_POLICY_UNAPPROVED',
    'DESTINATION_ELIGIBILITY_UNAVAILABLE',
    'CONSENT_EVIDENCE_MISSING',
    'QUIET_HOURS_POLICY_UNAPPROVED',
    'LOCAL_INTENT_REQUIRED',
    'DEVICE_CAPABILITY_UNVERIFIED',
    'CALL_ROUTE_UNAVAILABLE',
    'QUOTA_UNAVAILABLE',
  ],
});

export const getUnavailableQuota = (): UnavailableQuota => UnavailableQuotaSchema.parse({
  status: 'unavailable',
  availableUnits: 0,
  reason: 'QUOTA_UNAVAILABLE',
});
