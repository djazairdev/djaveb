import { ApiClientError } from '@djaveb/api-client';
import { createLogger } from '@djaveb/observability';

const logger = createLogger();
const knownErrorNames = new Set(['AbortError', 'ApiClientError', 'Error', 'TypeError', 'ZodError']);

const getErrorName = (error: unknown): string => {
  if (!(error instanceof Error)) return 'UnknownError';
  return knownErrorNames.has(error.name) ? error.name : 'UnknownError';
};

export const isManagedGatewayEnrollmentRequest = (input: RequestInfo | URL): boolean => {
  try {
    const requestUrl = typeof input === 'string'
      ? input
      : input instanceof URL ? input.href : input.url;
    return new URL(requestUrl).pathname === '/api/v1/devices/enroll';
  } catch {
    return false;
  }
};

export const logManagedGatewayApiResponseFailure = (response: Response): void => {
  if (!__DEV__) return;
  const contentType = response.headers.get('content-type')?.toLowerCase() ?? '';
  const mimeKind = contentType.includes('json') ? 'json'
    : contentType.includes('html') ? 'html'
      : contentType.length === 0 ? 'missing' : 'other';
  if (response.ok && !response.redirected && mimeKind === 'json') return;
  logger.error('mobile.gateway_api_rejected', {
    apiStatus: response.status,
    mimeKind,
    redirect: response.redirected ? 'yes' : 'no',
  });
};

export const logManagedGatewayApiTransportFailure = (error: unknown): void => {
  if (!__DEV__) return;
  logger.error('mobile.gateway_api_transport_failed', { errorName: getErrorName(error) });
};

export const logManagedGatewayOperationFailure = (operation: string, error: unknown): void => {
  if (!__DEV__) return;
  logger.error('mobile.gateway_operation_failed', {
    ...(error instanceof ApiClientError ? { apiStatus: error.status } : {}),
    errorName: getErrorName(error),
    operation,
  });
};

export const logManagedGatewayOperationBlocked = (operation: string, reason: string): void => {
  if (!__DEV__) return;
  logger.error('mobile.gateway_operation_blocked', { operation, reason });
};
