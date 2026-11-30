import { Hono } from 'hono';
import { listUserWorkspaces, resolveSession } from '../services/tenant-access.ts';
import type { ApiBindings, ApiVariables, SessionProvider } from '../api-types.ts';
import { jsonError } from '../api-types.ts';

export const createSessionRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.get('/session', async (context) => {
    const result = await resolveSession(context.env, context.req.raw.headers, sessionProvider);
    if (!result.configured) {
      return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
    }
    if (!result.session?.user) return jsonError(context, 401, 'UNAUTHENTICATED', 'Sign in to continue.');

    return context.json({
      user: {
        id: result.session.user.id,
        name: result.session.user.name,
        email: result.session.user.email,
      },
      activeOrganizationId: result.session.session.activeOrganizationId ?? null,
      organizations: await listUserWorkspaces(context.env, result.session.user.id),
    });
  });

  return routes;
};
