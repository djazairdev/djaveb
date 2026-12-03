import { createId } from '@djaveb/core';
import { createDemoVerificationRepository, type DemoVerificationRow, type DemoVerificationWriteInput } from '@djaveb/db/repositories';
import { DemoVerificationCallHandoffSchema, type DemoVerificationSnapshot } from '@djaveb/domain/demo-verification';
import type { ApiBindings } from '../api-types.ts';
import { deviceCoordinatorName } from '../durable-objects/device-coordinator.ts';
import { encryptDemoSmsPayload, hashDemoSmsValue } from './demo-sms-payload.ts';
import {
  encryptDemoVerificationDestination,
  generateDemoVerificationCode,
  hashDemoVerificationValue,
} from './demo-verification-crypto.ts';

export const demoVerificationCodeLifetimeMs = 5 * 60_000;
export const demoVerificationGrantLifetimeMs = 15 * 60_000;
export const demoVerificationResendCooldownMs = 60_000;
export const demoVerificationSendWindowMs = 15 * 60_000;
export const demoVerificationDailyWindowMs = 24 * 60 * 60_000;
export const demoVerificationMaxSendsPerWindow = 3;
export const demoVerificationMaxSendsPerDay = 10;
export const demoVerificationMaxCodeAttempts = 5;
const consentVersion = 'demo-call-consent-v1';

export const readDemoVerificationSecret = (environment: ApiBindings): string | null =>
  environment.DEMO_SMS_ENCRYPTION_KEY && environment.DEMO_SMS_ENCRYPTION_KEY.length >= 32
    ? environment.DEMO_SMS_ENCRYPTION_KEY
    : null;

export const makeDemoVerificationSnapshot = (row: DemoVerificationRow, now: number): DemoVerificationSnapshot => {
  const base = { verificationId: row.id, serverNowMs: now, grantExpiresAtMs: row.grant_expires_at };
  if (row.status === 'invalidated') return { ...base, status: 'invalidated', invalidatedAtMs: row.invalidated_at ?? now };
  if (row.status === 'verified') return {
    ...base,
    status: 'verified',
    callHandoff: DemoVerificationCallHandoffSchema.parse({
      status: row.call_handoff_status,
      reasonCode: row.call_handoff_reason_code,
    }),
  };
  type DeliveryStatus = Extract<DemoVerificationSnapshot, { status: 'awaiting_code' }>['challenge']['deliveryStatus'] | 'pending';
  const deliveryStatus: DeliveryStatus = row.sms_status === 'pending' || row.sms_status === 'claimed'
    ? 'pending'
    : row.sms_status === 'sent' || row.sms_status === 'failed' || row.sms_status === 'expired' || row.sms_status === 'ambiguous'
      ? row.sms_status
      : 'ambiguous';
  const isDeliveryTerminal = deliveryStatus === 'sent' || deliveryStatus === 'failed' || deliveryStatus === 'expired';
  const resendAvailableAtMs = isDeliveryTerminal ? row.resend_available_at : null;
  const canResend = isDeliveryTerminal && row.resend_available_at <= now && row.grant_expires_at > now;
  if (row.status === 'exhausted' || row.attempts_remaining === 0) {
    return { ...base, status: 'exhausted', challenge: {
      challengeVersion: row.challenge_version,
      deliveryStatus: deliveryStatus === 'pending' ? 'expired' : deliveryStatus,
      codeExpiresAtMs: row.code_expires_at,
      resendAvailableAtMs: null,
      canResend: false,
      attemptsRemaining: 0,
    } };
  }
  const challenge = {
    challengeVersion: row.challenge_version,
    deliveryStatus,
    codeExpiresAtMs: row.code_expires_at,
    resendAvailableAtMs,
    canResend,
    attemptsRemaining: row.attempts_remaining,
  };
  if (row.status === 'expired' || row.code_expires_at <= now) return { ...base, status: 'expired', challenge };
  if (row.status === 'pending_delivery' && deliveryStatus === 'pending') {
    return { ...base, status: 'pending_delivery', challenge: { ...challenge, deliveryStatus: 'pending' } };
  }
  return { ...base, status: 'awaiting_code', challenge: { ...challenge, deliveryStatus: deliveryStatus === 'pending' ? 'expired' : deliveryStatus } };
};

