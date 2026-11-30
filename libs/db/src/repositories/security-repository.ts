const digestHex = async (value: string): Promise<string> => {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

export const consumeOrderMutationLimit = async (
  database: D1Database,
  organizationId: string,
  userId: string,
  now = Date.now(),
  limit = 10,
  windowMs = 15 * 60_000,
): Promise<boolean> => {
  const keyHash = await digestHex(`${organizationId}:${userId}`);
  const expiresAt = now + windowMs;
  const result = await database.prepare(`
    INSERT INTO order_mutation_limit (key_hash, window_started_at, attempts, expires_at)
    VALUES (?, ?, 1, ?)
    ON CONFLICT(key_hash) DO UPDATE SET
      window_started_at = CASE WHEN order_mutation_limit.expires_at <= ? THEN ? ELSE order_mutation_limit.window_started_at END,
      attempts = CASE WHEN order_mutation_limit.expires_at <= ? THEN 1 ELSE order_mutation_limit.attempts + 1 END,
      expires_at = CASE WHEN order_mutation_limit.expires_at <= ? THEN ? ELSE order_mutation_limit.expires_at END
    WHERE order_mutation_limit.expires_at <= ? OR order_mutation_limit.attempts < ?
  `).bind(keyHash, now, expiresAt, now, now, now, now, expiresAt, now, limit).run();
  return result.success && result.meta.changes === 1;
};

export const consumeTurnstileToken = async (
  database: D1Database,
  token: string,
  expiresAt: number,
  now = Date.now(),
): Promise<boolean> => {
  const tokenHash = await digestHex(token);
  const cleanup = await database.prepare('DELETE FROM turnstile_replay WHERE expires_at <= ?').bind(now).run();
  if (!cleanup.success) throw new Error('Could not clean expired challenge tokens.');
  const result = await database.prepare(
    'INSERT OR IGNORE INTO turnstile_replay (token_hash, expires_at) VALUES (?, ?)',
  ).bind(tokenHash, expiresAt).run();
  return result.success && result.meta.changes === 1;
};
