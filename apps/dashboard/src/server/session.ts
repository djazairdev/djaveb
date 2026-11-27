import { ApiClientError, createApiClient, type DashboardSession } from '@djaveb/api-client';
import { env } from 'cloudflare:workers';
import { createServerFn } from '@tanstack/react-start';
import { redirect } from '@tanstack/react-router';
import { getRequest } from '@tanstack/react-start/server';
import { createLogger } from '@djaveb/observability';

const logger = createLogger();

export type { DashboardSession };

export const readDashboardSession = createServerFn({ method: 'GET' }).handler(async () => {
  const incomingRequest = getRequest();
  const cookie = incomingRequest.headers.get('cookie');
  const apiClient = createApiClient({
    baseUrl: 'https://api.internal',
    fetcher: async (input, init) => {
      const request = new Request(input, init);
      const headers = new Headers(request.headers);
      if (cookie) headers.set('cookie', cookie);
      const serviceRequest = new Request(request, { headers });
      if (env.API_ORIGIN) {
        const incomingUrl = new URL(serviceRequest.url);
        const apiUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, env.API_ORIGIN);
        return fetch(new Request(apiUrl, serviceRequest));
      }
      return env.API.fetch(serviceRequest);
    },
  });

  try {
    return await apiClient.getSession();
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 401) return null;
    logger.error('dashboard_session_read_failed', {
      errorName: error instanceof Error ? error.name : 'unknown',
      ...(error instanceof ApiClientError ? { apiStatus: error.status, apiCode: error.code } : {}),
    });
    throw new Error('Dashboard session service is unavailable.', { cause: error });
  }
});

export const requireDashboardSession = async () => {
  const session = await readDashboardSession();
  if (!session) throw redirect({ to: '/login' });
  return session;
};
