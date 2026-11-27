const WINDOW_MS = 15 * 60 * 1000;
const EMAIL_LIMIT = 3;
const IP_LIMIT = 20;
const AUTHENTICATED_MUTATION_LIMIT = 10;
const ANONYMOUS_MUTATION_IP_LIMIT = 20;

async function hmacKey(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const bytes = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function consume(db: D1Database, keyHash: string, now: number, limit: number): Promise<boolean> {
  const row = await db.prepare(`
    INSERT INTO auth_rate_limit (key_hash, window_started_at, attempts, expires_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(key_hash) DO UPDATE SET
      window_started_at = CASE WHEN auth_rate_limit.expires_at <= ? THEN ? ELSE auth_rate_limit.window_started_at END,
      attempts = CASE WHEN auth_rate_limit.expires_at <= ? THEN 1 ELSE auth_rate_limit.attempts + 1 END,
      expires_at = CASE WHEN auth_rate_limit.expires_at <= ? THEN ? ELSE auth_rate_limit.expires_at END
    WHERE auth_rate_limit.expires_at <= ? OR auth_rate_limit.attempts < ?
    RETURNING attempts
  `).bind(keyHash, now, now + WINDOW_MS, now, now, now, now, now + WINDOW_MS, now, limit).first<{ attempts: number }>();
  return row !== null;
}

const consumeScopedLimit = async (
  db: D1Database,
  secret: string,
  scope: string,
  now: number,
  limit: number,
): Promise<boolean> => {
  await db.prepare('DELETE FROM auth_rate_limit WHERE expires_at <= ?').bind(now).run();
  return consume(db, await hmacKey(secret, scope), now, limit);
};

async function consumeDailyEmailBudget(db: D1Database, now: number, limit: number): Promise<boolean> {
  const day = new Date(now).toISOString().slice(0, 10);
  await db.prepare('DELETE FROM auth_email_daily_budget WHERE day_key < ?').bind(day).run();
  const row = await db.prepare(`
    INSERT INTO auth_email_daily_budget (day_key, attempts)
    VALUES (?, 1)
    ON CONFLICT(day_key) DO UPDATE SET attempts = auth_email_daily_budget.attempts + 1
    WHERE auth_email_daily_budget.attempts < ?
    RETURNING attempts
  `).bind(day, limit).first<{ attempts: number }>();
  return row !== null;
}

/**
 * Atomic, privacy-preserving OTP request limits. HMACs prevent raw email/IP values from being
 * stored in D1. IP is accepted only from Cloudflare's edge header; forwarded headers are ignored.
 */
export async function consumeEmailOtpLimits(
  db: D1Database,
  secret: string,
  email: string,
  clientIp: string | null,
  dailyLimit: number,
  now = Date.now(),
): Promise<'allowed' | 'rate_limited' | 'missing_edge_ip'> {
  if (!clientIp) return 'missing_edge_ip';
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1) return 'rate_limited';
  await db.prepare('DELETE FROM auth_rate_limit WHERE expires_at <= ?').bind(now).run();

  if (!await consumeDailyEmailBudget(db, now, dailyLimit)) return 'rate_limited';
  const ipKey = await hmacKey(secret, `ip:${clientIp}`);
  if (!await consume(db, ipKey, now, IP_LIMIT)) return 'rate_limited';

  const emailKey = await hmacKey(secret, `email:${email.trim().toLowerCase()}`);
  if (!await consume(db, emailKey, now, EMAIL_LIMIT)) return 'rate_limited';
  return 'allowed';
}

export const consumeAuthenticatedMutationLimit = async (
  db: D1Database,
  secret: string,
  userId: string,
  now = Date.now(),
): Promise<boolean> => consumeScopedLimit(
  db,
  secret,
  `auth-mutation:user:${userId}`,
  now,
  AUTHENTICATED_MUTATION_LIMIT,
);

export const consumeAnonymousMutationIpLimit = async (
  db: D1Database,
  secret: string,
  clientIp: string,
  now = Date.now(),
): Promise<boolean> => consumeScopedLimit(
  db,
  secret,
  `auth-mutation:ip:${clientIp}`,
  now,
  ANONYMOUS_MUTATION_IP_LIMIT,
);

export const otpRateLimitDefaults = Object.freeze({ windowMs: WINDOW_MS, emailLimit: EMAIL_LIMIT, ipLimit: IP_LIMIT });
