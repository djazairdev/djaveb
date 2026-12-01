import { createAuth, type Auth, type AuthEnvironment } from '@djaveb/auth';
import type { Context } from 'hono';
import type { WorkflowQueueMessage } from '@djaveb/domain/workflows';
import type { DeviceCoordinator } from './durable-objects/device-coordinator.ts';

export interface ApiBindings extends AuthEnvironment {
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
  DEVICE_COORDINATOR?: DurableObjectNamespace<DeviceCoordinator>;
  CALL_JOBS?: Queue<WorkflowQueueMessage>;
  CALL_JOBS_QUEUE_NAME?: string;
  CALL_JOBS_DLQ_NAME?: string;
}

export type ApiVariables = { auth: ReturnType<typeof createAuth> };
export type ApiContext = Context<{ Bindings: ApiBindings; Variables: ApiVariables }>;
export type ApiSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;
export type SessionProvider = (environment: ApiBindings, headers: Headers) => Promise<ApiSession | null>;

export const jsonError = (
  context: ApiContext,
  status: 400 | 401 | 403 | 404 | 409 | 413 | 429 | 503,
  code: string,
  message: string,
) => context.json({ error: { code, message } }, status);
