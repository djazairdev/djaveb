import { createId, createMoney } from '@djaveb/core';
import { createDemoSmsDeliveryRepository } from '@djaveb/db/repositories';
import { z } from 'zod';
import type { ApiBindings } from '../api-types.ts';
import { decryptDemoSmsPayload, encryptDemoSmsPayload, hashDemoSmsValue, readDemoSmsEncryptionKey } from './demo-sms-payload.ts';

export const DemoSmsCreateRequestSchema = z.object({
  destination: z.string().regex(/^\+213[567][0-9]{8}$/),
  code: z.string().regex(/^[0-9]{6}$/),
  idempotencyKey: z.string().min(16).max(128).regex(/^[A-Za-z0-9_-]+$/),
}).strict();
export const DemoSmsDestinationRequestSchema = z.object({ destination: z.string().regex(/^\+213[567][0-9]{8}$/) }).strict();
export const DemoSmsDestinationIdSchema = z.string().regex(/^[a-f0-9]{64}$/);
export const DemoSmsReconciliationRequestSchema = z.object({ outcome: z.enum(['sent', 'failed']) }).strict();

export const demoSmsCost = createMoney(500, 'DZD');
export const demoSmsLifetimeMs = 5 * 60_000;

export const getDemoSmsDestinationHash = (secret: string, organizationId: string, destination: string): Promise<string> =>
  hashDemoSmsValue(secret, `djaveb:demo-sms-destination:v1:${organizationId}:${destination}`);

const getDemoSmsRequestFingerprint = (
  secret: string,
  deviceId: string,
  input: z.infer<typeof DemoSmsCreateRequestSchema>,
): Promise<string> => hashDemoSmsValue(secret, `${deviceId}\n${input.destination}\n${input.code}`);

const getDemoSmsIdempotencyHash = (
  secret: string,
  organizationId: string,
  idempotencyKey: string,
): Promise<string> => hashDemoSmsValue(secret, `${organizationId}\n${idempotencyKey}`);

const readMatchingDemoSmsReplay = async (
  environment: ApiBindings,
  organizationId: string,
  deviceId: string,
  input: z.infer<typeof DemoSmsCreateRequestSchema>,
): Promise<{ status: DemoSmsStatusView; isReplay: true } | null> => {
  const secret = readDemoSmsEncryptionKey(environment);
  if (secret === null) throw new Error('DEMO_SMS_ENCRYPTION_UNAVAILABLE');
  const [requestFingerprint, idempotencyHash] = await Promise.all([
    getDemoSmsRequestFingerprint(secret, deviceId, input),
    getDemoSmsIdempotencyHash(secret, organizationId, input.idempotencyKey),
  ]);
  const prior = await createDemoSmsDeliveryRepository(environment.DB)
    .getByIdempotencyKey(idempotencyHash, organizationId);
  if (prior === null) return null;
  if (prior.request_fingerprint !== requestFingerprint || prior.device_id !== deviceId
    || prior.organization_id !== organizationId) {
    throw new Error('DEMO_SMS_IDEMPOTENCY_CONFLICT');
  }
  return { status: toStatus(prior), isReplay: true };
};

export const getDemoSmsReplay = (
  environment: ApiBindings,
  organizationId: string,
  deviceId: string,
  input: z.infer<typeof DemoSmsCreateRequestSchema>,
): Promise<{ status: DemoSmsStatusView; isReplay: true } | null> =>
  readMatchingDemoSmsReplay(environment, organizationId, deviceId, input);

export const allowDemoSmsDestination = async (
  environment: ApiBindings,
  organizationId: string,
  actorUserId: string,
  destination: string,
  now = Date.now(),
) => {
  const secret = readDemoSmsEncryptionKey(environment);
  if (secret === null) throw new Error('DEMO_SMS_ENCRYPTION_UNAVAILABLE');
  const destinationHash = await getDemoSmsDestinationHash(secret, organizationId, destination);
  await createDemoSmsDeliveryRepository(environment.DB).allowDestination({
    organizationId,
    destinationHash,
    lastDigits: destination.slice(-4),
    actorUserId,
    now,
  });
  return { destinationId: destinationHash, maskedDestination: `+213****${destination.slice(-4)}` };
};

export const revokeDemoSmsDestination = async (
  environment: ApiBindings,
  organizationId: string,
  destinationId: string,
  actorUserId: string,
  now = Date.now(),
): Promise<boolean> => createDemoSmsDeliveryRepository(environment.DB).revokeDestination({
  organizationId,
  destinationHash: destinationId,
  actorUserId,
  now,
});

export interface DemoSmsStatusView {
  id: string;
  status: 'pending' | 'claimed' | 'sent' | 'failed' | 'ambiguous' | 'expired';
  createdAt: number;
  expiresAt: number;
  completedAt: number | null;
}

