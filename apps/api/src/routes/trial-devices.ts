import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { DeviceCredentialRequestSchema, CreateDevicePairingTokenRequestSchema, EnrollDeviceRequestSchema, TrialEnrollmentRequestSchema } from '@djaveb/domain/devices';
import { IdentifierSchema } from '@djaveb/core';
import { Hono } from 'hono';
import { type ApiBindings, type ApiContext, type ApiVariables, jsonError, type SessionProvider } from '../api-types.ts';
import {
  authenticateDeviceCredential,
  enrollDeviceFromPairingToken,
  enrollDeviceWithPairingToken,
  enrollOrganizationTrial,
  getOrganizationDevice,
  getOrganizationTrial,
  issueDevicePairingToken,
  listOrganizationDevices,
  maximumDevicePairingTokenLifetimeSeconds,
  resolveDevicePairingTokenLifetimeMs,
  revokeOrganizationDevice,
  rotateOrganizationDeviceCredential,
} from '../services/trial-device-service.ts';
import { requireTenantAccess, resolveSession } from '../services/tenant-access.ts';
import { deviceCoordinatorName } from '../durable-objects/device-coordinator.ts';

const readJsonBody = async (context: ApiContext): Promise<unknown | null> => {
  try {
    return await context.req.json();
  } catch {
    return null;
  }
};

