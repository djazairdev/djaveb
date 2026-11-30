import { AuthConfigurationError, createAuth } from '@djaveb/auth';
import { findOrganizationMembership, listOrganizationMemberships } from '@djaveb/db/repositories';
import type { ApiBindings, ApiContext, ApiSession, SessionProvider } from '../api-types.ts';
import { jsonError } from '../api-types.ts';

export type SessionResult =
  | { configured: false; session: null }
  | { configured: true; session: ApiSession | null };

export type TenantAccess =
  | { error: Response }
  | { session: ApiSession; organizationId: string; role: string };

export const resolveSession = async (
  environment: ApiBindings,
  headers: Headers,
  sessionProvider?: SessionProvider,
): Promise<SessionResult> => {
  try {
    const session = sessionProvider
      ? await sessionProvider(environment, headers)
      : await createAuth(environment).api.getSession({ headers });
    return { configured: true, session };
  } catch (error) {
    if (error instanceof AuthConfigurationError) return { configured: false, session: null };
    throw error;
  }
};

export const requireTenantAccess = async (
  context: ApiContext,
  sessionProvider?: SessionProvider,
): Promise<TenantAccess> => {
  const sessionResult = await resolveSession(context.env, context.req.raw.headers, sessionProvider);
  if (!sessionResult.configured) {
    return { error: jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.') };
  }
  const session = sessionResult.session;
  if (!session?.user) return { error: jsonError(context, 401, 'UNAUTHENTICATED', 'Sign in to continue.') };
  const organizationId = session.session.activeOrganizationId;
  if (!organizationId) {
    return { error: jsonError(context, 403, 'ORGANIZATION_REQUIRED', 'Choose or create a workspace first.') };
  }
  const membership = await findOrganizationMembership(context.env.DB, organizationId, session.user.id);
  if (!membership) return { error: jsonError(context, 403, 'FORBIDDEN', 'You do not have access to this workspace.') };
  return { session, organizationId: membership.organizationId, role: membership.role };
};

export const listUserWorkspaces = async (environment: ApiBindings, userId: string) => {
  const memberships = await listOrganizationMemberships(environment.DB, userId);
  return memberships.map((membership) => ({
    ...membership,
    role: membership.role === 'member' ? 'viewer' : membership.role,
  }));
};
