import { createCallQuotaRepository } from '@djaveb/db/repositories';
import {
  evaluateCallDispatchGate,
  type CallDispatchDenial,
  type CallDispatchGateInput,
} from '@djaveb/domain/device-control';
import { z } from 'zod';

const CallAvailabilityResponseSchema = z.object({
  available: z.boolean(),
  presenceFresh: z.boolean(),
  ready: z.boolean(),
  quarantined: z.boolean(),
  sessionGeneration: z.number().int().positive().safe().nullable(),
  lease: z.object({
    leaseId: z.string().min(1).max(128),
    runId: z.string().min(1).max(128),
    generation: z.number().int().positive().safe(),
    sessionGeneration: z.number().int().positive().safe(),
    expiresAt: z.number().int().positive().safe(),
  }).strict().nullable(),
}).strict();

export interface DeviceCallDispatchEvaluation extends CallDispatchDenial {
  gateInput: CallDispatchGateInput;
}

type CallAvailabilitySnapshot = z.infer<typeof CallAvailabilityResponseSchema>;

/** Coordinator reads fail closed: any transport or shape failure yields no availability. */
const readCallAvailability = async (
  coordinator: DurableObjectStub,
  organizationId: string,
  deviceId: string,
): Promise<CallAvailabilitySnapshot | null> => {
  try {
    const response = await coordinator.fetch(new Request('https://device-coordinator/call/availability', {
      headers: { 'x-verified-organization': organizationId, 'x-verified-device': deviceId },
    }));
    const parsed = CallAvailabilityResponseSchema.safeParse(await response.json());
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

/** Resolves gate inputs from coordinator availability and the D1 reservation; dispatch stays disabled. */
export const evaluateDeviceCallDispatch = async (input: {
  database: D1Database;
  coordinator: DurableObjectStub;
  organizationId: string;
  deviceId: string;
  runId: string;
  now?: number;
}): Promise<DeviceCallDispatchEvaluation> => {
  const now = input.now ?? Date.now();
  const availability = await readCallAvailability(input.coordinator, input.organizationId, input.deviceId);
  const attempt = await createCallQuotaRepository(input.database)
    .findActiveAttemptForRun(input.organizationId, input.runId);
  const lease = availability?.lease ?? null;
  const leaseValid = availability !== null && lease !== null
    && availability.sessionGeneration !== null
    && lease.sessionGeneration === availability.sessionGeneration
    && lease.runId === input.runId
    && lease.expiresAt > now;
  const gateInput: CallDispatchGateInput = {
    sessionCurrent: availability !== null && availability.sessionGeneration !== null,
    presenceFresh: availability?.presenceFresh ?? false,
    quarantined: availability?.quarantined ?? false,
    ready: availability?.ready ?? false,
    quotaReserved: attempt !== null && attempt.status === 'reserved' && attempt.deviceId === input.deviceId,
    leaseValid,
  };
  return { ...evaluateCallDispatchGate(gateInput), gateInput };
};
