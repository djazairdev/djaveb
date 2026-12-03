import { createApiApp, handleQueueBatch } from '../../src/index.ts';
import { allowDemoSmsDestination } from '../../src/services/demo-sms-delivery-service.ts';
import { deviceCoordinatorName } from '../../src/durable-objects/device-coordinator.ts';
import { publishPendingDemoSmsJobs } from '../../src/services/workflow-queue-service.ts';

export { DeviceCoordinator } from '../../src/index.ts';

const expectedSecret = 'test-only-secret-key';
const siteverifyEndpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
let capturedEmailOtp: string | undefined;
let capturedDemoOtp: string | undefined;
let demoDeviceSocket: WebSocket | null = null;

const digest = async (value: string): Promise<string> => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const sendAndRead = (socket: WebSocket, value: unknown): Promise<Record<string, unknown>> => new Promise((resolve, reject) => {
  const timeout = setTimeout(() => reject(new Error('E2E device fixture acknowledgement timed out')), 2_000);
  socket.addEventListener('message', (event) => {
    clearTimeout(timeout);
    resolve(JSON.parse(String(event.data)) as Record<string, unknown>);
  }, { once: true });
  socket.send(JSON.stringify(value));
});

const localSiteverify = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const requestUrl = input instanceof Request ? input.url : String(input);
  if (requestUrl !== siteverifyEndpoint) return new Response(null, { status: 404 });
  const parameters = new URLSearchParams(String(init?.body ?? ''));
  const responseToken = parameters.get('response') ?? '';
  const isEmailToken = responseToken === 'local-e2e-turnstile-token';
  const isDemoToken = responseToken.startsWith('local-e2e-demo-turnstile-');
  const credentialFixtureMatches = parameters.get('secret') === expectedSecret;
  const challengeTimestamp = new Date().toISOString();
  const challengeTimestampValid = Number.isFinite(Date.parse(challengeTimestamp));
  const accepted = (isEmailToken || isDemoToken) && credentialFixtureMatches && challengeTimestampValid;
  return Response.json({
    success: accepted,
    hostname: 'localhost',
    action: isDemoToken ? 'demo_phone_verification' : 'email_sign_in',
    challenge_ts: challengeTimestamp,
    ...(accepted ? {} : { 'error-codes': ['invalid-input-response'] }),
  });
};

const app = createApiApp(undefined, localSiteverify);

