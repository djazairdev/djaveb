import { createId } from '@djaveb/core';
import { createDemoVerificationRepository } from '@djaveb/db/repositories';
import type { DemoVerificationCreateRequest, DemoVerificationSnapshot } from '@djaveb/domain/demo-verification';
import type { ApiBindings } from '../api-types.ts';
import { getDemoSmsDestinationHash } from './demo-sms-delivery-service.ts';
import {
  createDemoVerificationGrant,
  decryptDemoVerificationDestination,
  hashDemoVerificationValue,
} from './demo-verification-crypto.ts';
import { buildDemoVerificationWriteInput, getDemoVerificationGateway, readDemoVerificationSecret, readDemoVerificationSnapshot } from './demo-verification-helpers.ts';

export type DemoVerificationFailure =
  | 'configuration_unavailable'
  | 'destination_not_allowed'
  | 'gateway_unavailable'
  | 'gateway_not_ready'
  | 'rate_limited'
  | 'destination_active'
  | 'budget_exhausted'
  | 'device_busy'
  | 'idempotency_conflict'
  | 'not_found'
  | 'grant_expired'
  | 'cooldown_active'
  | 'delivery_unresolved'
  | 'invalid_state'
  | 'write_failed';

export type DemoVerificationCreateResult =
  | { kind: 'success'; grant: string; snapshot: DemoVerificationSnapshot; replay: boolean }
  | { kind: DemoVerificationFailure };

export type DemoVerificationStatusResult =
  | { kind: 'success'; snapshot: DemoVerificationSnapshot }
  | { kind: 'not_found' | 'grant_expired' };

export const cleanupExpiredDemoVerifications = async (
  environment: ApiBindings,
  now = Date.now(),
): Promise<void> => createDemoVerificationRepository(environment.DB).cleanupExpired(now);

export const createDemoVerification = async (
  environment: ApiBindings,
  input: DemoVerificationCreateRequest,
  idempotencyKey: string,
  now = Date.now(),
): Promise<DemoVerificationCreateResult> => {
  const secret = readDemoVerificationSecret(environment);
  const organizationId = environment.DEMO_SMS_GATEWAY_ORGANIZATION_ID;
  const deviceId = environment.DEMO_SMS_GATEWAY_DEVICE_ID;
  if (secret === null || !organizationId || !deviceId) return { kind: 'configuration_unavailable' };
  const [destinationHash, operationIdempotencyHash, requestFingerprint, operationFingerprint] = await Promise.all([
    getDemoSmsDestinationHash(secret, organizationId, input.phone),
    hashDemoVerificationValue(secret, `idempotency:${idempotencyKey}`),
    hashDemoVerificationValue(secret, `${organizationId}\n${input.phone}\n${input.callType}\n${input.callLanguage}\n${input.consent}`),
    hashDemoVerificationValue(secret, `create\n${organizationId}\n${input.phone}\n${input.callType}\n${input.callLanguage}\n${input.consent}`),
  ]);
  const repository = createDemoVerificationRepository(environment.DB);
  await repository.cleanupExpired(now);
  const prior = await repository.getOperation(operationIdempotencyHash, now);
  if (prior !== null) {
    if (prior.action !== 'create' || prior.request_fingerprint !== operationFingerprint) return { kind: 'idempotency_conflict' };
    const grant = await createDemoVerificationGrant(secret, idempotencyKey);
    const grantHash = await hashDemoVerificationValue(secret, `grant:${grant}`);
    const replay = await readDemoVerificationSnapshot(environment, prior.id, grantHash, now);
    return replay.kind === 'success' ? { kind: 'success', grant, snapshot: replay.snapshot, replay: true } : { kind: replay.kind };
  }
  const gateway = await getDemoVerificationGateway(environment, organizationId, deviceId, destinationHash);
  if (gateway !== 'ready') return { kind: gateway };
  const verificationId = createId('verify');
  const grant = await createDemoVerificationGrant(secret, idempotencyKey);
  const grantHash = await hashDemoVerificationValue(secret, `grant:${grant}`);
  const writeInput = await buildDemoVerificationWriteInput({
    environment, organizationId, deviceId, verificationId, destination: input.phone,
    destinationHash, requestFingerprint, grantHash,
    callType: input.callType, callLanguage: input.callLanguage, operationIdempotencyHash,
    operationFingerprint, challengeVersion: 1, now,
  });
  let created;
  try {
    created = await repository.create(writeInput);
  } catch (error) {
    if (error instanceof Error && error.message.includes('DEMO_SMS_BUDGET_EXHAUSTED')) return { kind: 'budget_exhausted' };
    if (error instanceof Error && error.message.includes('demo_sms_outbox_one_active_per_device_idx')) return { kind: 'device_busy' };
    throw error;
  }
  if (created !== 'created') {
    const concurrent = await repository.getOperation(operationIdempotencyHash, now);
    if (concurrent !== null) {
      if (concurrent.action !== 'create' || concurrent.request_fingerprint !== operationFingerprint) {
        return { kind: 'idempotency_conflict' };
      }
      const replay = await readDemoVerificationSnapshot(environment, concurrent.id, grantHash, now);
      return replay.kind === 'success'
        ? { kind: 'success', grant, snapshot: replay.snapshot, replay: true }
        : { kind: replay.kind };
    }
    if (created === 'failed') return { kind: 'write_failed' };
  }
  if (created !== 'created') return { kind: created };
  const snapshot = await readDemoVerificationSnapshot(environment, verificationId, grantHash, now);
  return snapshot.kind === 'success'
    ? { kind: 'success', grant, snapshot: snapshot.snapshot, replay: false }
    : { kind: snapshot.kind };
};

