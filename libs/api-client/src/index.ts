import { z } from 'zod';
import { CreateOrderSchema, OrderSchema, type CreateOrder, type Order } from '@djaveb/domain/orders';
import {
  DeviceCredentialResponseSchema,
  DeviceEnrollmentResponseSchema,
  DeviceListResponseSchema,
  DevicePairingTokenResponseSchema,
  DeviceResponseSchema,
  CreateDevicePairingTokenRequestSchema,
  EnrollDeviceRequestSchema,
  TrialEnrollmentResponseSchema,
  type DeviceSummary,
  type TrialEnrollment,
} from '@djaveb/domain/devices';
import { IdentifierSchema, parseMoneyInput } from '@djaveb/core';
import { DemoCallRequestSchema } from '@djaveb/domain/demo-call';
import { createDemoVerificationApi } from './demo-verification.ts';
import {
  OrderConfirmationInputSchema,
  WorkflowApiRunDetailResponseSchema,
  WorkflowApiRunHistoryResponseSchema,
  WorkflowApiRunResponseSchema,
  WorkflowRunAuthorizationDeniedResponseSchema,
  WorkflowRunCreateRequestSchema,
  CallAttemptListResponseSchema,
  CallAttemptReconciliationRequestSchema,
  CallAttemptReconciliationResponseSchema,
  CallDestinationListResponseSchema,
  CallDestinationRemovalResponseSchema,
  CallDestinationResponseSchema,
  CallQuotaResetRequestSchema,
  CallQuotaResetResponseSchema,
  CallQuotaResponseSchema,
  AddCallDestinationRequestSchema,
  WorkflowTemplateCatalogResponseSchema,
  type WorkflowTemplateCatalogResponse,
} from '@djaveb/domain/workflows';

const sessionSchema = z.object({
  user: z.object({ id: z.string(), name: z.string(), email: z.string().email() }),
  activeOrganizationId: z.string().nullable(),
  organizations: z.array(z.object({ id: z.string(), name: z.string(), slug: z.string(), role: z.string() })),
}).strict();

const orderListSchema = z.discriminatedUnion('view', [
  z.object({ orders: z.array(OrderSchema), view: z.literal('details') }).strict(),
  z.object({
    orders: z.array(z.object({ id: z.string(), reference: z.string(), state: z.string(), createdAt: z.number() }).strict()),
    view: z.literal('masked'),
  }).strict(),
  z.object({ orders: z.array(z.never()), view: z.literal('assigned'), state: z.literal('no_assigned_orders') }).strict(),
]);

const orderResponseSchema = z.object({ order: OrderSchema }).strict();
const turnstileConfigSchema = z.object({ siteKey: z.string().min(1), action: z.literal('email_sign_in') }).strict();
const organizationResponseSchema = z.object({ id: z.string().min(1) }).passthrough();
const emptyResponseSchema = z.union([z.object({}).passthrough(), z.null()]);
const healthResponseSchema = z.object({ status: z.literal('ok') }).strict();

export type DashboardSession = z.infer<typeof sessionSchema>;
export type OrderList = z.infer<typeof orderListSchema>;
export type HealthResponse = z.infer<typeof healthResponseSchema>;
export type { DeviceSummary, TrialEnrollment };
export type { WorkflowTemplateCatalogResponse };
export type WorkflowRunCreateResult =
  | { kind: 'created'; response: z.infer<typeof WorkflowApiRunResponseSchema> }
  | { kind: 'denied'; response: z.infer<typeof WorkflowRunAuthorizationDeniedResponseSchema> };
export { OrderConfirmationInputSchema };
export { DemoCallRequestSchema };
export * from '@djaveb/domain/demo-verification';
export { parseMoneyInput };
export type OrderConfirmationInput = z.infer<typeof OrderConfirmationInputSchema>;
export type DemoCallRequest = z.infer<typeof DemoCallRequestSchema>;
export type { CreateOrder, Order };

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly payload: unknown;

  constructor(message: string, status: number, code: string, payload: unknown = null) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.payload = payload;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  credentials?: RequestCredentials;
  fetcher?: typeof fetch;
  requestTimeoutMs?: number;
}