export default {
  fetch: async (request: Request, environment: Parameters<typeof app.fetch>[1], executionContext: ExecutionContext) => {
    const requestUrl = new URL(request.url);
    if (request.method === 'POST' && requestUrl.pathname === '/__e2e/demo-gateway') {
      const organizationId = 'a16a-test-org';
      const deviceId = 'a16a-test-device';
      const ownerId = 'a16a-test-owner';
      const now = Date.now();
      capturedDemoOtp = undefined;
      await environment.DB.batch([
        environment.DB.prepare('INSERT OR IGNORE INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
          .bind(ownerId, 'Local E2E Owner', 'a16a-test-owner@example.test', now, now),
        environment.DB.prepare('INSERT OR IGNORE INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
          .bind(organizationId, 'Local E2E Gateway', organizationId, now),
      ]);
      const credentialHash = await digest(`${organizationId}:${deviceId}`);
      await environment.DB.prepare(`INSERT OR IGNORE INTO device
        (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
        VALUES (?,?,?,'E2E gateway','paired','unknown',?,?)`)
        .bind(organizationId, deviceId, credentialHash, now, now).run();
      await allowDemoSmsDestination(environment, organizationId, ownerId, '+213550123456', now);
      await allowDemoSmsDestination(environment, organizationId, ownerId, '+213650123456', now);
      await allowDemoSmsDestination(environment, organizationId, ownerId, '+213770123456', now);
      await allowDemoSmsDestination(environment, organizationId, ownerId, '+213660123456', now);
      const coordinator = environment.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
      const connected = await coordinator.fetch(new Request('https://device-coordinator/connect', {
        headers: { upgrade: 'websocket', 'x-verified-organization': organizationId,
          'x-verified-device': deviceId, 'x-verified-device-credential-hash': credentialHash },
      }));
      if (connected.status !== 101 || connected.webSocket === null) return Response.json({ state: 'device_connect_failed' }, { status: 503 });
      demoDeviceSocket = connected.webSocket;
      demoDeviceSocket.accept();
      demoDeviceSocket.addEventListener('message', (event) => {
        const message = JSON.parse(String(event.data)) as { type?: string; jobId?: string; code?: string };
        if (message.type !== 'sms_send' || typeof message.jobId !== 'string' || typeof message.code !== 'string') return;
        capturedDemoOtp = message.code;
        demoDeviceSocket?.send(JSON.stringify({ type: 'sms_receipt', jobId: message.jobId, result: 'sent' }));
      });
      const heartbeat = await sendAndRead(demoDeviceSocket, { type: 'heartbeat', sequence: 1 });
      const readiness = await sendAndRead(demoDeviceSocket, {
        type: 'sms_readiness', sequence: 1, simSlotIndex: 0, carrierLabel: 'Djezzy',
        sendSmsPermission: 'granted', selectedSubscriptionActive: true,
      });
      if (heartbeat.type !== 'heartbeat_ack' || readiness.ready !== true) {
        return Response.json({ state: 'device_readiness_failed' }, { status: 503 });
      }
      return Response.json({ state: 'ready' }, { headers: { 'cache-control': 'no-store' } });
    }
    if (request.method === 'POST' && requestUrl.pathname === '/__e2e/publish-demo-sms') {
      return Response.json(await publishPendingDemoSmsJobs(environment), { headers: { 'cache-control': 'no-store' } });
    }
    if (request.method === 'POST' && requestUrl.pathname === '/__e2e/reset-demo-otp') {
      capturedDemoOtp = undefined;
      return Response.json({ state: 'reset' }, { headers: { 'cache-control': 'no-store' } });
    }
    if (request.method === 'GET' && requestUrl.pathname === '/__e2e/api-health') {
      return app.fetch(new Request(new URL('/api/health', request.url)), environment, executionContext);
    }
    if (request.method === 'GET' && requestUrl.pathname === '/__e2e/demo-otp') {
      return capturedDemoOtp
        ? Response.json({ code: capturedDemoOtp }, { headers: { 'cache-control': 'no-store' } })
        : Response.json({ error: 'local_demo_otp_not_ready' }, { status: 503, headers: { 'cache-control': 'no-store' } });
    }
    if (request.method === 'GET' && requestUrl.pathname === '/__e2e/demo-verification-count') {
      const result = await environment.DB.prepare('SELECT COUNT(*) AS count FROM demo_verification WHERE organization_id = ?')
        .bind('a16a-test-org').first<{ count: number }>();
      return Response.json({ count: result?.count ?? 0 }, { headers: { 'cache-control': 'no-store' } });
    }
    if (request.method === 'GET' && requestUrl.pathname === '/__e2e/otp') {
      return capturedEmailOtp
        ? Response.json({ code: capturedEmailOtp }, { headers: { 'cache-control': 'no-store' } })
        : Response.json({ error: 'local_otp_not_ready' }, { status: 503, headers: { 'cache-control': 'no-store' } });
    }
    if (!environment.EMAIL) return app.fetch(request, environment, executionContext);
    const emailBinding = environment.EMAIL;
    const observedEnvironment = {
      ...environment,
      EMAIL: {
        send: async (message: Parameters<typeof emailBinding.send>[0]) => {
          const code = message.text.match(/\b(\d{6})\b/)?.[1];
          capturedEmailOtp = code;
          try {
            return await emailBinding.send(message);
          } catch (error) {
            capturedEmailOtp = undefined;
            throw error;
          }
        },
      },
    };
    return app.fetch(request, observedEnvironment, executionContext);
  },
  queue: handleQueueBatch,
  scheduled: async (_controller: ScheduledController, environment: Parameters<typeof app.fetch>[1]) => {
    await publishPendingDemoSmsJobs(environment);
  },
};
