import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { IdentifierSchema } from '@djaveb/core';
import { Hono } from 'hono';
import { type ApiBindings, type ApiContext, type ApiVariables, jsonError, type SessionProvider } from '../api-types.ts';
import { deviceCoordinatorName } from '../durable-objects/device-coordinator.ts';
import {
  allowDemoSmsDestination,
  createDemoSmsDelivery,
  DemoSmsCreateRequestSchema,
  DemoSmsDestinationIdSchema,
  DemoSmsDestinationRequestSchema,
  DemoSmsReconciliationRequestSchema,
  getDemoSmsStatus,
  getDemoSmsReplay,
  reconcileDemoSmsDelivery,
  revokeDemoSmsDestination,
} from '../services/demo-sms-delivery-service.ts';
import { getOrganizationDevice } from '../services/trial-device-service.ts';
import { requireTenantAccess } from '../services/tenant-access.ts';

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

export const createTrialSmsRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.post('/devices/sms-destinations', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'organization:manage');
    if ('error' in access) return access.error;
    if (access.role !== 'owner') return jsonError(context, 403, 'FORBIDDEN', 'Only the workspace owner can approve SMS destinations.');
    const parsed = DemoSmsDestinationRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The SMS destination is invalid.');
    try {
      return context.json(await allowDemoSmsDestination(
        context.env, access.organizationId, access.session.user.id, parsed.data.destination,
      ), 201);
    } catch (error) {
      if (error instanceof Error && error.message === 'DEMO_SMS_ENCRYPTION_UNAVAILABLE') {
        return jsonError(context, 503, 'SMS_DELIVERY_UNAVAILABLE', 'SMS destination management is temporarily unavailable.');
      }
      throw error;
    }
  });

  routes.delete('/devices/sms-destinations/:destinationId', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'organization:manage');
    if ('error' in access) return access.error;
    if (access.role !== 'owner') return jsonError(context, 403, 'FORBIDDEN', 'Only the workspace owner can revoke SMS destinations.');
    const destinationId = DemoSmsDestinationIdSchema.safeParse(context.req.param('destinationId'));
    if (!destinationId.success) return jsonError(context, 400, 'INVALID_INPUT', 'The SMS destination identifier is invalid.');
    const revoked = await revokeDemoSmsDestination(
      context.env, access.organizationId, destinationId.data, access.session.user.id,
    );
    return revoked ? context.json({ revoked: true })
      : jsonError(context, 404, 'SMS_DESTINATION_NOT_FOUND', 'The SMS destination was not found.');
  });

  routes.post('/devices/:deviceId/sms-jobs', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:manage');
    if ('error' in access) return access.error;
    if (access.role !== 'owner') return jsonError(context, 403, 'FORBIDDEN', 'Only the workspace owner can start an SMS delivery.');
    const deviceId = parseDeviceId(context);
    if (deviceId === null) return jsonError(context, 400, 'INVALID_INPUT', 'The device identifier is invalid.');
    const parsed = DemoSmsCreateRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The SMS delivery request is invalid.');
    const device = await getOrganizationDevice(context.env.DB, access.organizationId, deviceId);
    if (device === null) return jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The paired device was not found.');
    if (device.state === 'revoked' || device.revokedAt !== null) {
      return jsonError(context, 409, 'DEVICE_REVOKED', 'The paired device is revoked.');
    }
    try {
      const replay = await getDemoSmsReplay(context.env, access.organizationId, deviceId, parsed.data);
      if (replay !== null) return context.json({ ...replay.status, replay: true }, 200);
    } catch (error) {
      if (error instanceof Error && error.message === 'DEMO_SMS_IDEMPOTENCY_CONFLICT') {
        return jsonError(context, 409, 'IDEMPOTENCY_CONFLICT', 'The request key was already used for a different SMS.');
      }
      if (error instanceof Error && error.message === 'DEMO_SMS_ENCRYPTION_UNAVAILABLE') {
        return jsonError(context, 503, 'SMS_DELIVERY_UNAVAILABLE', 'SMS delivery is temporarily unavailable.');
      }
      throw error;
    }
    if (!context.env.DEVICE_COORDINATOR) {
      return jsonError(context, 503, 'DEVICE_COORDINATOR_UNAVAILABLE', 'The SMS gateway is unavailable.');
    }
    const coordinator = context.env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(access.organizationId, deviceId));
    const presenceResponse = await coordinator.fetch(new Request('https://device-coordinator/sms/availability', {
      headers: { 'x-verified-organization': access.organizationId, 'x-verified-device': deviceId },
    }));
    const presence: unknown = await presenceResponse.json();
    if (!presenceResponse.ok || typeof presence !== 'object' || presence === null || !('available' in presence)
      || presence.available !== true) {
      return jsonError(context, 409, 'DEVICE_OFFLINE', 'The SMS gateway is offline or stale.');
    }
    try {
      const result = await createDemoSmsDelivery(context.env, access.organizationId, deviceId, parsed.data);
      return context.json({ ...result.status, replay: result.isReplay }, result.isReplay ? 200 : 201);
    } catch (error) {
      if (error instanceof Error && error.message === 'DEMO_SMS_BUDGET_EXHAUSTED') {
        return jsonError(context, 409, 'SMS_BUDGET_EXHAUSTED', 'The shared delivery budget is exhausted.');
      }
      if (error instanceof Error && error.message === 'DEMO_SMS_DEVICE_BUSY') {
        return jsonError(context, 409, 'SMS_DEVICE_BUSY', 'The SMS gateway already has an active job.');
      }
      if (error instanceof Error && error.message === 'DEMO_SMS_IDEMPOTENCY_CONFLICT') {
        return jsonError(context, 409, 'IDEMPOTENCY_CONFLICT', 'The request key was already used for a different SMS.');
      }
      if (error instanceof Error && error.message === 'DEMO_SMS_ENCRYPTION_UNAVAILABLE') {
        return jsonError(context, 503, 'SMS_DELIVERY_UNAVAILABLE', 'SMS delivery is temporarily unavailable.');
      }
      if (error instanceof Error && error.message === 'DEMO_SMS_DESTINATION_NOT_ELIGIBLE') {
        return jsonError(context, 403, 'SMS_DESTINATION_NOT_ELIGIBLE', 'The destination is not on the approved staging allowlist.');
      }
      throw error;
    }
  });

  routes.get('/devices/:deviceId/sms-jobs/:jobId', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'devices:read_status');
    if ('error' in access) return access.error;
    const deviceId = parseDeviceId(context);
    const jobId = IdentifierSchema.safeParse(context.req.param('jobId'));
    if (deviceId === null || !jobId.success) {
      return jsonError(context, 400, 'INVALID_INPUT', 'The SMS job identifier is invalid.');
    }
    const device = await getOrganizationDevice(context.env.DB, access.organizationId, deviceId);
    if (device === null) return jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The paired device was not found.');
    const status = await getDemoSmsStatus(context.env, jobId.data, access.organizationId, deviceId);
    return status === null
      ? jsonError(context, 404, 'SMS_JOB_NOT_FOUND', 'The SMS job was not found.')
      : context.json(status);
  });

  routes.post('/devices/:deviceId/sms-jobs/:jobId/reconcile', async (context) => {
    const access = await requirePermission(context, sessionProvider, 'organization:manage');
    if ('error' in access) return access.error;
    if (access.role !== 'owner') return jsonError(context, 403, 'FORBIDDEN', 'Only the workspace owner can reconcile SMS delivery.');
    const deviceId = parseDeviceId(context);
    const jobId = IdentifierSchema.safeParse(context.req.param('jobId'));
    if (deviceId === null || !jobId.success) {
      return jsonError(context, 400, 'INVALID_INPUT', 'The SMS job identifier is invalid.');
    }
    const parsed = DemoSmsReconciliationRequestSchema.safeParse(await readJsonBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The reconciliation outcome is invalid.');
    const device = await getOrganizationDevice(context.env.DB, access.organizationId, deviceId);
    if (device === null) return jsonError(context, 404, 'DEVICE_NOT_FOUND', 'The paired device was not found.');
    const current = await getDemoSmsStatus(context.env, jobId.data, access.organizationId, deviceId);
    if (current === null) return jsonError(context, 404, 'SMS_JOB_NOT_FOUND', 'The SMS job was not found.');
    if (current.status !== 'ambiguous') {
      return jsonError(context, 409, 'SMS_JOB_NOT_AMBIGUOUS', 'Only an ambiguous SMS job can be reconciled.');
    }
    const reconciled = await reconcileDemoSmsDelivery(context.env, {
      organizationId: access.organizationId,
      deviceId,
      jobId: jobId.data,
      actorUserId: access.session.user.id,
      outcome: parsed.data.outcome,
    });
    if (!reconciled) return jsonError(context, 409, 'SMS_JOB_NOT_AMBIGUOUS', 'The SMS job has already been reconciled.');
    return context.json({ id: jobId.data, status: parsed.data.outcome, completedAt: Date.now() });
  });

  return routes;
};
