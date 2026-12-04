import { createId } from '@djaveb/core';
import { createTrialDeviceRepository } from '@djaveb/db/repositories';
import { DeviceSummarySchema, TrialEnrollmentSchema } from '@djaveb/domain/devices';
import type { DeviceSummary, EnrollDeviceRequest, TrialEnrollment } from '@djaveb/domain/devices';

export const defaultDevicePairingTokenLifetimeMs = 10 * 60_000;
export const minimumDevicePairingTokenLifetimeSeconds = 10 * 60;
export const maximumDevicePairingTokenLifetimeSeconds = 30 * 24 * 60 * 60;

export const resolveDevicePairingTokenLifetimeMs = (configuredSeconds: number | undefined): number | null => {
  if (configuredSeconds === undefined) return defaultDevicePairingTokenLifetimeMs;
  if (!Number.isSafeInteger(configuredSeconds) || configuredSeconds < minimumDevicePairingTokenLifetimeSeconds ||
      configuredSeconds > maximumDevicePairingTokenLifetimeSeconds) return null;
  return configuredSeconds * 1000;
};

export type DevicePairingTokenIssueResult =
  | { kind: 'generated'; pairingToken: string; expiresAt: number }
  | { kind: 'operator_code'; expiresAt: number; registration: 'created' | 'existing' }
  | { kind: 'conflict' };

const createOpaqueToken = (prefix: 'pair' | 'device'): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const value = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${value}`;
};

const hashCredential = async (credential: string): Promise<string> => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(credential));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const enrollOrganizationTrial = async (
  database: D1Database,
  organizationId: string,
  actorUserId: string,
  now = Date.now(),
): Promise<TrialEnrollment> => {
  const stored = await createTrialDeviceRepository(database).enrollTrial({ organizationId, actorUserId, now });
  return TrialEnrollmentSchema.parse({
    ...stored,
    status: 'enrolled',
    allowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
  });
};

export const getOrganizationTrial = (
  database: D1Database,
  organizationId: string,
): Promise<TrialEnrollment | null> => createTrialDeviceRepository(database).getTrial(organizationId)
  .then((stored) => stored === null ? null : TrialEnrollmentSchema.parse({
    ...stored,
    status: 'enrolled',
    allowance: { status: 'unavailable', reason: 'quota_source_unavailable' },
  }));

export const issueDevicePairingToken = async (
  database: D1Database,
  organizationId: string,
  actorUserId: string,
  now = Date.now(),
  lifetimeMs = defaultDevicePairingTokenLifetimeMs,
  operatorPairingCode?: string,
): Promise<DevicePairingTokenIssueResult> => {
  const pairingToken = operatorPairingCode ?? createOpaqueToken('pair');
  const expiresAt = now + lifetimeMs;
  const created = await createTrialDeviceRepository(database).createPairingToken({
    tokenHash: await hashCredential(pairingToken),
    organizationId,
    actorUserId,
    expiresAt,
    now,
  });
  if (created.kind === 'conflict') return { kind: 'conflict' };
  if (operatorPairingCode !== undefined) return {
    kind: 'operator_code',
    expiresAt: created.expiresAt,
    registration: created.kind,
  };
  return { kind: 'generated', pairingToken, expiresAt: created.expiresAt };
};

export type EnrollDeviceResult =
  | { kind: 'enrolled'; device: DeviceSummary; deviceToken: string }
  | { kind: 'pairing_token_invalid' };

export const enrollDeviceWithPairingToken = async (
  database: D1Database,
  organizationId: string,
  actorUserId: string,
  input: EnrollDeviceRequest,
  now = Date.now(),
): Promise<EnrollDeviceResult> => {
  const deviceToken = createOpaqueToken('device');
  const device = await createTrialDeviceRepository(database).enrollDevice({
    pairingTokenHash: await hashCredential(input.pairingToken),
    credentialHash: await hashCredential(deviceToken),
    organizationId,
    deviceId: createId('device'),
    displayName: input.displayName,
    model: input.model ?? null,
    osBuild: input.osBuild ?? null,
    appVersion: input.appVersion ?? null,
    actorUserId,
    now,
  });
  return device === null
    ? { kind: 'pairing_token_invalid' }
    : { kind: 'enrolled', device: DeviceSummarySchema.parse(device), deviceToken };
};

export const enrollDeviceFromPairingToken = async (
  database: D1Database,
  input: EnrollDeviceRequest,
  now = Date.now(),
): Promise<EnrollDeviceResult> => {
  const deviceToken = createOpaqueToken('device');
  const enrolled = await createTrialDeviceRepository(database).enrollDeviceFromPairingToken({
    pairingTokenHash: await hashCredential(input.pairingToken),
    credentialHash: await hashCredential(deviceToken),
    deviceId: createId('device'),
    displayName: input.displayName,
    model: input.model ?? null,
    osBuild: input.osBuild ?? null,
    appVersion: input.appVersion ?? null,
    now,
  });
  return enrolled === null ? { kind: 'pairing_token_invalid' } : {
    kind: 'enrolled',
    device: DeviceSummarySchema.parse(enrolled.device),
    deviceToken,
  };
};

export const listOrganizationDevices = async (database: D1Database, organizationId: string): Promise<DeviceSummary[]> =>
  (await createTrialDeviceRepository(database).listDevices(organizationId)).map((device) => DeviceSummarySchema.parse(device));

export const getOrganizationDevice = (
  database: D1Database,
  organizationId: string,
  deviceId: string,
): Promise<DeviceSummary | null> => createTrialDeviceRepository(database).getDevice(organizationId, deviceId)
  .then((device) => device === null ? null : DeviceSummarySchema.parse(device));

export const rotateOrganizationDeviceCredential = async (
  database: D1Database,
  organizationId: string,
  deviceId: string,
  actorUserId: string,
  now = Date.now(),
): Promise<{ deviceToken: string; credentialHash: string } | null> => {
  const deviceToken = createOpaqueToken('device');
  const credentialHash = await hashCredential(deviceToken);
  const rotated = await createTrialDeviceRepository(database).rotateDeviceCredential(
    organizationId, deviceId, credentialHash, actorUserId, now,
  );
  return rotated ? { deviceToken, credentialHash } : null;
};

export const revokeOrganizationDevice = (
  database: D1Database,
  organizationId: string,
  deviceId: string,
  actorUserId: string,
  now = Date.now(),
) => createTrialDeviceRepository(database).revokeDevice(organizationId, deviceId, actorUserId, now);

export const authenticateDeviceCredential = async (database: D1Database, credential: string) => {
  const credentialHash = await hashCredential(credential);
  const device = await createTrialDeviceRepository(database).findActiveDeviceByCredentialHash(credentialHash);
  return device === null ? null : { ...device, credentialHash };
};
