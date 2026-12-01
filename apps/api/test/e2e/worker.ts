import { createApiApp } from '../../src/index.ts';

export { DeviceCoordinator } from '../../src/index.ts';

const expectedToken = 'local-e2e-turnstile-token';
const expectedSecret = 'test-only-secret-key';
const siteverifyEndpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
let capturedEmailOtp: string | undefined;

const localSiteverify = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const requestUrl = input instanceof Request ? input.url : String(input);
  if (requestUrl !== siteverifyEndpoint) return new Response(null, { status: 404 });
  const parameters = new URLSearchParams(String(init?.body ?? ''));
  const responseFixtureMatches = parameters.get('response') === expectedToken;
  const credentialFixtureMatches = parameters.get('secret') === expectedSecret;
  const challengeTimestamp = new Date().toISOString();
  const challengeTimestampValid = Number.isFinite(Date.parse(challengeTimestamp));
  const accepted = responseFixtureMatches && credentialFixtureMatches && challengeTimestampValid;
  return Response.json({
    success: accepted,
    hostname: 'localhost',
    action: 'email_sign_in',
    challenge_ts: challengeTimestamp,
    ...(accepted ? {} : { 'error-codes': ['invalid-input-response'] }),
  });
};

const app = createApiApp(undefined, localSiteverify);

export default {
  fetch: (request: Request, environment: Parameters<typeof app.fetch>[1], executionContext: ExecutionContext) => {
    const requestUrl = new URL(request.url);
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
};
