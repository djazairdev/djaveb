import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { Hono } from 'hono';
import { requireTenantAccess } from '../services/tenant-access.ts';
import type { ApiBindings, ApiVariables, SessionProvider } from '../api-types.ts';
import { jsonError } from '../api-types.ts';

export const createMerchantStatusRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.get('/devices', async (context) => {
    const access = await requireTenantAccess(context, sessionProvider);
    if ('error' in access) return access.error;
    if (!hasMerchantPermission(access.role, 'devices:read_status')) {
      return jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot read device status.');
    }
    return context.json({ devices: [], state: 'not_enrolled' });
  });

  routes.get('/outcomes', async (context) => {
    const access = await requireTenantAccess(context, sessionProvider);
    if ('error' in access) return access.error;
    if (!hasMerchantPermission(access.role, 'outcomes:read')) {
      return jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot read outcomes.');
    }
    return context.json({ outcomes: [], state: 'no_calls_yet' });
  });

  routes.get('/reviews', async (context) => {
    const access = await requireTenantAccess(context, sessionProvider);
    if ('error' in access) return access.error;
    if (!hasMerchantPermission(access.role, 'reviews:read')) {
      return jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot read reviews.');
    }
    return context.json({ reviews: [], state: 'no_calls_yet' });
  });

  return routes;
};
