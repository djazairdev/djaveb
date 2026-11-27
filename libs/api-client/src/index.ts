import { z } from 'zod';
import { CreateOrderSchema, OrderSchema, type CreateOrder, type Order } from '@djaveb/domain/orders';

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

export type DashboardSession = z.infer<typeof sessionSchema>;
export type OrderList = z.infer<typeof orderListSchema>;
export type { CreateOrder, Order };

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export interface ApiClientOptions {
  baseUrl?: string;
  credentials?: RequestCredentials;
  fetcher?: typeof fetch;
}

export const createApiClient = (options: ApiClientOptions = {}) => {
  const baseUrl = options.baseUrl ?? '';
  const credentials = options.credentials ?? 'same-origin';
  const fetcher = options.fetcher ?? fetch;

  const request = async <T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
  ): Promise<T> => {
    const response = await fetcher(new URL(path, baseUrl || globalThis.location?.origin || 'http://localhost'), {
      credentials,
      ...init,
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
      );
    }
    return schema.parse(payload);
  };

  return {
    getSession: () => request('/api/v1/session', sessionSchema),
    listOrders: () => request('/api/v1/orders', orderListSchema),
    createOrder: (input: CreateOrder) => request('/api/v1/orders', orderResponseSchema, {
      method: 'POST',
      body: JSON.stringify(CreateOrderSchema.parse(input)),
    }),
    listDevices: () => request('/api/v1/devices', z.object({ devices: z.array(z.never()), state: z.literal('not_enrolled') }).strict()),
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
