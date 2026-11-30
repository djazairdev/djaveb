import { createApiClient } from '@djaveb/api-client';

export const mobileApiClient = createApiClient({
  baseUrl: process.env.EXPO_PUBLIC_API_BASE_URL ?? 'https://staging.ksarjs.com',
  credentials: 'omit',
  requestTimeoutMs: 5000,
});
