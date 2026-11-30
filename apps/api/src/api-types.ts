import { createAuth, type Auth, type AuthEnvironment } from '@djaveb/auth';
import type { Context } from 'hono';

export interface ApiBindings extends AuthEnvironment {
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}

export type ApiVariables = { auth: ReturnType<typeof createAuth> };
export type ApiContext = Context<{ Bindings: ApiBindings; Variables: ApiVariables }>;
export type ApiSession = NonNullable<Awaited<ReturnType<Auth['api']['getSession']>>>;
export type SessionProvider = (environment: ApiBindings, headers: Headers) => Promise<ApiSession | null>;

export const jsonError = (
  context: ApiContext,
  status: 400 | 401 | 403 | 409 | 429 | 503,
  code: string,
  message: string,
) => context.json({ error: { code, message } }, status);
