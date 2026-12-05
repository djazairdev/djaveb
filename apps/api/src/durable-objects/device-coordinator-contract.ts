import { createTrialDeviceRepository } from '@djaveb/db/repositories';
import { z } from 'zod';

export const DeviceClaimsSchema = z.object({
  organizationId: z.string().min(1).max(128),
  deviceId: z.string().min(1).max(128),
}).strict();
export const DeviceCredentialHashSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const HeartbeatSchema = z.object({
  type: z.literal('heartbeat'),
  sequence: z.number().int().nonnegative().safe(),
}).strict();
export const SmsReceiptSchema = z.object({
  type: z.literal('sms_receipt'),
  jobId: z.string().min(1).max(128),
  result: z.enum(['sent', 'failed', 'ambiguous']),
}).strict();
export const SmsReadinessSchema = z.object({
  type: z.literal('sms_readiness'),
  sequence: z.number().int().nonnegative().safe(),
  simSlotIndex: z.number().int().nonnegative().max(10),
  carrierLabel: z.string().trim().min(1).max(32),
  sendSmsPermission: z.enum(['granted', 'denied']),
  selectedSubscriptionActive: z.boolean(),
}).strict();
export const LeaseRequestSchema = z.object({
  leaseId: z.string().min(1).max(128),
  runId: z.string().min(1).max(128),
  expiresAt: z.number().int().positive().safe(),
  generation: z.number().int().positive().safe().optional(),
  sessionGeneration: z.number().int().positive().safe(),
}).strict();

export const deviceCoordinatorName = (organizationId: string, deviceId: string): string =>
  `device:${organizationId}:${deviceId}`;

export const jsonResponse = (body: unknown, status = 200): Response => Response.json(body, { status });

export const deviceClaims = (request: Request, durableObjectName: string) => {
  const parsed = DeviceClaimsSchema.safeParse({
    organizationId: request.headers.get('x-verified-organization'),
    deviceId: request.headers.get('x-verified-device'),
  });
  return parsed.success && deviceCoordinatorName(parsed.data.organizationId, parsed.data.deviceId) === durableObjectName
    ? parsed.data
    : null;
};

export const isCurrentDeviceCredential = async (
  database: D1Database,
  organizationId: string,
  deviceId: string,
  credentialHash: string,
): Promise<boolean> => {
  try {
    return await createTrialDeviceRepository(database).isCurrentDeviceCredential(organizationId, deviceId, credentialHash);
  } catch {
    return false;
  }
};
