import { createLogger } from '@djaveb/observability';
import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { type ApiBindings, type ApiVariables, jsonError, type SessionProvider } from './api-types.ts';
import { applyApiSecurity } from './middleware/api-security.ts';
import { createMerchantStatusRoutes } from './routes/merchant-status.ts';
import { createOrderRoutes } from './routes/orders.ts';
import { createSessionRoutes } from './routes/session.ts';
import { createTrialDeviceRoutes } from './routes/trial-devices.ts';
import { createTrialSmsRoutes } from './routes/trial-sms.ts';
import { createDemoVerificationRoutes } from './routes/demo-verifications.ts';
import { createCallQuotaRoutes } from './routes/call-quota.ts';
import { createWorkflowTemplateRoutes } from './routes/workflow-templates.ts';
import { createWorkflowRunRoutes } from './routes/workflow-runs.ts';
import { processDemoSmsQueueMessage, processWorkflowQueueMessage, publishPendingDemoSmsJobs, publishPendingWorkflowOutbox } from './services/workflow-queue-service.ts';
import { checkApiReadiness } from './services/api-readiness.ts';
import { cleanupExpiredDemoVerifications } from './services/demo-verification-service.ts';
import { ApiQueueMessageSchema, type ApiQueueMessage } from './queue-contract.ts';

const logger = createLogger();

export const createApiApp = (sessionProvider?: SessionProvider, siteverifyFetch: typeof fetch = fetch) => {
  const app = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();
  app.use('/api/*', bodyLimit({
    maxSize: 65_536,
    onError: (context) => context.json({ error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body is too large.' } }, 413),
  }));
  applyApiSecurity(app, siteverifyFetch, sessionProvider);

  app.get('/api/v1/turnstile-config', (context) => {
    if (!context.env.TURNSTILE_SITE_KEY || !context.env.TURNSTILE_SECRET_KEY) {
      return jsonError(context, 503, 'TURNSTILE_UNAVAILABLE', 'Email sign-in is temporarily unavailable.');
    }
    return context.json({ siteKey: context.env.TURNSTILE_SITE_KEY, action: 'email_sign_in' });
  });

  app.all('/api/auth/*', (context) => context.get('auth').handler(context.req.raw));
  app.route('/api/v1', createSessionRoutes(sessionProvider));
  app.route('/api/v1', createTrialDeviceRoutes(sessionProvider));
  app.route('/api/v1', createTrialSmsRoutes(sessionProvider));
  app.route('/api/v1', createDemoVerificationRoutes(siteverifyFetch));
  app.route('/api/v1', createCallQuotaRoutes(sessionProvider));
  app.route('/api/v1', createOrderRoutes(sessionProvider));
  app.route('/api/v1', createMerchantStatusRoutes(sessionProvider));
  app.route('/api/v1', createWorkflowTemplateRoutes());
  app.route('/api/v1', createWorkflowRunRoutes(sessionProvider));
  app.get('/health', (context) => context.json({ status: 'ok' }));
  app.get('/api/health', async (context) => await checkApiReadiness(context.env)
    ? context.json({ status: 'ok' })
    : context.json({ status: 'unavailable' }, 503));
  app.notFound((context) => context.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404));
  app.onError((error, context) => {
    logger.error('api_request_failed', { name: error.name });
    return context.json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }, 500);
  });

  return app;
};

const app = createApiApp();

export { DeviceCoordinator } from './durable-objects/device-coordinator.ts';

export const handleQueueBatch = async (batch: MessageBatch<ApiQueueMessage>, environment: ApiBindings) => {
  for (const message of batch.messages) {
    try {
      const parsed = ApiQueueMessageSchema.safeParse(message.body);
      if (!parsed.success) {
        message.retry();
        continue;
      }
      const result = 'type' in parsed.data && parsed.data.type === 'demo_sms_dispatch'
        ? await processDemoSmsQueueMessage(environment, batch.queue, parsed.data)
        : await processWorkflowQueueMessage(environment, batch.queue, message.id, { outboxId: parsed.data.outboxId });
      if (result === 'retry' || result === 'invalid') message.retry();
      else message.ack();
    } catch (error) {
      logger.error('workflow_queue_message_failed', { name: error instanceof Error ? error.name : 'UnknownError' });
      message.retry();
    }
  }
};

const worker = {
  fetch: (request, environment, executionContext) => app.fetch(request, environment, executionContext),
  queue: handleQueueBatch,
  scheduled: async (_controller, environment) => {
    const [workflowResult, smsResult] = await Promise.all([
      publishPendingWorkflowOutbox(environment),
      publishPendingDemoSmsJobs(environment),
      cleanupExpiredDemoVerifications(environment),
    ]);
    if (workflowResult.exhausted > 0 || workflowResult.deferred > 0) {
      logger.warn('workflow_outbox_reconciliation_incomplete', workflowResult);
    }
    if (smsResult.deferred > 0) {
      logger.warn('demo_sms_outbox_reconciliation_incomplete', smsResult);
    }
  },
} satisfies ExportedHandler<ApiBindings, ApiQueueMessage>;

export default worker;