const requirePermission = async (
  context: ApiContext,
  sessionProvider: SessionProvider | undefined,
  permission: 'organization:manage' | 'devices:read_status' | 'devices:manage',
) => {
  const access = await requireTenantAccess(context, sessionProvider);
  if ('error' in access) return access;
  return hasMerchantPermission(access.role, permission)
    ? access
    : { error: jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot manage this resource.') };
};

const parseDeviceId = (context: ApiContext): string | null => {
  const result = IdentifierSchema.safeParse(context.req.param('deviceId'));
  return result.success ? result.data : null;
};

export const createTrialDeviceRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.get('/devices/control', async (context) => {
    if (context.req.header('upgrade')?.toLowerCase() !== 'websocket') {
      return jsonError(context, 400, 'WEBSOCKET_REQUIRED', 'A device control connection is required.');
    }
    const authorization = context.req.header('authorization') ?? '';
    const match = authorization.match(/^Bearer (device_[A-Za-z0-9_-]{48,96})$/);
    if (!match) return jsonError(context, 401, 'DEVICE_UNAUTHENTICATED', 'The device credential is invalid.');
    const device = await authenticateDeviceCredential(context.env.DB, match[1]);
    if (device === null) return jsonError(context, 401, 'DEVICE_UNAUTHENTICATED', 'The device credential is invalid.');
    if (!context.env.DEVICE_COORDINATOR) {
      return jsonError(context, 503, 'DEVICE_COORDINATOR_UNAVAILABLE', 'The device control service is unavailable.');
    }
    const coordinator = context.env.DEVICE_COORDINATOR.getByName(
      deviceCoordinatorName(device.organizationId, device.deviceId),
    );
    const headers = new Headers(context.req.raw.headers);
    headers.delete('authorization');
    headers.set('x-verified-organization', device.organizationId);
    headers.set('x-verified-device', device.deviceId);
    headers.set('x-verified-device-credential-hash', device.credentialHash);
    const response = await coordinator.fetch(new Request('https://device-coordinator/connect', {
      method: 'GET',
      headers,
    }));
    return response;
  });

  routes.get('/trial', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'organization:manage');
    if ('error' in access) return access.error;
    const enrollment = await getOrganizationTrial(context.env.DB, access.organizationId);
    return context.json({ enrollment });
  });

  routes.post('/trial/enroll', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'organization:manage');
    if ('error' in access) return access.error;
    const parsed = TrialEnrollmentRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The trial request is invalid.');
    const enrollment = await enrollOrganizationTrial(context.env.DB, access.organizationId, access.session.user.id);
    return context.json({ enrollment });
  });

  routes.post('/devices/pairing-tokens', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:manage');
    if ('error' in access) return access.error;
    if (access.role !== 'owner') return jsonError(context, 403, 'FORBIDDEN', 'Only the workspace owner can issue a device pairing token.');
    const parsed = CreateDevicePairingTokenRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The pairing request is invalid.');
    const operatorCodeIsEnabled = context.env.STAGING_CUSTOM_PAIRING_CODE_ENABLED === true &&
      context.env.DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS === maximumDevicePairingTokenLifetimeSeconds;
    if (parsed.data.operatorPairingCode !== undefined && !operatorCodeIsEnabled) {
      return jsonError(context, 403, 'CUSTOM_PAIRING_CODE_STAGING_ONLY', 'Custom pairing codes are not enabled for this environment.');
    }
    const lifetimeMs = resolveDevicePairingTokenLifetimeMs(context.env.DEVICE_PAIRING_TOKEN_LIFETIME_SECONDS);
    if (lifetimeMs === null) return jsonError(context, 503, 'PAIRING_UNAVAILABLE', 'Device pairing is temporarily unavailable.');
    const result = await issueDevicePairingToken(
      context.env.DB,
      access.organizationId,
      access.session.user.id,
      Date.now(),
      lifetimeMs,
      parsed.data.operatorPairingCode,
    );
    if (result.kind === 'conflict') {
      return jsonError(context, 409, 'PAIRING_CODE_CONFLICT', 'The pairing code cannot be registered.');
    }
    if (result.kind === 'operator_code') {
      return context.json({ expiresAt: result.expiresAt, registration: result.registration }, 201);
    }
    return context.json({ pairingToken: result.pairingToken, expiresAt: result.expiresAt }, 201);
  });

  routes.post('/devices/enroll', async (context) => {
    const parsed = EnrollDeviceRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The device enrollment request is invalid.');
    const session = await resolveSession(context.env, context.req.raw.headers, sessionProvider);
    let result: Awaited<ReturnType<typeof enrollDeviceWithPairingToken>>;
    if (session.session !== null) {
      const access = await requirePermission(context, sessionProvider, 'devices:manage');
      if ('error' in access) return access.error;
      result = await enrollDeviceWithPairingToken(context.env.DB, access.organizationId, access.session.user.id, parsed.data);
    } else {
      result = await enrollDeviceFromPairingToken(context.env.DB, parsed.data);
    }
    if (result.kind === 'pairing_token_invalid') {
      return jsonError(context, 409, 'PAIRING_TOKEN_INVALID', 'The pairing token is expired or has already been used.');
    }
    return context.json({ device: result.device, deviceToken: result.deviceToken }, 201);
  });

  routes.get('/devices', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:read_status');
    if ('error' in access) return access.error;
    const devices = await listOrganizationDevices(context.env.DB, access.organizationId);
    return context.json({ devices });
  });

  routes.get('/devices/:deviceId', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:read_status');
    if ('error' in access) return access.error;
    const deviceId = parseDeviceId(context);
    if (deviceId === null) return jsonError(context, 400, 'INVALID_INPUT', 'The device identifier is invalid.');
    const device = await getOrganizationDevice(context.env.DB, access.organizationId, deviceId);
    return device === null
      ? jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The device was not found in this workspace.')
      : context.json({ device });
  });

  routes.post('/devices/:deviceId/rotate-credential', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:manage');
    if ('error' in access) return access.error;
    const deviceId = parseDeviceId(context);
    if (deviceId === null) return jsonError(context, 400, 'INVALID_INPUT', 'The device identifier is invalid.');
    const parsed = DeviceCredentialRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The credential rotation request is invalid.');
    const result = await rotateOrganizationDeviceCredential(
      context.env.DB, access.organizationId, deviceId, access.session.user.id,
    );
    if (result !== null) {
      if (context.env.DEVICE_COORDINATOR) {
        const coordinator = context.env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(access.organizationId, deviceId));
        const response = await coordinator.fetch(new Request('https://device-coordinator/credential-rotated', {
          method: 'POST',
          headers: { 'x-verified-organization': access.organizationId, 'x-verified-device': deviceId },
        }));
        if (!response.ok) {
          return jsonError(context, 503, 'DEVICE_CREDENTIAL_SYNC_PENDING', 'The device credential rotated but session invalidation is still synchronizing.');
        }
      }
      return context.json({ deviceId, deviceToken: result.deviceToken });
    }
    const device = await getOrganizationDevice(context.env.DB, access.organizationId, deviceId);
    return device === null
      ? jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The device was not found in this workspace.')
      : jsonError(context, 409, 'DEVICE_REVOKED', 'A revoked device credential cannot be rotated.');
  });

  routes.post('/devices/:deviceId/revoke', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:manage');
    if ('error' in access) return access.error;
    const deviceId = parseDeviceId(context);
    if (deviceId === null) return jsonError(context, 400, 'INVALID_INPUT', 'The device identifier is invalid.');
    const parsed = DeviceCredentialRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The device revocation request is invalid.');
    const result = await revokeOrganizationDevice(
      context.env.DB, access.organizationId, deviceId, access.session.user.id,
    );
    if (result === 'not_found') return jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The device was not found in this workspace.');
    if (context.env.DEVICE_COORDINATOR) {
      const coordinator = context.env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(access.organizationId, deviceId));
      const response = await coordinator.fetch(new Request('https://device-coordinator/revoke', {
        method: 'POST',
        headers: { 'x-verified-organization': access.organizationId, 'x-verified-device': deviceId },
      }));
      if (!response.ok) return jsonError(context, 503, 'DEVICE_REVOCATION_SYNC_PENDING', 'Device revocation is still synchronizing.');
    }
    const device = await getOrganizationDevice(context.env.DB, access.organizationId, deviceId);
    return device === null ? jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The device was not found in this workspace.') : context.json({ device });
  });

  return routes;
};
