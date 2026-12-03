import { env } from 'cloudflare:workers';
import apiWorker, { createApiApp } from '../src/index.ts';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allowDemoSmsDestination, getDemoSmsDestinationHash } from '../src/services/demo-sms-delivery-service.ts';
import { cleanupExpiredDemoVerifications } from '../src/services/demo-verification-service.ts';

const origin = 'https://localhost:3011';
const organizationId = 'a16a-test-org';
const deviceId = 'a16a-test-device';
const credentialHash = 'a'.repeat(64);
const ownerId = 'a16a-test-owner';
const phone = '+213555010401';
let sequence = 0;
let socket;

const makeSiteverify = (isUnavailable = false) => async (_input, init) => {
  if (isUnavailable) return new Response('unavailable', { status: 503 });
  const token = new URLSearchParams(init.body).get('response');
  return Response.json({
    success: token.startsWith('valid-'),
    hostname: 'localhost',
    action: 'demo_phone_verification',
    challenge_ts: new Date().toISOString(),
  });
};

const request = (path, init = {}, options = {}) => {
  const headers = new Headers(init.headers);
  if (!options.omitIp) headers.set('cf-connecting-ip', `198.51.100.${(++sequence % 200) + 1}`);
  if (init.method && init.method !== 'GET' && !options.omitOrigin) headers.set('origin', options.origin ?? origin);
  return createApiApp(undefined, options.siteverifyFetch ?? makeSiteverify()).request(`${origin}${path}`, { ...init, headers }, env);
};

const postHeaders = (idempotencyKey, token = `valid-${crypto.randomUUID()}`, grant) => ({
  'content-type': 'application/json',
  'cf-turnstile-response': token,
  'idempotency-key': idempotencyKey,
  ...(grant ? { authorization: `Bearer ${grant}` } : {}),
});

const createRequest = (key, { token, language = 'darija', options = {} } = {}) => request('/api/v1/demo-verifications', {
  method: 'POST',
  headers: postHeaders(key, token),
  body: JSON.stringify({ callType: 'order-confirmation', callLanguage: language, phone, consent: true }),
}, options);

const sendAndRead = (connection, message) => new Promise((resolve) => {
  connection.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true });
  connection.send(JSON.stringify(message));
});

const readyGateway = async () => {
  const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
  const response = await coordinator.fetch(new Request('https://device-coordinator/connect', {
    headers: {
      upgrade: 'websocket',
      'x-verified-organization': organizationId,
      'x-verified-device': deviceId,
      'x-verified-device-credential-hash': credentialHash,
    },
  }));
  expect(response.status).toBe(101);
  socket = response.webSocket;
  socket.accept();
  await expect(sendAndRead(socket, { type: 'heartbeat', sequence: 1 })).resolves.toMatchObject({ type: 'heartbeat_ack' });
  await expect(sendAndRead(socket, {
    type: 'sms_readiness', sequence: 1, simSlotIndex: 0, carrierLabel: 'Djezzy',
    sendSmsPermission: 'granted', selectedSubscriptionActive: true,
  })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: true });
};

const removeFixtureData = async () => {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM demo_verification_operation WHERE verification_id IN (SELECT id FROM demo_verification WHERE organization_id = ?)').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_verification WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_sms_outbox WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_sms_delivery_audit WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_sms_destination_audit WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_sms_destination_allowlist WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_verification_phone_limit'),
    env.DB.prepare('DELETE FROM turnstile_replay'),
    env.DB.prepare('DELETE FROM auth_rate_limit'),
    env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId),
    env.DB.prepare("UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'")
      .bind(Date.now()),
  ]);
};

beforeEach(async () => {
  sequence = 0;
  await removeFixtureData();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'A16a Edge Owner', 'a16a-edge-owner@example.test', now, now),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'A16a Edge Test', organizationId, now),
    env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'A16a Edge Gateway','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, credentialHash, now, now),
  ]);
  await allowDemoSmsDestination(env, organizationId, ownerId, phone);
});

afterEach(async () => {
  socket?.close();
  socket = undefined;
  await removeFixtureData();
});

