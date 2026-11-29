import { createLogger } from '@djaveb/observability';
import { Hono } from 'hono';
import { type ApiBindings, type ApiVariables, jsonError, type SessionProvider } from './api-types.ts';
import { applyApiSecurity } from './middleware/api-security.ts';
import { createMerchantStatusRoutes } from './routes/merchant-status.ts';
import { createOrderRoutes } from './routes/orders.ts';
import { createSessionRoutes } from './routes/session.ts';
import { createWorkflowTemplateRoutes } from './routes/workflow-templates.ts';

const logger = createLogger();

export const createApiApp = (sessionProvider?: SessionProvider, siteverifyFetch: typeof fetch = fetch) => {
  const app = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();
  applyApiSecurity(app, siteverifyFetch, sessionProvider);

  app.get('/api/v1/turnstile-config', (context) => {
    if (!context.env.TURNSTILE_SITE_KEY || !context.env.TURNSTILE_SECRET_KEY) {
      return jsonError(context, 503, 'TURNSTILE_UNAVAILABLE', 'Email sign-in is temporarily unavailable.');
    }
    return context.json({ siteKey: context.env.TURNSTILE_SITE_KEY, action: 'email_sign_in' });
  });

  app.all('/api/auth/*', (context) => context.get('auth').handler(context.req.raw));
  app.route('/api/v1', createSessionRoutes(sessionProvider));
  app.route('/api/v1', createOrderRoutes(sessionProvider));
  app.route('/api/v1', createMerchantStatusRoutes(sessionProvider));
  app.route('/api/v1', createWorkflowTemplateRoutes());
  app.get('/health', (context) => context.json({ status: 'ok' }));
  app.get('/api/health', (context) => context.json({ status: 'ok' }));
  app.notFound((context) => context.json({ error: { code: 'NOT_FOUND', message: 'Not found.' } }, 404));
  app.onError((error, context) => {
    logger.error('api_request_failed', { name: error.name });
    return context.json({ error: { code: 'INTERNAL_ERROR', message: 'The request could not be completed.' } }, 500);
  });

  return app;
};

export default createApiApp();
