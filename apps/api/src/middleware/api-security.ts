import { AuthConfigurationError, createAuth, isEmailRecipientAllowed, validatedAppOrigin } from '@djaveb/auth';
import {
  consumeAnonymousMutationIpLimit,
  consumeAuthenticatedMutationLimit,
  consumeEmailOtpLimits,
} from '@djaveb/auth/otp-rate-limit';
import { Hono } from 'hono';
import { type ApiBindings, type ApiContext, type ApiVariables, jsonError, type SessionProvider } from '../api-types.ts';
import { isApiRuntimeEnvironmentReady } from '../services/api-readiness.ts';
import { resolveSession } from '../services/tenant-access.ts';
import { validateOtpTurnstile } from '../services/turnstile.ts';

const requestOriginAllowed = (context: ApiContext): boolean => {
  const origin = context.req.header('origin');
  const isDemoVerificationMutation = context.req.method === 'POST'
    && (context.req.path === '/api/v1/demo-verifications'
      || context.req.path.startsWith('/api/v1/demo-verifications/'));
  if (isDemoVerificationMutation) {
    return origin !== undefined && context.env.DEMO_VERIFICATION_ORIGIN !== undefined
      && origin === context.env.DEMO_VERIFICATION_ORIGIN;
  }
  if (origin === undefined) return true;
  const isDemoVerification = context.req.path.startsWith('/api/v1/demo-verifications');
  const demoOrigin = isDemoVerification ? context.env.DEMO_VERIFICATION_ORIGIN : undefined;
  if (demoOrigin && origin === demoOrigin) return true;
  try {
    return origin === validatedAppOrigin(context.env.APP_ORIGIN);
  } catch {
    return false;
  }
};

const parseOtpEmail = (body: unknown): string | null => {
  if (typeof body !== 'object' || body === null || !('type' in body) || body.type !== 'sign-in' ||
      !('email' in body) || typeof body.email !== 'string') return null;
  const email = body.email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};

const rateLimitMutation = async (context: ApiContext, sessionProvider?: SessionProvider): Promise<Response | null> => {
  const sessionResult = await resolveSession(context.env, context.req.raw.headers, sessionProvider);
  if (!sessionResult.configured) {
    return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
  }

  const secret = context.env.BETTER_AUTH_SECRET;
  if (!secret) return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');

  const userId = sessionResult.session?.user?.id;
  const clientIp = context.req.header('cf-connecting-ip');
  if (!userId && !clientIp) return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
  const allowed = userId
    ? await consumeAuthenticatedMutationLimit(context.env.DB, secret, userId)
    : clientIp ? await consumeAnonymousMutationIpLimit(context.env.DB, secret, clientIp) : false;
  return allowed ? null : jsonError(context, 429, 'RATE_LIMITED', 'Too many changes. Try again later.');
};

const validateOtpSend = async (context: ApiContext, siteverifyFetch: typeof fetch): Promise<Response | null> => {
  const environment = context.env;
  const recipients = (environment.AUTH_EMAIL_ALLOWED_RECIPIENTS ?? '')
    .split(',').map((address) => address.trim().toLowerCase()).filter(Boolean);
  const recipientPolicyReady = (recipients.length === 1 && recipients[0] === '*') ||
    (recipients.length > 0 && !recipients.includes('*'));
  const dailyLimit = Number(environment.AUTH_EMAIL_DAILY_LIMIT);
  if (!environment.EMAIL || !environment.AUTH_EMAIL_FROM || !recipientPolicyReady ||
      !Number.isSafeInteger(dailyLimit) || dailyLimit < 1 ||
      !environment.TURNSTILE_SECRET_KEY || !environment.TURNSTILE_SITE_KEY) {
    return jsonError(context, 503, 'EMAIL_DELIVERY_UNAVAILABLE', 'Email sign-in is temporarily unavailable.');
  }

  let body: unknown;
  try {
    body = await context.req.raw.clone().json();
  } catch {
    return jsonError(context, 400, 'INVALID_INPUT', 'Enter a valid email address.');
  }
  if (typeof body === 'object' && body !== null && 'type' in body && body.type !== 'sign-in') {
    return jsonError(context, 400, 'OTP_TYPE_NOT_OFFERED', 'Only sign-in codes are available.');
  }
  const email = parseOtpEmail(body);
  if (!email) return jsonError(context, 400, 'INVALID_INPUT', 'Enter a valid email address.');
  if (!isEmailRecipientAllowed(environment.AUTH_EMAIL_ALLOWED_RECIPIENTS, email)) {
    return jsonError(context, 403, 'EMAIL_RECIPIENT_NOT_ALLOWED', 'This email address is not allowed for sign-in.');
  }

  const token = context.req.header('cf-turnstile-response') ?? '';
  const verification = await validateOtpTurnstile(environment, token, Date.now(), siteverifyFetch);
  if (verification === 'invalid') {
    return jsonError(context, 400, 'TURNSTILE_INVALID', 'Complete the security check and try again.');
  }
  if (verification === 'unavailable') {
    return jsonError(context, 503, 'TURNSTILE_UNAVAILABLE', 'Email sign-in is temporarily unavailable.');
  }

  const limits = await consumeEmailOtpLimits(
    environment.DB,
    environment.BETTER_AUTH_SECRET!,
    email,
    context.req.header('cf-connecting-ip') ?? null,
    dailyLimit,
  );
  if (limits === 'missing_edge_ip') return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
  if (limits === 'rate_limited') return jsonError(context, 429, 'RATE_LIMITED', 'Too many code requests. Try again later.');
  return null;
};

export const applyApiSecurity = (
  app: Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>,
  siteverifyFetch: typeof fetch = fetch,
  sessionProvider?: SessionProvider,
) => {
  app.use('/api/*', async (context, next) => {
    const readinessRoute = context.req.path === '/api/health' && context.req.method === 'GET';
    if (!isApiRuntimeEnvironmentReady(context.env) && !readinessRoute) {
      return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
    }

    const isDeviceControlHandshake = context.req.path === '/api/v1/devices/control'
      && context.req.method === 'GET'
      && context.req.header('upgrade')?.toLowerCase() === 'websocket';
    const mutation = isDeviceControlHandshake || !['GET', 'HEAD', 'OPTIONS'].includes(context.req.method);
    const isAuthRequest = context.req.path.startsWith('/api/auth/');
    const isApiMutation = context.req.path.startsWith('/api/v1/');
    if (mutation && (isAuthRequest || isApiMutation) && !requestOriginAllowed(context)) {
      return jsonError(context, 403, 'ORIGIN_NOT_ALLOWED', 'This request origin is not allowed.');
    }
    if (context.req.path === '/api/auth/email-otp/send-verification-otp' && context.req.method === 'POST') {
      const rejection = await validateOtpSend(context, siteverifyFetch);
      if (rejection) return rejection;
    }
    if (isAuthRequest) {
      try {
        context.set('auth', createAuth(context.env));
      } catch (error) {
        if (error instanceof AuthConfigurationError) {
          return jsonError(context, 503, 'AUTH_NOT_CONFIGURED', 'Sign-in is temporarily unavailable.');
        }
        throw error;
      }
    }
    const hasDedicatedMutationLimit =
      (context.req.path === '/api/auth/email-otp/send-verification-otp' && context.req.method === 'POST') ||
      (context.req.path === '/api/v1/orders' && context.req.method === 'POST');
    if (mutation && (isAuthRequest || isApiMutation) && !hasDedicatedMutationLimit) {
      const rejection = await rateLimitMutation(context, sessionProvider);
      if (rejection) return rejection;
    }
    await next();
  });
};
