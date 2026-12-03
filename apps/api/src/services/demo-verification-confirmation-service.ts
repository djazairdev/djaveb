import { createDemoVerificationConfirmationRepository, createDemoVerificationRepository } from '@djaveb/db/repositories';
import type { DemoVerificationConfirmRequest, DemoVerificationSnapshot } from '@djaveb/domain/demo-verification';
import type { ApiBindings } from '../api-types.ts';
import { hashDemoVerificationValue, matchesDemoVerificationHash } from './demo-verification-crypto.ts';
import { readDemoVerificationSecret, readDemoVerificationSnapshot } from './demo-verification-helpers.ts';

export type DemoVerificationConfirmResult =
  | { kind: 'success'; snapshot: DemoVerificationSnapshot }
  | { kind: 'configuration_unavailable' | 'not_found' | 'grant_expired' | 'challenge_stale' | 'delivery_unresolved' | 'invalid_state' | 'idempotency_conflict' };

const resolveConfirmationOperation = async (
  environment: ApiBindings,
  input: { id: string; grantHash: string; idempotencyHash: string; operationFingerprint: string; now: number },
): Promise<DemoVerificationConfirmResult | null> => {
  const operation = await createDemoVerificationRepository(environment.DB).getOperation(input.idempotencyHash, input.now);
  if (operation === null) return null;
  if (operation.grant_hash !== input.grantHash) return { kind: 'not_found' };
  if (operation.action !== 'confirm' || operation.id !== input.id
    || operation.request_fingerprint !== input.operationFingerprint) return { kind: 'idempotency_conflict' };
  return readDemoVerificationSnapshot(environment, input.id, input.grantHash, input.now);
};

export const confirmDemoVerification = async (
  environment: ApiBindings,
  input: { id: string; grant: string; idempotencyKey: string; request: DemoVerificationConfirmRequest },
  now = Date.now(),
): Promise<DemoVerificationConfirmResult> => {
  const secret = readDemoVerificationSecret(environment);
  if (secret === null) return { kind: 'configuration_unavailable' };
  const [grantHash, idempotencyHash, codeVerifierHash] = await Promise.all([
    hashDemoVerificationValue(secret, `grant:${input.grant}`),
    hashDemoVerificationValue(secret, `idempotency:${input.idempotencyKey}`),
    hashDemoVerificationValue(secret, `otp:${input.id}:${input.request.expectedChallengeVersion}:${input.request.code}`),
  ]);
  const operationFingerprint = await hashDemoVerificationValue(secret,
    `confirm\n${input.id}\n${input.request.expectedChallengeVersion}\n${codeVerifierHash}`);
  const operationInput = { id: input.id, grantHash, idempotencyHash, operationFingerprint, now };
  const repository = createDemoVerificationRepository(environment.DB);
  await repository.cleanupExpired(now);
  const prior = await resolveConfirmationOperation(environment, operationInput);
  if (prior !== null) return prior;
  const row = await repository.getById(input.id, grantHash);
  if (row === null) return { kind: 'not_found' };
  if (row.grant_expires_at <= now) return { kind: 'grant_expired' };
  if (row.challenge_version !== input.request.expectedChallengeVersion) return { kind: 'challenge_stale' };
  if (row.status === 'verified') return recordVerifiedReplay(environment, row, operationInput, codeVerifierHash);
  if (row.status === 'exhausted' || row.code_expires_at <= now) {
    return readDemoVerificationSnapshot(environment, row.id, grantHash, now);
  }
  if (row.status === 'invalidated') return { kind: 'invalid_state' };
  if (row.sms_status !== 'sent') return { kind: 'delivery_unresolved' };
  if (row.status !== 'pending_delivery' && row.status !== 'awaiting_code') return { kind: 'invalid_state' };
  const confirmationRepository = createDemoVerificationConfirmationRepository(environment.DB);
  const writeInput = {
    id: row.id,
    grantHash,
    challengeVersion: row.challenge_version,
    operationIdempotencyHash: idempotencyHash,
    operationFingerprint,
    now,
    grantExpiresAt: row.grant_expires_at,
  };
  try {
    const accepted = matchesDemoVerificationHash(row.code_verifier_hash, codeVerifierHash)
      ? await confirmationRepository.consumeCorrectCode(writeInput)
      : await confirmationRepository.consumeIncorrectCode(writeInput);
    if (accepted) return readDemoVerificationSnapshot(environment, row.id, grantHash, now);
  } catch (error) {
    const replay = await resolveConfirmationOperation(environment, operationInput);
    if (replay !== null) return replay;
    throw error;
  }
  const replay = await resolveConfirmationOperation(environment, operationInput);
  if (replay !== null) return replay;
  const current = await repository.getById(row.id, grantHash);
  if (current === null) return { kind: 'not_found' };
  if (current.grant_expires_at <= now) return { kind: 'grant_expired' };
  if (current.challenge_version !== input.request.expectedChallengeVersion) return { kind: 'challenge_stale' };
  if (current.status === 'verified' && matchesDemoVerificationHash(current.code_verifier_hash, codeVerifierHash)) {
    return recordVerifiedReplay(environment, current, operationInput, codeVerifierHash);
  }
  if (current.status === 'exhausted' || current.code_expires_at <= now) {
    return readDemoVerificationSnapshot(environment, current.id, grantHash, now);
  }
  return { kind: current.sms_status === 'sent' ? 'invalid_state' : 'delivery_unresolved' };
};

const recordVerifiedReplay = async (
  environment: ApiBindings,
  row: { id: string; grant_expires_at: number; challenge_version: number; status: string; code_verifier_hash: string },
  operationInput: { id: string; grantHash: string; idempotencyHash: string; operationFingerprint: string; now: number },
  codeVerifierHash: string,
): Promise<DemoVerificationConfirmResult> => {
  if (row.status !== 'verified' || !matchesDemoVerificationHash(row.code_verifier_hash, codeVerifierHash)) {
    return { kind: 'invalid_state' };
  }
  await createDemoVerificationConfirmationRepository(environment.DB).recordVerifiedReplay({
    id: row.id,
    grantHash: operationInput.grantHash,
    challengeVersion: row.challenge_version,
    operationIdempotencyHash: operationInput.idempotencyHash,
    operationFingerprint: operationInput.operationFingerprint,
    now: operationInput.now,
    grantExpiresAt: row.grant_expires_at,
  });
  const replay = await resolveConfirmationOperation(environment, operationInput);
  return replay ?? { kind: 'invalid_state' };
};