const toStatus = (row: {
  id: string;
  status: DemoSmsStatusView['status'];
  created_at: number;
  expires_at: number;
  completed_at: number | null;
}): DemoSmsStatusView => ({
  id: row.id,
  status: row.status,
  createdAt: row.created_at,
  expiresAt: row.expires_at,
  completedAt: row.completed_at,
});

export const createDemoSmsDelivery = async (
  environment: ApiBindings,
  organizationId: string,
  deviceId: string,
  input: z.infer<typeof DemoSmsCreateRequestSchema>,
  now = Date.now(),
): Promise<{ status: DemoSmsStatusView; isReplay: boolean }> => {
  const secret = readDemoSmsEncryptionKey(environment);
  if (secret === null) throw new Error('DEMO_SMS_ENCRYPTION_UNAVAILABLE');
  const replay = await readMatchingDemoSmsReplay(environment, organizationId, deviceId, input);
  if (replay !== null) return replay;
  const destinationHash = await getDemoSmsDestinationHash(secret, organizationId, input.destination);
  if (!await createDemoSmsDeliveryRepository(environment.DB).isDestinationApproved(organizationId, destinationHash)) {
    throw new Error('DEMO_SMS_DESTINATION_NOT_ELIGIBLE');
  }
  const requestFingerprint = await getDemoSmsRequestFingerprint(secret, deviceId, input);
  const idempotencyHash = await getDemoSmsIdempotencyHash(secret, organizationId, input.idempotencyKey);
  const repository = createDemoSmsDeliveryRepository(environment.DB);
  const expiresAt = now + demoSmsLifetimeMs;
  const encryptedPayload = await encryptDemoSmsPayload(secret, { destination: input.destination, code: input.code, expiresAt });
  const id = createId('sms');
  const row = await repository.create({
    id,
    organization_id: organizationId,
    device_id: deviceId,
    destination_hash: destinationHash,
    request_fingerprint: requestFingerprint,
    encrypted_payload: encryptedPayload,
    idempotency_key: idempotencyHash,
    reserved_minor: demoSmsCost.amount_minor,
    created_at: now,
    expires_at: expiresAt,
  });
  return { status: toStatus(row), isReplay: row.id !== id };
};

export const getDemoSmsStatus = async (
  environment: ApiBindings,
  id: string,
  organizationId: string,
  deviceId: string,
): Promise<DemoSmsStatusView | null> => {
  const row = await createDemoSmsDeliveryRepository(environment.DB).get(id);
  return row === null || row.organization_id !== organizationId || row.device_id !== deviceId ? null : toStatus(row);
};

export const claimDemoSmsCommand = async (
  environment: ApiBindings,
  organizationId: string,
  id: string,
  deviceId: string,
  now = Date.now(),
) => {
  const secret = readDemoSmsEncryptionKey(environment);
  if (secret === null) throw new Error('DEMO_SMS_ENCRYPTION_UNAVAILABLE');
  const repository = createDemoSmsDeliveryRepository(environment.DB);
  const pending = await repository.get(id);
  if (pending === null || pending.organization_id !== organizationId || pending.device_id !== deviceId || pending.status !== 'pending') return null;
  if (pending.encrypted_payload === null) {
    await repository.expirePending(id, deviceId, now);
    return null;
  }
  let payload: Awaited<ReturnType<typeof decryptDemoSmsPayload>>;
  try {
    payload = await decryptDemoSmsPayload(secret, pending.encrypted_payload);
  } catch {
    await repository.expirePending(id, deviceId, now);
    return null;
  }
  if (payload.expiresAt !== pending.expires_at || payload.expiresAt <= now) {
    await repository.expirePending(id, deviceId, now);
    return null;
  }
  const row = await repository.claimApproved(id, deviceId, organizationId, now);
  if (row === null) {
    const current = await repository.get(id);
    if (current?.device_id === deviceId && current.status === 'pending') {
      await repository.expirePending(id, deviceId, now);
    }
    return null;
  }
  return { type: 'sms_send' as const, jobId: row.id, expiresAt: row.expires_at, destination: payload.destination, code: payload.code };
};

export const recordDemoSmsReceipt = (
  environment: ApiBindings,
  id: string,
  organizationId: string,
  deviceId: string,
  result: 'sent' | 'failed' | 'ambiguous',
  now = Date.now(),
): Promise<boolean> => createDemoSmsDeliveryRepository(environment.DB).finish(id, organizationId, deviceId, result, now);

export const reconcileDemoSmsDelivery = (
  environment: ApiBindings,
  input: {
    organizationId: string;
    deviceId: string;
    jobId: string;
    actorUserId: string;
    outcome: 'sent' | 'failed';
    now?: number;
  },
): Promise<boolean> => createDemoSmsDeliveryRepository(environment.DB).reconcileAmbiguous({
  ...input,
  now: input.now ?? Date.now(),
});
