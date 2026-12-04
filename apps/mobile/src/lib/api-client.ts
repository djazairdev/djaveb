import { createApiClient } from '@djaveb/api-client';
import { DjavebBridge } from '../../modules/djaveb-bridge';
import {
  isManagedGatewayEnrollmentRequest,
  logManagedGatewayApiResponseFailure,
  logManagedGatewayApiTransportFailure,
} from './managed-gateway-diagnostics';

const mobileFetch: typeof fetch = async (input, init) => {
  const isEnrollmentRequest = isManagedGatewayEnrollmentRequest(input);
  if (!isEnrollmentRequest) return fetch(input, init);
  try {
    const request = new Request(input, init);
    const serializedRequest = JSON.stringify({
      url: request.url,
      method: request.method,
      headers: Object.fromEntries(request.headers.entries()),
      body: await request.text(),
    });
    const transportResponse: unknown = JSON.parse(
      await DjavebBridge.postManagedGatewayEnrollment(serializedRequest),
    );
    if (!isEnrollmentTransportResponse(transportResponse)) {
      throw new Error('The enrollment transport returned an invalid response.');
    }
    const response = new Response(
      [204, 205, 304].includes(transportResponse.status) ? null : transportResponse.body,
      {
        status: transportResponse.status,
        headers: transportResponse.contentType ? { 'content-type': transportResponse.contentType } : undefined,
      },
    );
    logManagedGatewayApiResponseFailure(response);
    return response;
  } catch (error: unknown) {
    logManagedGatewayApiTransportFailure(error);
    throw error;
  }
};

const isEnrollmentTransportResponse = (
  value: unknown,
): value is Readonly<{ status: number; contentType: string; body: string }> =>
  typeof value === 'object' && value !== null &&
  'status' in value && typeof value.status === 'number' && Number.isInteger(value.status) &&
  value.status >= 200 && value.status <= 599 &&
  'contentType' in value && typeof value.contentType === 'string' &&
  'body' in value && typeof value.body === 'string';

export const mobileApiClient = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://staging.ksarjs.com',
  credentials: 'omit',
  fetcher: mobileFetch,
  requestTimeoutMs: 5000,
});
