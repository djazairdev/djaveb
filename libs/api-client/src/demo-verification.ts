import {
  DemoVerificationCreateRequestSchema,
  DemoVerificationCreateResponseSchema,
  DemoVerificationConfirmRequestSchema,
  DemoVerificationPathParamsSchema,
  DemoVerificationResendRequestSchema,
  DemoVerificationStatusResponseSchema,
  DemoVerificationTurnstileConfigSchema,
} from '@djaveb/domain/demo-verification';
import { z } from 'zod';

type ApiRequest = <T>(path: string, schema: z.ZodType<T>, init?: RequestInit) => Promise<T>;

export const createDemoVerificationApi = (request: ApiRequest) => ({
  getDemoVerificationTurnstileConfig: () => request(
    '/api/v1/demo-verification-config', DemoVerificationTurnstileConfigSchema,
  ),
  createDemoVerification: (
    input: z.input<typeof DemoVerificationCreateRequestSchema>,
    turnstileResponse: string,
    idempotencyKey: string,
  ) => request('/api/v1/demo-verifications', DemoVerificationCreateResponseSchema, {
    method: 'POST',
    headers: { 'cf-turnstile-response': turnstileResponse, 'idempotency-key': idempotencyKey },
    body: JSON.stringify(DemoVerificationCreateRequestSchema.parse(input)),
  }),
  getDemoVerification: (verificationId: string, grant: string) => {
    const parsedId = DemoVerificationPathParamsSchema.shape.verificationId.parse(verificationId);
    return request(`/api/v1/demo-verifications/${encodeURIComponent(parsedId)}`, DemoVerificationStatusResponseSchema, {
      headers: { authorization: `Bearer ${grant}` },
    });
  },
  resendDemoVerification: (
    verificationId: string,
    grant: string,
    expectedChallengeVersion: number,
    turnstileResponse: string,
    idempotencyKey: string,
  ) => {
    const parsedId = DemoVerificationPathParamsSchema.shape.verificationId.parse(verificationId);
    const body = DemoVerificationResendRequestSchema.parse({ expectedChallengeVersion });
    return request(`/api/v1/demo-verifications/${encodeURIComponent(parsedId)}/resend`, DemoVerificationStatusResponseSchema, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${grant}`,
        'cf-turnstile-response': turnstileResponse,
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
  },
  confirmDemoVerification: (
    verificationId: string,
    grant: string,
    input: z.input<typeof DemoVerificationConfirmRequestSchema>,
    turnstileResponse: string,
    idempotencyKey: string,
  ) => {
    const parsedId = DemoVerificationPathParamsSchema.shape.verificationId.parse(verificationId);
    const body = DemoVerificationConfirmRequestSchema.parse(input);
    return request(`/api/v1/demo-verifications/${encodeURIComponent(parsedId)}/confirm`, DemoVerificationStatusResponseSchema, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${grant}`,
        'cf-turnstile-response': turnstileResponse,
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify(body),
    });
  },
  invalidateDemoVerification: (
    verificationId: string,
    grant: string,
    turnstileResponse: string,
    idempotencyKey: string,
  ) => {
    const parsedId = DemoVerificationPathParamsSchema.shape.verificationId.parse(verificationId);
    return request(`/api/v1/demo-verifications/${encodeURIComponent(parsedId)}/invalidate`, DemoVerificationStatusResponseSchema, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${grant}`,
        'cf-turnstile-response': turnstileResponse,
        'idempotency-key': idempotencyKey,
      },
      body: JSON.stringify({}),
    });
  },
});
