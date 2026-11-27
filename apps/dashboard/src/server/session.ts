import { env } from 'cloudflare:workers';
import { createServerFn } from '@tanstack/react-start';
import { getRequest } from '@tanstack/react-start/server';
import { redirect } from '@tanstack/react-router';

export interface DashboardSession {
  user: { id: string; name: string; email: string };
  activeOrganizationId: string | null;
  organizations: Array<{ id: string; name: string; slug: string; role: string }>;
}

function isDashboardSession(value: unknown): value is DashboardSession {
  if (!value || typeof value !== 'object') return false;
  const session = value as Record<string, unknown>;
  const user = session.user as Record<string, unknown> | null;
  return Boolean(user && typeof user.id === 'string' && typeof user.name === 'string' &&
    typeof user.email === 'string' &&
    (session.activeOrganizationId === null || typeof session.activeOrganizationId === 'string') &&
    Array.isArray(session.organizations) && session.organizations.every((organization) => {
      if (!organization || typeof organization !== 'object') return false;
      const value = organization as Record<string, unknown>;
      return typeof value.id === 'string' && typeof value.name === 'string' &&
        typeof value.slug === 'string' && typeof value.role === 'string';
    }));
}

export const readDashboardSession = createServerFn({ method: 'GET' }).handler(async () => {
  const incomingRequest = getRequest();
  const cookie = incomingRequest.headers.get('cookie');
  const response = await env.API.fetch(new Request('https://api.internal/api/v1/session', {
    headers: cookie ? { cookie } : {},
  }));
  if (response.status === 401) return null;
  if (!response.ok) throw new Error('Dashboard session service is unavailable.');
  const result: unknown = await response.json();
  if (!isDashboardSession(result)) throw new Error('Dashboard session response is invalid.');
  return result;
});

export async function requireDashboardSession() {
  const session = await readDashboardSession();
  if (!session) throw redirect({ to: '/login' });
  return session;
}