export const getDemoVerificationStatus = async (
  environment: ApiBindings,
  id: string,
  grant: string,
  now = Date.now(),
): Promise<DemoVerificationStatusResult> => {
  const secret = readDemoVerificationSecret(environment);
  if (secret === null) return { kind: 'not_found' };
  const grantHash = await hashDemoVerificationValue(secret, `grant:${grant}`);
  return readDemoVerificationSnapshot(environment, id, grantHash, now);
};

export const resendDemoVerification = async (
  environment: ApiBindings,
  input: { id: string; grant: string; expectedChallengeVersion: number; idempotencyKey: string },
  now = Date.now(),
): Promise<DemoVerificationStatusResult | { kind: DemoVerificationFailure }> => {
  const secret = readDemoVerificationSecret(environment);
  const organizationId = environment.DEMO_SMS_GATEWAY_ORGANIZATION_ID;
  const deviceId = environment.DEMO_SMS_GATEWAY_DEVICE_ID;
  if (secret === null || !organizationId || !deviceId) return { kind: 'configuration_unavailable' };
  const repository = createDemoVerificationRepository(environment.DB);
  await repository.cleanupExpired(now);
  const [grantHash, idempotencyHash, operationFingerprint] = await Promise.all([
    hashDemoVerificationValue(secret, `grant:${input.grant}`),
    hashDemoVerificationValue(secret, `idempotency:${input.idempotencyKey}`),
    hashDemoVerificationValue(secret, `resend\n${input.id}\n${input.expectedChallengeVersion}`),
  ]);
  const prior = await repository.getOperation(idempotencyHash, now);
  if (prior !== null) {
    if (prior.action !== 'resend' || prior.id !== input.id || prior.request_fingerprint !== operationFingerprint) return { kind: 'idempotency_conflict' };
    return readDemoVerificationSnapshot(environment, prior.id, grantHash, now);
  }
  const row = await repository.getById(input.id, grantHash);
  if (row === null) return { kind: 'not_found' };
  if (row.grant_expires_at <= now) return { kind: 'grant_expired' };
  if (row.challenge_version !== input.expectedChallengeVersion || row.status === 'invalidated' || row.status === 'verified') {
    return { kind: 'invalid_state' };
  }
  if (row.resend_available_at > now) return { kind: 'cooldown_active' };
  if (row.sms_status === 'pending' || row.sms_status === 'claimed' || row.sms_status === 'ambiguous') {
    return { kind: 'delivery_unresolved' };
  }
  if (row.destination_ciphertext === null) return { kind: 'invalid_state' };
  const destination = await decryptDemoVerificationDestination(secret, row.destination_ciphertext).catch(() => null);
  if (destination === null) return { kind: 'invalid_state' };
  const destinationHash = await getDemoSmsDestinationHash(secret, organizationId, destination);
  const gateway = await getDemoVerificationGateway(environment, organizationId, deviceId, destinationHash);
  if (gateway !== 'ready') return { kind: gateway };
  const operationIdempotencyHash = idempotencyHash;
  const writeInput = await buildDemoVerificationWriteInput({
    environment, organizationId, deviceId, verificationId: row.id, destination, destinationHash,
    requestFingerprint: row.request_fingerprint, grantHash, callType: row.call_type,
    callLanguage: row.call_language, operationIdempotencyHash, operationFingerprint,
    challengeVersion: row.challenge_version + 1, now,
  });
  try {
    const changed = await repository.resend({ ...writeInput, expectedChallengeVersion: row.challenge_version });
    if (!changed) return { kind: 'rate_limited' };
  } catch (error) {
    if (error instanceof Error && error.message.includes('DEMO_SMS_BUDGET_EXHAUSTED')) return { kind: 'budget_exhausted' };
    if (error instanceof Error && error.message.includes('demo_sms_outbox_one_active_per_device_idx')) return { kind: 'device_busy' };
    throw error;
  }
  return readDemoVerificationSnapshot(environment, row.id, grantHash, now);
};

export const invalidateDemoVerification = async (
  environment: ApiBindings,
  input: { id: string; grant: string; idempotencyKey: string },
  now = Date.now(),
): Promise<DemoVerificationStatusResult | { kind: DemoVerificationFailure }> => {
  const secret = readDemoVerificationSecret(environment);
  if (secret === null) return { kind: 'configuration_unavailable' };
  const repository = createDemoVerificationRepository(environment.DB);
  await repository.cleanupExpired(now);
  const [grantHash, idempotencyHash, fingerprint] = await Promise.all([
    hashDemoVerificationValue(secret, `grant:${input.grant}`),
    hashDemoVerificationValue(secret, `idempotency:${input.idempotencyKey}`),
    hashDemoVerificationValue(secret, `invalidate\n${input.id}`),
  ]);
  const prior = await repository.getOperation(idempotencyHash, now);
  if (prior !== null) {
    if (prior.action !== 'invalidate' || prior.id !== input.id || prior.request_fingerprint !== fingerprint) return { kind: 'idempotency_conflict' };
    return readDemoVerificationSnapshot(environment, prior.id, grantHash, now);
  }
  const row = await repository.getById(input.id, grantHash);
  if (row === null) return { kind: 'not_found' };
  if (row.grant_expires_at <= now) return { kind: 'grant_expired' };
  const invalidated = await repository.invalidate({
    id: input.id, grantHash, operationIdempotencyHash: idempotencyHash,
    operationFingerprint: fingerprint, now,
  });
  if (!invalidated) return { kind: 'invalid_state' };
  return readDemoVerificationSnapshot(environment, input.id, grantHash, now);
};

export const validateDemoVerificationGrant = (grant: string): boolean => /^[A-Za-z0-9_-]{43}$/.test(grant);
