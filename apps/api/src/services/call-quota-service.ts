import { createId, createMoney } from '@djaveb/core';
import { createCallQuotaRepository } from '@djaveb/db/repositories';
import {
  CallQuotaPolicySchema,
  CallQuotaUsageSchema,
  type CallQuotaUsage,
} from '@djaveb/domain/workflows';

const callQuotaPolicy = CallQuotaPolicySchema.parse({
  attemptLimit: 1,
  maxCallDurationSeconds: 120,
  maxConcurrentCalls: 1,
  resetMode: 'manual',
  globalSpendCap: { amount_minor: 100_000, currency: 'DZD' },
  timezone: 'Africa/Algiers',
  callWindowStart: '07:00',
  callWindowEnd: '18:00',
  automaticRetries: false,
});

const getDestinationHash = async (secret: string, organizationId: string, destination: string): Promise<string> => {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key,
    new TextEncoder().encode(`djaveb:call-destination:v1:${organizationId}:${destination}`));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const getCallQuota = async (database: D1Database, organizationId: string): Promise<CallQuotaUsage | null> => {
  const usage = await createCallQuotaRepository(database).getUsage(organizationId);
  if (usage === null) return null;
  return CallQuotaUsageSchema.parse({
    status: 'blocked',
    attemptsUsed: usage.attemptsUsed,
    attemptsRemaining: Math.max(0, usage.attemptLimit - usage.attemptsUsed),
    attemptLimit: 1,
    resetCount: usage.resetCount,
    maxCallDurationSeconds: 120,
    activeCall: usage.activeCall,
    organizationSpendSettled: createMoney(usage.organizationSpentMinor, 'DZD'),
    organizationSpendReserved: createMoney(usage.organizationReservedMinor, 'DZD'),
    blockedReasons: ['CALL_ROUTE_UNAVAILABLE', 'COST_CEILING_UNAVAILABLE', 'DESTINATION_REVIEW_REQUIRED',
      'CONSENT_REVIEW_REQUIRED', 'DEVICE_CAPABILITY_UNVERIFIED'],
  });
};

export const getCallQuotaPolicy = () => callQuotaPolicy;

export const listCallDestinations = (database: D1Database, organizationId: string) =>
  createCallQuotaRepository(database).listDestinations(organizationId);

export const addCallDestination = async (
  database: D1Database,
  secret: string,
  input: { organizationId: string; actorUserId: string; destination: string; now?: number },
) => {
  const hash = await getDestinationHash(secret, input.organizationId, input.destination);
  const digits = input.destination.replace(/\D/g, '');
  const id = createId('destination');
  const now = input.now ?? Date.now();
  const result = await createCallQuotaRepository(database).addDestination({
    organizationId: input.organizationId,
    id,
    destinationHash: hash,
    lastDigits: digits.slice(-4),
    actorUserId: input.actorUserId,
    now,
  });
  return result === 'duplicate' ? { kind: 'duplicate' as const } : {
    kind: 'created' as const,
    destination: { id, maskedDestination: `+****${digits.slice(-4)}`, status: 'pending_review' as const, createdAt: now },
  };
};

export const removeCallDestination = (
  database: D1Database,
  input: { organizationId: string; actorUserId: string; destinationId: string; now?: number },
) => createCallQuotaRepository(database).removeDestination({
  ...input,
  now: input.now ?? Date.now(),
});

export const resetCallQuota = (
  database: D1Database,
  input: { organizationId: string; actorUserId: string; now?: number },
) => createCallQuotaRepository(database).resetOrganizationQuota({
  ...input,
  now: input.now ?? Date.now(),
});

export const listCallAttempts = (database: D1Database, organizationId: string) =>
  createCallQuotaRepository(database).listAttempts(organizationId);

export const reconcileCallAttempt = (
  database: D1Database,
  input: {
    organizationId: string;
    actorUserId: string;
    attemptId: string;
    disposition: 'not_dispatched' | 'dispatched';
    actualMinor: number;
    source: 'confirmed_not_dispatched' | 'carrier_statement' | 'provider_invoice';
    now?: number;
  },
) => createCallQuotaRepository(database).reconcileAttempt({
  ...input,
  now: input.now ?? Date.now(),
});
