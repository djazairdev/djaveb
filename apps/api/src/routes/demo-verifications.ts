import {
  DemoVerificationCreateRequestSchema,
  DemoVerificationCreateHeadersSchema,
  DemoVerificationConfirmRequestSchema,
  DemoVerificationInvalidateRequestSchema,
  DemoVerificationPathParamsSchema,
  DemoVerificationReadHeadersSchema,
  DemoVerificationResendRequestSchema,
  DemoVerificationSessionHeadersSchema,
  DemoVerificationTurnstileConfigSchema,
} from '@djaveb/domain/demo-verification';
import { Hono } from 'hono';
import { type ApiBindings, type ApiContext, type ApiVariables, jsonError } from '../api-types.ts';
import { publishPendingDemoSmsJobs } from '../services/workflow-queue-service.ts';
import { confirmDemoVerification } from '../services/demo-verification-confirmation-service.ts';
import {
  createDemoVerification,
  getDemoVerificationStatus,
  invalidateDemoVerification,
  resendDemoVerification,
  validateDemoVerificationGrant,
} from '../services/demo-verification-service.ts';
import { validateOtpTurnstile } from '../services/turnstile.ts';

const turnstileAction = 'demo_phone_verification';

const readJsonBody = async (request: Request): Promise<unknown | null> => {
  try {
    return await request.json();
  } catch {
    return null;
  }
};

const readGrant = (authorization: string): string | null => {
  const grant = authorization.slice('Bearer '.length);
  return validateDemoVerificationGrant(grant) ? grant : null;
};

const verifyTurnstile = async (context: ApiContext, siteverifyFetch: typeof fetch) => {
  const token = context.req.header('cf-turnstile-response') ?? '';
  const result = await validateOtpTurnstile(
    context.env,
    token,
    Date.now(),
    siteverifyFetch,
    turnstileAction,
    context.env.DEMO_VERIFICATION_ORIGIN ?? context.env.APP_ORIGIN,
  );
  if (result === 'invalid') return jsonError(context, 400, 'TURNSTILE_INVALID', 'Complete the security check and try again.');
  if (result === 'unavailable') return jsonError(context, 503, 'TURNSTILE_UNAVAILABLE', 'Phone verification is temporarily unavailable.');
  return null;
};

const statusError = (context: ApiContext, kind: 'not_found' | 'grant_expired') => kind === 'not_found'
  ? jsonError(context, 404, 'VERIFICATION_NOT_FOUND', 'The verification request was not found.')
  : jsonError(context, 410, 'VERIFICATION_GRANT_EXPIRED', 'The verification request has expired.');

const admissionError = (context: ApiContext, kind: string) => {
  if (kind === 'configuration_unavailable' || kind === 'gateway_unavailable' || kind === 'write_failed') {
      return jsonError(context, 503, 'VERIFICATION_UNAVAILABLE', 'Phone verification is temporarily unavailable.');
  }
  if (kind === 'destination_not_allowed') {
    return jsonError(context, 403, 'DESTINATION_NOT_ALLOWED', 'This number is not eligible for the staging demo.');
  }
  if (kind === 'gateway_not_ready' || kind === 'device_busy' || kind === 'destination_active' || kind === 'delivery_unresolved') {
    return jsonError(context, 409, 'GATEWAY_NOT_READY', 'The demo gateway cannot accept this request right now.');
  }
  if (kind === 'rate_limited') return jsonError(context, 429, 'RATE_LIMITED', 'Too many verification requests. Try again later.');
  if (kind === 'budget_exhausted') return jsonError(context, 409, 'SMS_BUDGET_EXHAUSTED', 'The staging verification budget is exhausted.');
  if (kind === 'idempotency_conflict') return jsonError(context, 409, 'IDEMPOTENCY_CONFLICT', 'The request key was already used for a different action.');
  if (kind === 'cooldown_active') return jsonError(context, 429, 'RESEND_COOLDOWN', 'Wait before requesting another code.');
  return jsonError(context, 409, 'VERIFICATION_STATE_CONFLICT', 'The verification request cannot be changed from its current state.');
};