describe('A16a request guards and idempotency boundaries', () => {
  it('requires an exact Origin and a Cloudflare client IP before Turnstile validation', async () => {
    const originless = await createRequest(crypto.randomUUID(), { options: { omitOrigin: true } });
    expect(originless.status).toBe(403);
    expect((await originless.json()).error.code).toBe('ORIGIN_NOT_ALLOWED');

    const foreignOrigin = await createRequest(crypto.randomUUID(), { options: { origin: 'https://attacker.example' } });
    expect(foreignOrigin.status).toBe(403);
    expect((await foreignOrigin.json()).error.code).toBe('ORIGIN_NOT_ALLOWED');

    const noIp = await createRequest(crypto.randomUUID(), { options: { omitIp: true } });
    expect(noIp.status).toBe(503);
    expect((await noIp.json()).error.code).toBe('AUTH_NOT_CONFIGURED');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM turnstile_replay').first()).resolves.toEqual({ count: 0 });
  });

  it('rejects Turnstile outage and replay before creating additional verifications', async () => {
    await readyGateway();
    const outage = await createRequest(crypto.randomUUID(), { options: { siteverifyFetch: makeSiteverify(true) } });
    expect(outage.status).toBe(503);
    expect((await outage.json()).error.code).toBe('TURNSTILE_UNAVAILABLE');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM turnstile_replay').first()).resolves.toEqual({ count: 0 });

    const token = 'valid-turnstile-replay';
    const first = await createRequest(crypto.randomUUID(), { token });
    expect(first.status).toBe(201);
    const replay = await createRequest(crypto.randomUUID(), { token });
    expect(replay.status).toBe(400);
    expect((await replay.json()).error.code).toBe('TURNSTILE_INVALID');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
  });

  it('rejects changed payload reuse of a create idempotency key', async () => {
    await readyGateway();
    const idempotencyKey = crypto.randomUUID();
    expect((await createRequest(idempotencyKey)).status).toBe(201);
    const changed = await createRequest(idempotencyKey, { language: 'french' });
    expect(changed.status).toBe(409);
    expect((await changed.json()).error.code).toBe('IDEMPOTENCY_CONFLICT');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
  });

  it('clears the encrypted resend destination when the request grant expires', async () => {
    await readyGateway();
    const created = await createRequest(crypto.randomUUID());
    const body = await created.json();
    await env.DB.prepare('UPDATE demo_verification SET grant_expires_at = ? WHERE id = ?')
      .bind(Date.now() - 1, body.snapshot.verificationId).run();
    await cleanupExpiredDemoVerifications(env, Date.now());
    const status = await request(`/api/v1/demo-verifications/${body.snapshot.verificationId}`, {
      headers: { authorization: `Bearer ${body.grant}` },
    });
    expect(status.status).toBe(410);
    await expect(env.DB.prepare('SELECT destination_ciphertext FROM demo_verification WHERE id = ?')
      .bind(body.snapshot.verificationId).first()).resolves.toEqual({ destination_ciphertext: null });
  });

  it('runs expiry cleanup through the exported scheduled handler without dispatching SMS', async () => {
    await readyGateway();
    const created = await createRequest(crypto.randomUUID());
    const body = await created.json();
    const now = Date.now();
    const verificationId = body.snapshot.verificationId;
    const job = await env.DB.prepare('SELECT latest_sms_job_id FROM demo_verification WHERE id = ?')
      .bind(verificationId).first();
    await env.DB.batch([
      env.DB.prepare('UPDATE demo_verification SET grant_expires_at = ? WHERE id = ?')
        .bind(now - 1, verificationId),
      env.DB.prepare("UPDATE demo_sms_outbox SET status = 'claimed', claimed_at = ? WHERE id = ?")
        .bind(now, job.latest_sms_job_id),
      env.DB.prepare("UPDATE demo_sms_outbox SET status = 'sent', completed_at = ?, result_code = 'sent' WHERE id = ?")
        .bind(now, job.latest_sms_job_id),
    ]);

    await apiWorker.scheduled({ scheduledTime: now, cron: '* * * * *' }, env);

    const verification = await env.DB.prepare(`SELECT destination_ciphertext, status, attempts_remaining,
      latest_sms_job_id FROM demo_verification WHERE id = ?`).bind(verificationId).first();
    expect(verification).toEqual({
      destination_ciphertext: null,
      status: 'pending_delivery',
      attempts_remaining: 5,
      latest_sms_job_id: job.latest_sms_job_id,
    });
    await expect(env.DB.prepare('SELECT status, completed_at FROM demo_sms_outbox WHERE id = ?')
      .bind(job.latest_sms_job_id).first()).resolves.toEqual({ status: 'sent', completed_at: now });
  });
});

