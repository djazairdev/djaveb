import { consumeTurnstileToken } from '@djaveb/db/repositories';

export interface TurnstileEnvironment {
  APP_ORIGIN?: string;
  TURNSTILE_SECRET_KEY?: string;
  DB: D1Database;
}

export type TurnstileResult = 'accepted' | 'invalid' | 'unavailable';

interface SiteverifyResponse {
  success?: unknown;
  hostname?: unknown;
  action?: unknown;
  challenge_ts?: unknown;
}

const verifyEndpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const expectedAction = 'email_sign_in';
const maxTokenAgeMs = 300_000;
const allowedClockSkewMs = 30_000;

export const validateOtpTurnstile = async (
  environment: TurnstileEnvironment,
  token: string,
  now = Date.now(),
  send = fetch,
): Promise<TurnstileResult> => {
  if (!environment.TURNSTILE_SECRET_KEY || !environment.APP_ORIGIN) return 'unavailable';
  if (!token || token.length > 2048) return 'invalid';

  let expectedHostname: string;
  try {
    const origin = new URL(environment.APP_ORIGIN);
    if (origin.protocol !== 'https:' || origin.origin !== environment.APP_ORIGIN) return 'unavailable';
    expectedHostname = origin.hostname.toLowerCase();
  } catch {
    return 'unavailable';
  }

  const body = new URLSearchParams({ secret: environment.TURNSTILE_SECRET_KEY, response: token });
  let response: Response;
  try {
    response = await send(verifyEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    return 'unavailable';
  }
  if (!response.ok) return 'unavailable';

  let result: SiteverifyResponse;
  try {
    result = await response.json() as SiteverifyResponse;
  } catch {
    return 'unavailable';
  }
  if (result.success !== true || typeof result.challenge_ts !== 'string' ||
      typeof result.hostname !== 'string' || typeof result.action !== 'string') return 'invalid';
  if (result.hostname.toLowerCase() !== expectedHostname || result.action !== expectedAction) return 'invalid';

  const challengeAt = Date.parse(result.challenge_ts);
  if (!Number.isFinite(challengeAt) || challengeAt > now + allowedClockSkewMs || now - challengeAt > maxTokenAgeMs) {
    return 'invalid';
  }

  try {
    const consumed = await consumeTurnstileToken(environment.DB, token, challengeAt + maxTokenAgeMs, now);
    return consumed ? 'accepted' : 'invalid';
  } catch {
    return 'unavailable';
  }
};