export const readDemoVerificationSnapshot = async (
  environment: ApiBindings,
  id: string,
  grantHash: string,
  now: number,
): Promise<{ kind: 'success'; snapshot: DemoVerificationSnapshot } | { kind: 'not_found' | 'grant_expired' }> => {
  const row = await createDemoVerificationRepository(environment.DB).getById(id, grantHash);
  if (row === null) return { kind: 'not_found' };
  if (row.grant_expires_at <= now) return { kind: 'grant_expired' };
  return { kind: 'success', snapshot: makeDemoVerificationSnapshot(row, now) };
};

export const buildDemoVerificationWriteInput = async (input: {
  environment: ApiBindings;
  organizationId: string;
  deviceId: string;
  verificationId: string;
  destination: string;
  destinationHash: string;
  requestFingerprint: string;
  grantHash: string;
  callType: string;
  callLanguage: string;
  operationIdempotencyHash: string;
  operationFingerprint: string;
  challengeVersion: number;
  now: number;
}): Promise<DemoVerificationWriteInput> => {
  const secret = readDemoVerificationSecret(input.environment);
  if (secret === null) throw new Error('DEMO_VERIFICATION_CONFIGURATION_UNAVAILABLE');
  const smsJobId = createId('sms');
  const code = generateDemoVerificationCode();
  const codeExpiresAt = input.now + demoVerificationCodeLifetimeMs;
  const smsIdempotencyHash = await hashDemoVerificationValue(secret,
    `sms-job:${input.verificationId}:${input.challengeVersion}`);
  const [codeVerifierHash, smsRequestFingerprint, smsPayload, destinationCiphertext] = await Promise.all([
    hashDemoVerificationValue(secret, `otp:${input.verificationId}:${input.challengeVersion}:${code}`),
    hashDemoSmsValue(secret, `${input.deviceId}\n${input.destination}\n${code}`),
    encryptDemoSmsPayload(secret, { destination: input.destination, code, expiresAt: codeExpiresAt }),
    encryptDemoVerificationDestination(secret, input.destination),
  ]);
  return {
    id: input.verificationId,
    organizationId: input.organizationId,
    deviceId: input.deviceId,
    destinationHash: input.destinationHash,
    destinationCiphertext,
    requestFingerprint: input.requestFingerprint,
    grantHash: input.grantHash,
    callType: input.callType,
    callLanguage: input.callLanguage,
    consentVersion,
    codeVerifierHash,
    smsJobId,
    smsRequestFingerprint,
    smsPayload,
    smsIdempotencyHash,
    operationIdempotencyHash: input.operationIdempotencyHash,
    operationFingerprint: input.operationFingerprint,
    now: input.now,
    codeExpiresAt,
    resendAvailableAt: input.now + demoVerificationResendCooldownMs,
    grantExpiresAt: input.now + demoVerificationGrantLifetimeMs,
  };
};

export const getDemoVerificationGateway = async (
  environment: ApiBindings,
  organizationId: string,
  deviceId: string,
  destinationHash: string,
) => {
  if (!organizationId || !deviceId || !environment.DEVICE_COORDINATOR || !environment.DEMO_SMS_QUEUE
    || !environment.DEMO_SMS_QUEUE_NAME) return 'gateway_unavailable' as const;
  const repository = createDemoVerificationRepository(environment.DB);
  const device = await repository.findApprovedDevice(organizationId, deviceId, destinationHash);
  if (device === null) return 'destination_not_allowed' as const;
  const coordinator = environment.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
  let response: Response;
  try {
    response = await coordinator.fetch(new Request('https://device-coordinator/sms/availability', {
      headers: { 'x-verified-organization': organizationId, 'x-verified-device': deviceId },
    }));
  } catch {
    return 'gateway_unavailable' as const;
  }
  if (!response.ok) return 'gateway_unavailable' as const;
  const payload: unknown = await response.json().catch(() => null);
  return typeof payload === 'object' && payload !== null && 'available' in payload && payload.available === true
    ? 'ready' as const
    : 'gateway_not_ready' as const;
};
