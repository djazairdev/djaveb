import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { IdentifierSchema } from '@djaveb/core';
import {
  AddCallDestinationRequestSchema,
  CallAttemptListResponseSchema,
  CallAttemptReconciliationRequestSchema,
  CallAttemptReconciliationResponseSchema,
  CallDestinationListResponseSchema,
  CallDestinationRemovalResponseSchema,
  CallDestinationResponseSchema,
  CallQuotaResetRequestSchema,
  CallQuotaResetResponseSchema,
} from '@djaveb/domain/workflows';
import { Hono } from 'hono';
import { type ApiBindings, type ApiContext, type ApiVariables, jsonError, type SessionProvider } from '../api-types.ts';
import {
  addCallDestination,
  getCallQuota,
  getCallQuotaPolicy,
  listCallAttempts,
  listCallDestinations,
  reconcileCallAttempt,
  removeCallDestination,
  resetCallQuota,
} from '../services/call-quota-service.ts';
import { requireTenantAccess } from '../services/tenant-access.ts';

const readBody = async (context: ApiContext): Promise<unknown | null> => {
  try {
    return await context.req.json();
  } catch {
    return null;
  }
};

const requireOwner = async (context: ApiContext, sessionProvider?: SessionProvider) => {
  const access = await requireTenantAccess(context, sessionProvider);
  if ('error' in access) return access;
  return hasMerchantPermission(access.role, 'organization:manage')
    ? access
    : { error: jsonError(context, 403, 'FORBIDDEN', 'Only a workspace owner can manage call authorization.') };
};

export const createCallQuotaRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.get('/call-quota', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const quota = await getCallQuota(context.env.DB, access.organizationId);
    return quota === null
      ? jsonError(context, 409, 'TRIAL_NOT_ENROLLED', 'Enroll this workspace before reading its call allowance.')
      : context.json({ policy: getCallQuotaPolicy(), quota });
  });

  routes.get('/call-quota/destinations', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const destinations = await listCallDestinations(context.env.DB, access.organizationId);
    return context.json(CallDestinationListResponseSchema.parse({ destinations }));
  });

  routes.post('/call-quota/destinations', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    if (!context.env.BETTER_AUTH_SECRET) return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
    const parsed = AddCallDestinationRequestSchema.safeParse(await readBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The destination request is invalid.');
    const created = await addCallDestination(context.env.DB, context.env.BETTER_AUTH_SECRET, {
      organizationId: access.organizationId,
      actorUserId: access.session.user.id,
      destination: parsed.data.destination,
    });
    if (created.kind === 'duplicate') return jsonError(context, 409, 'DESTINATION_ALREADY_EXISTS', 'This destination is already on the allowlist.');
    return context.json(CallDestinationResponseSchema.parse({ destination: created.destination }), 201);
  });

  routes.delete('/call-quota/destinations/:destinationId', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const destinationId = IdentifierSchema.safeParse(context.req.param('destinationId'));
    if (!destinationId.success) return jsonError(context, 400, 'INVALID_INPUT', 'The destination identifier is invalid.');
    const removed = await removeCallDestination(context.env.DB, {
      organizationId: access.organizationId,
      actorUserId: access.session.user.id,
      destinationId: destinationId.data,
    });
    return removed ? context.json(CallDestinationRemovalResponseSchema.parse({ removed: true }))
      : jsonError(context, 404, 'DESTINATION_NOT_FOUND', 'The destination was not found.');
  });

  routes.get('/call-quota/attempts', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const attempts = await listCallAttempts(context.env.DB, access.organizationId);
    return context.json(CallAttemptListResponseSchema.parse({ attempts: attempts.map((attempt) => ({
      ...attempt,
      reservedCost: { amount_minor: attempt.reservedMinor, currency: 'DZD' },
      actualCost: attempt.actualMinor === null ? null : { amount_minor: attempt.actualMinor, currency: 'DZD' },
    })) }));
  });

  routes.post('/call-quota/attempts/reconcile', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const parsed = CallAttemptReconciliationRequestSchema.safeParse(await readBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The reconciliation request is invalid.');
    const result = await reconcileCallAttempt(context.env.DB, {
      organizationId: access.organizationId,
      actorUserId: access.session.user.id,
      attemptId: parsed.data.attemptId,
      disposition: parsed.data.disposition,
      actualMinor: parsed.data.actualCost.amount_minor,
      source: parsed.data.source,
    });
    if (result === 'not_found') return jsonError(context, 404, 'CALL_ATTEMPT_NOT_FOUND', 'The call attempt was not found.');
    if (result === 'invalid_state') return jsonError(context, 409, 'CALL_ATTEMPT_NOT_RECONCILABLE', 'The call attempt cannot be reconciled from its current state.');
    return context.json(CallAttemptReconciliationResponseSchema.parse({ result, attemptId: parsed.data.attemptId }));
  });

  routes.post('/call-quota/reset', async (context) => {
    const access = await requireOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const parsed = CallQuotaResetRequestSchema.safeParse(await readBody(context));
    if (!parsed.success) return jsonError(context, 400, 'INVALID_INPUT', 'The reset request is invalid.');
    const result = await resetCallQuota(context.env.DB, {
      organizationId: access.organizationId,
      actorUserId: access.session.user.id,
    });
    if (result === 'not_found') return jsonError(context, 404, 'CALL_QUOTA_NOT_FOUND', 'The workspace call allowance was not found.');
    if (result === 'unreconciled') return jsonError(context, 409, 'CALL_ATTEMPT_UNRECONCILED', 'Reconcile every attempt before resetting the allowance.');
    const quota = await getCallQuota(context.env.DB, access.organizationId);
    if (quota === null) return jsonError(context, 503, 'CALL_QUOTA_UNAVAILABLE', 'The workspace call allowance is unavailable.');
    return context.json(CallQuotaResetResponseSchema.parse({
      organizationId: access.organizationId,
      resetCount: quota.resetCount,
      attemptsRemaining: 1,
    }));
  });

  return routes;
};