export const createApiClient = (options: ApiClientOptions = {}) => {
  const baseUrl = options.baseUrl ?? '';
  const credentials = options.credentials ?? 'same-origin';
  const fetcher = options.fetcher ?? fetch;
  const requestTimeoutMs = options.requestTimeoutMs;

  if (requestTimeoutMs !== undefined && (!Number.isSafeInteger(requestTimeoutMs) || requestTimeoutMs <= 0)) {
    throw new RangeError('Request timeout must be a positive safe integer in milliseconds.');
  }

  const request = async <T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
  ): Promise<T> => {
    const controller = requestTimeoutMs === undefined ? undefined : new AbortController();
    const timeout = controller && requestTimeoutMs !== undefined
      ? setTimeout(() => controller.abort(), requestTimeoutMs)
      : undefined;
    const abortFromCaller = () => controller?.abort(init.signal?.reason);
    if (init.signal?.aborted) abortFromCaller();
    else init.signal?.addEventListener('abort', abortFromCaller, { once: true });

    try {
      const response = await fetcher(new URL(path, baseUrl || globalThis.location?.origin || 'http://localhost'), {
        credentials,
        ...init,
        ...(controller ? { signal: controller.signal } : {}),
        headers: {
          ...(init.body ? { 'content-type': 'application/json' } : {}),
          ...init.headers,
        },
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const errorPayload = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
        const details = errorPayload.error && typeof errorPayload.error === 'object'
          ? errorPayload.error as Record<string, unknown>
          : {};
        throw new ApiClientError(
          typeof details.message === 'string' ? details.message : 'The request could not be completed.',
          response.status,
          typeof details.code === 'string' ? details.code : 'REQUEST_FAILED',
          payload,
        );
      }
      return schema.parse(payload);
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      init.signal?.removeEventListener('abort', abortFromCaller);
    }
  };

  return {
    checkHealth: (): Promise<HealthResponse> => request('/api/health', healthResponseSchema),
    getSession: () => request('/api/v1/session', sessionSchema),
    listOrders: () => request('/api/v1/orders', orderListSchema),
    getWorkflowTemplateCatalog: (signal?: AbortSignal) => request('/api/v1/workflow-templates', WorkflowTemplateCatalogResponseSchema, { signal }),
    createWorkflowRun: async (input: z.input<typeof OrderConfirmationInputSchema>): Promise<WorkflowRunCreateResult> => {
      const body = WorkflowRunCreateRequestSchema.parse({ workflowId: 'order-confirmation', workflowVersion: 1, input });
      try {
        return {
          kind: 'created',
          response: await request('/api/v1/workflow-runs', WorkflowApiRunResponseSchema, {
            method: 'POST', body: JSON.stringify(body),
          }),
        };
      } catch (error) {
        if (error instanceof ApiClientError && error.status === 409 && error.code === 'CALL_AUTHORIZATION_DENIED') {
          return { kind: 'denied', response: WorkflowRunAuthorizationDeniedResponseSchema.parse(error.payload) };
        }
        throw error;
      }
    },
    listWorkflowRuns: (limit = 50, offset = 0) => request(
      `/api/v1/workflow-runs?limit=${encodeURIComponent(String(limit))}&offset=${encodeURIComponent(String(offset))}`,
      WorkflowApiRunHistoryResponseSchema,
    ),
    getWorkflowRun: (runId: string) => {
      const parsedRunId = IdentifierSchema.parse(runId);
      return request(`/api/v1/workflow-runs/${encodeURIComponent(parsedRunId)}`, WorkflowApiRunDetailResponseSchema);
    },
    cancelWorkflowRun: (runId: string, expectedVersion: number, idempotencyKey: string) => {
      const parsedRunId = IdentifierSchema.parse(runId);
      const parsedIdempotencyKey = IdentifierSchema.parse(idempotencyKey);
      const version = z.number().int().positive().safe().parse(expectedVersion);
      return request(`/api/v1/workflow-runs/${encodeURIComponent(parsedRunId)}/cancel`, WorkflowApiRunResponseSchema, {
        method: 'POST',
        headers: { 'idempotency-key': parsedIdempotencyKey, 'if-match': String(version) },
        body: JSON.stringify({}),
      });
    },
    createOrder: (input: CreateOrder) => request('/api/v1/orders', orderResponseSchema, {
      method: 'POST',
      body: JSON.stringify(CreateOrderSchema.parse(input)),
    }),
    listDevices: () => request('/api/v1/devices', DeviceListResponseSchema),
    getDevice: (deviceId: string) => request(`/api/v1/devices/${encodeURIComponent(deviceId)}`, DeviceResponseSchema),
    getTrialEnrollment: () => request('/api/v1/trial', TrialEnrollmentResponseSchema),
    getCallQuota: () => request('/api/v1/call-quota', CallQuotaResponseSchema),
    listCallDestinations: () => request('/api/v1/call-quota/destinations', CallDestinationListResponseSchema),
    addCallDestination: (input: z.input<typeof AddCallDestinationRequestSchema>) => request(
      '/api/v1/call-quota/destinations',
      CallDestinationResponseSchema,
      { method: 'POST', body: JSON.stringify(AddCallDestinationRequestSchema.parse(input)) },
    ),
    removeCallDestination: (destinationId: string) => {
      const parsedDestinationId = IdentifierSchema.parse(destinationId);
      return request(`/api/v1/call-quota/destinations/${encodeURIComponent(parsedDestinationId)}`,
        CallDestinationRemovalResponseSchema, { method: 'DELETE' });
    },
    listCallAttempts: () => request('/api/v1/call-quota/attempts', CallAttemptListResponseSchema),
    reconcileCallAttempt: (input: z.input<typeof CallAttemptReconciliationRequestSchema>) => request(
      '/api/v1/call-quota/attempts/reconcile',
      CallAttemptReconciliationResponseSchema,
      { method: 'POST', body: JSON.stringify(CallAttemptReconciliationRequestSchema.parse(input)) },
    ),
    resetCallQuota: () => request('/api/v1/call-quota/reset', CallQuotaResetResponseSchema, {
      method: 'POST', body: JSON.stringify(CallQuotaResetRequestSchema.parse({})),
    }),
    ...createDemoVerificationApi(request),
    enrollTrial: () => request('/api/v1/trial/enroll', TrialEnrollmentResponseSchema, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
    createDevicePairingToken: (input: z.input<typeof CreateDevicePairingTokenRequestSchema> = {}) => request(
      '/api/v1/devices/pairing-tokens',
      DevicePairingTokenResponseSchema,
      {
        method: 'POST',
        body: JSON.stringify(CreateDevicePairingTokenRequestSchema.parse(input)),
      },
    ),
    enrollDevice: (input: z.input<typeof EnrollDeviceRequestSchema>) => request(
      '/api/v1/devices/enroll',
      DeviceEnrollmentResponseSchema,
      { method: 'POST', body: JSON.stringify(EnrollDeviceRequestSchema.parse(input)) },
    ),
    rotateDeviceCredential: (deviceId: string) => request(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/rotate-credential`,
      DeviceCredentialResponseSchema,
      { method: 'POST', body: JSON.stringify({}) },
    ),
    revokeDevice: (deviceId: string) => request(
      `/api/v1/devices/${encodeURIComponent(deviceId)}/revoke`,
      DeviceResponseSchema,
      { method: 'POST', body: JSON.stringify({}) },
    ),
    listOutcomes: () => request('/api/v1/outcomes', z.object({ outcomes: z.array(z.never()), state: z.literal('no_calls_yet') }).strict()),
    listReviews: () => request('/api/v1/reviews', z.object({ reviews: z.array(z.never()), state: z.literal('no_calls_yet') }).strict()),
    getTurnstileConfig: () => request('/api/v1/turnstile-config', turnstileConfigSchema),
    sendSignInCode: (email: string, token: string) => request('/api/auth/email-otp/send-verification-otp', emptyResponseSchema, {
      method: 'POST',
      headers: { 'cf-turnstile-response': token },
      body: JSON.stringify({ email, type: 'sign-in' }),
    }),
    verifySignInCode: (email: string, code: string) => request('/api/auth/sign-in/email-otp', emptyResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ email, otp: code }),
    }),
    createWorkspace: (name: string, slug: string) => request('/api/auth/organization/create', organizationResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ name, slug }),
    }),
    setActiveWorkspace: (organizationId: string) => request('/api/auth/organization/set-active', emptyResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ organizationId }),
    }),
    signOut: () => request('/api/auth/sign-out', emptyResponseSchema, {
      method: 'POST',
      body: JSON.stringify({}),
    }),
  };
};