export const createDemoVerificationRoutes = (siteverifyFetch: typeof fetch = fetch) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();
  routes.use('*', async (context, next) => {
    context.header('Cache-Control', 'no-store');
    await next();
  });

  routes.get('/demo-verification-config', (context) => {
    if (!context.env.TURNSTILE_SITE_KEY || !context.env.TURNSTILE_SECRET_KEY) {
      return jsonError(context, 503, 'TURNSTILE_UNAVAILABLE', 'Phone verification is temporarily unavailable.');
    }
    return context.json(DemoVerificationTurnstileConfigSchema.parse({
      siteKey: context.env.TURNSTILE_SITE_KEY,
      action: turnstileAction,
    }));
  });

  routes.post('/demo-verifications', async (context) => {
    const headers = DemoVerificationCreateHeadersSchema.safeParse({
      'cf-turnstile-response': context.req.header('cf-turnstile-response'),
      'idempotency-key': context.req.header('idempotency-key'),
    });
    const body = DemoVerificationCreateRequestSchema.safeParse(await readJsonBody(context.req.raw));
    if (!headers.success || !body.success) return jsonError(context, 400, 'INVALID_INPUT', 'The phone verification request is invalid.');
    const challengeError = await verifyTurnstile(context, siteverifyFetch);
    if (challengeError) return challengeError;
    try {
      const result = await createDemoVerification(context.env, body.data, headers.data['idempotency-key']);
      if (result.kind !== 'success') return admissionError(context, result.kind);
      await publishPendingDemoSmsJobs(context.env);
      return context.json({ grant: result.grant, snapshot: result.snapshot }, result.replay ? 200 : 201);
    } catch (error) {
      if (error instanceof Error && error.message.includes('DEMO_SMS_BUDGET_EXHAUSTED')) {
        return admissionError(context, 'budget_exhausted');
      }
      if (error instanceof Error && error.message.includes('demo_sms_outbox_one_active_per_device_idx')) {
        return admissionError(context, 'device_busy');
      }
      throw error;
    }
  });

  routes.get('/demo-verifications/:verificationId', async (context) => {
    const params = DemoVerificationPathParamsSchema.safeParse(context.req.param());
    const headers = DemoVerificationReadHeadersSchema.safeParse({ authorization: context.req.header('authorization') });
    if (!params.success || !headers.success) return jsonError(context, 400, 'INVALID_INPUT', 'The verification access is invalid.');
    const grant = readGrant(headers.data.authorization);
    if (grant === null) return statusError(context, 'not_found');
    const result = await getDemoVerificationStatus(context.env, params.data.verificationId, grant);
    if (result.kind === 'success') return context.json({ snapshot: result.snapshot });
    return statusError(context, result.kind);
  });

  routes.post('/demo-verifications/:verificationId/resend', async (context) => {
    const params = DemoVerificationPathParamsSchema.safeParse(context.req.param());
    const headers = DemoVerificationSessionHeadersSchema.safeParse({
      authorization: context.req.header('authorization'),
      'cf-turnstile-response': context.req.header('cf-turnstile-response'),
      'idempotency-key': context.req.header('idempotency-key'),
    });
    const body = DemoVerificationResendRequestSchema.safeParse(await readJsonBody(context.req.raw));
    if (!params.success || !headers.success || !body.success) {
      return jsonError(context, 400, 'INVALID_INPUT', 'The resend request is invalid.');
    }
    const challengeError = await verifyTurnstile(context, siteverifyFetch);
    if (challengeError) return challengeError;
    const grant = readGrant(headers.data.authorization);
    if (grant === null) return statusError(context, 'not_found');
    try {
      const result = await resendDemoVerification(context.env, {
        id: params.data.verificationId,
        grant,
        expectedChallengeVersion: body.data.expectedChallengeVersion,
        idempotencyKey: headers.data['idempotency-key'],
      });
      if (result.kind !== 'success') return result.kind === 'not_found' || result.kind === 'grant_expired'
        ? statusError(context, result.kind)
        : admissionError(context, result.kind);
      await publishPendingDemoSmsJobs(context.env);
      return context.json({ snapshot: result.snapshot });
    } catch (error) {
      if (error instanceof Error && error.message.includes('DEMO_SMS_BUDGET_EXHAUSTED')) {
        return admissionError(context, 'budget_exhausted');
      }
      if (error instanceof Error && error.message.includes('demo_sms_outbox_one_active_per_device_idx')) {
        return admissionError(context, 'device_busy');
      }
      throw error;
    }
  });

  routes.post('/demo-verifications/:verificationId/confirm', async (context) => {
    const params = DemoVerificationPathParamsSchema.safeParse(context.req.param());
    const headers = DemoVerificationSessionHeadersSchema.safeParse({
      authorization: context.req.header('authorization'),
      'cf-turnstile-response': context.req.header('cf-turnstile-response'),
      'idempotency-key': context.req.header('idempotency-key'),
    });
    const body = DemoVerificationConfirmRequestSchema.safeParse(await readJsonBody(context.req.raw));
    if (!params.success || !headers.success || !body.success) {
      return jsonError(context, 400, 'INVALID_INPUT', 'The code confirmation request is invalid.');
    }
    const challengeError = await verifyTurnstile(context, siteverifyFetch);
    if (challengeError) return challengeError;
    const grant = readGrant(headers.data.authorization);
    if (grant === null) return statusError(context, 'not_found');
    const result = await confirmDemoVerification(context.env, {
      id: params.data.verificationId,
      grant,
      idempotencyKey: headers.data['idempotency-key'],
      request: body.data,
    });
    if (result.kind !== 'success') return result.kind === 'not_found' || result.kind === 'grant_expired'
      ? statusError(context, result.kind)
      : admissionError(context, result.kind);
    return context.json({ snapshot: result.snapshot });
  });

  routes.post('/demo-verifications/:verificationId/invalidate', async (context) => {
    const params = DemoVerificationPathParamsSchema.safeParse(context.req.param());
    const headers = DemoVerificationSessionHeadersSchema.safeParse({
      authorization: context.req.header('authorization'),
      'cf-turnstile-response': context.req.header('cf-turnstile-response'),
      'idempotency-key': context.req.header('idempotency-key'),
    });
    const body = DemoVerificationInvalidateRequestSchema.safeParse(await readJsonBody(context.req.raw));
    if (!params.success || !headers.success || !body.success) {
      return jsonError(context, 400, 'INVALID_INPUT', 'The invalidation request is invalid.');
    }
    const challengeError = await verifyTurnstile(context, siteverifyFetch);
    if (challengeError) return challengeError;
    const grant = readGrant(headers.data.authorization);
    if (grant === null) return statusError(context, 'not_found');
    const result = await invalidateDemoVerification(context.env, {
      id: params.data.verificationId,
      grant,
      idempotencyKey: headers.data['idempotency-key'],
    });
    if (result.kind !== 'success') return result.kind === 'not_found' || result.kind === 'grant_expired'
      ? statusError(context, result.kind)
      : admissionError(context, result.kind);
    return context.json({ snapshot: result.snapshot });
  });

  return routes;
};