describe('A16a resend and daily phone limits', () => {
  it('admits one successful resend after delivery and cooldown', async () => {
    await readyGateway();
    const created = await createRequest(crypto.randomUUID());
    expect(created.status).toBe(201);
    const body = await created.json();
    const job = await env.DB.prepare('SELECT latest_sms_job_id FROM demo_verification WHERE id = ?')
      .bind(body.snapshot.verificationId).first();
    const now = Date.now();
    await env.DB.prepare("UPDATE demo_sms_outbox SET status = 'claimed', claimed_at = ? WHERE id = ?")
      .bind(now, job.latest_sms_job_id).run();
    await env.DB.prepare("UPDATE demo_sms_outbox SET status = 'sent', completed_at = ?, result_code = 'sent' WHERE id = ?")
      .bind(now, job.latest_sms_job_id).run();
    await env.DB.prepare('UPDATE demo_verification SET resend_available_at = ? WHERE id = ?')
      .bind(now - 1, body.snapshot.verificationId).run();

    const resent = await request(`/api/v1/demo-verifications/${body.snapshot.verificationId}/resend`, {
      method: 'POST',
      headers: postHeaders(crypto.randomUUID(), undefined, body.grant),
      body: JSON.stringify({ expectedChallengeVersion: 1 }),
    });
    expect(resent.status).toBe(200);
    expect((await resent.json()).snapshot).toMatchObject({
      status: 'pending_delivery', challenge: { challengeVersion: 2, attemptsRemaining: 5 },
    });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 2 });
    await expect(env.DB.prepare("SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'").first())
      .resolves.toEqual({ reserved_minor: 500, spent_minor: 500 });
  });

  it('does not resend while the prior delivery remains unresolved after cooldown', async () => {
    await readyGateway();
    const created = await createRequest(crypto.randomUUID());
    const body = await created.json();
    await env.DB.prepare('UPDATE demo_verification SET resend_available_at = ? WHERE id = ?')
      .bind(Date.now() - 1, body.snapshot.verificationId).run();
    const response = await request(`/api/v1/demo-verifications/${body.snapshot.verificationId}/resend`, {
      method: 'POST',
      headers: postHeaders(crypto.randomUUID(), undefined, body.grant),
      body: JSON.stringify({ expectedChallengeVersion: 1 }),
    });
    expect(response.status).toBe(409);
    expect((await response.json()).error.code).toBe('GATEWAY_NOT_READY');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
  });

  it('enforces the ten-per-day phone cap independently of the short window', async () => {
    await readyGateway();
    const created = await createRequest(crypto.randomUUID());
    const body = await created.json();
    const invalidated = await request(`/api/v1/demo-verifications/${body.snapshot.verificationId}/invalidate`, {
      method: 'POST', headers: postHeaders(crypto.randomUUID(), undefined, body.grant), body: '{}',
    });
    expect(invalidated.status).toBe(200);
    const destinationHash = await getDemoSmsDestinationHash(env.DEMO_SMS_ENCRYPTION_KEY, organizationId, phone);
    const now = Date.now();
    await env.DB.prepare(`UPDATE demo_verification_phone_limit SET short_window_started_at = ?,
      short_window_count = 3, day_window_started_at = ?, day_window_count = 10 WHERE destination_hash = ?`)
      .bind(now - 15 * 60_000, now, destinationHash).run();
    const overLimit = await createRequest(crypto.randomUUID());
    expect(overLimit.status).toBe(429);
    expect((await overLimit.json()).error.code).toBe('RATE_LIMITED');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
  });
});
