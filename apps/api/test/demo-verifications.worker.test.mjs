import { env } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allowDemoSmsDestination } from '../src/services/demo-sms-delivery-service.ts';

const origin = 'https://localhost:3011';
const organizationId = 'a16a-test-org';
const deviceId = 'a16a-test-device';
const credentialHash = 'a'.repeat(64);
const ownerId = 'a16a-test-owner';
const phone = '+213555010401';
let sequence = 0;
let socket;

const sendAndRead = (connection, message) => new Promise((resolve) => {
  connection.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true });
  connection.send(JSON.stringify(message));
});

const siteverifyFetch = async (_input, init) => {
  const token = new URLSearchParams(init.body).get('response');
  return Response.json({
    success: token?.startsWith('valid-'),
    hostname: 'localhost',
    action: 'demo_phone_verification',
    challenge_ts: new Date().toISOString(),
  });
};

const request = (path, init = {}) => {
  const headers = new Headers(init.headers);
  headers.set('cf-connecting-ip', `198.51.100.${(++sequence % 200) + 1}`);
  if (init.method && init.method !== 'GET') headers.set('origin', origin);
  return createApiApp(undefined, siteverifyFetch).request(`${origin}${path}`, { ...init, headers }, env);
};

const postHeaders = (idempotencyKey, token = `valid-${crypto.randomUUID()}`) => ({
  'content-type': 'application/json',
  'cf-turnstile-response': token,
  'idempotency-key': idempotencyKey,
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
  const availability = await coordinator.fetch(new Request('https://device-coordinator/sms/availability', {
    headers: { 'x-verified-organization': organizationId, 'x-verified-device': deviceId },
  }));
  expect(await availability.json()).toEqual({ available: true });
};

const createRequest = (destination, idempotencyKey) => request('/api/v1/demo-verifications', {
  method: 'POST',
  headers: postHeaders(idempotencyKey),
  body: JSON.stringify({
    callType: 'order-confirmation', callLanguage: 'darija', phone: destination, consent: true,
  }),
});

beforeEach(async () => {
  sequence = 0;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM demo_verification_operation'),
    env.DB.prepare('DELETE FROM demo_verification'),
    env.DB.prepare('DELETE FROM demo_sms_outbox'),
    env.DB.prepare('DELETE FROM demo_verification_phone_limit'),
    env.DB.prepare('DELETE FROM turnstile_replay'),
    env.DB.prepare('DELETE FROM auth_rate_limit'),
    env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId),
  ]);
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'A16a Owner', 'a16a-owner@example.test', now, now),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'A16a Test', organizationId, now),
    env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'A16a Gateway','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, credentialHash, now, now),
  ]);
  await allowDemoSmsDestination(env, organizationId, ownerId, phone);
});

afterEach(async () => {
  socket?.close();
  socket = undefined;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM demo_verification_operation'),
    env.DB.prepare('DELETE FROM demo_verification'),
    env.DB.prepare('DELETE FROM demo_sms_outbox'),
    env.DB.prepare('DELETE FROM demo_verification_phone_limit'),
    env.DB.prepare('DELETE FROM demo_sms_destination_audit WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM demo_sms_destination_allowlist WHERE organization_id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM turnstile_replay'),
    env.DB.prepare('DELETE FROM auth_rate_limit'),
    env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId),
    env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId),
    env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
      .bind(Date.now()),
  ]);
});

describe('A16a public demo verification admission on Miniflare', () => {
  it('exposes the public Turnstile action and fails closed on invalid tokens without a reservation', async () => {
    const config = await request('/api/v1/demo-verification-config');
    expect(config.status).toBe(200);
    expect(config.headers.get('cache-control')).toBe('no-store');
    expect(await config.json()).toEqual({ siteKey: 'test-only-site-key', action: 'demo_phone_verification' });

    const invalid = await request('/api/v1/demo-verifications', {
      method: 'POST',
      headers: postHeaders(crypto.randomUUID(), 'invalid-token'),
      body: JSON.stringify({ callType: 'order-confirmation', callLanguage: 'darija', phone, consent: true }),
    });
    expect(invalid.status).toBe(400);
    expect((await invalid.json()).error.code).toBe('TURNSTILE_INVALID');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 0 });

    const noConsent = await request('/api/v1/demo-verifications', {
      method: 'POST',
      headers: postHeaders(crypto.randomUUID()),
      body: JSON.stringify({ callType: 'order-confirmation', callLanguage: 'darija', phone, consent: false }),
    });
    expect(noConsent.status).toBe(400);
    expect((await noConsent.json()).error.code).toBe('INVALID_INPUT');
  });

  it('rejects unallowlisted and offline destinations before creating SMS spend', async () => {
    await readyGateway();
    const notAllowed = await createRequest('+213555010402', crypto.randomUUID());
    expect(notAllowed.status).toBe(403);

    const offlineDestination = '+213555010403';
    await allowDemoSmsDestination(env, organizationId, ownerId, offlineDestination);
    socket.close();
    socket = undefined;
    const offline = await createRequest(offlineDestination, crypto.randomUUID());
    expect(offline.status).toBe(409);
    expect((await offline.json()).error.code).toBe('GATEWAY_NOT_READY');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 0 });
  });

  it('atomically admits one allowlisted request, replays idempotently, and never enqueues a call', async () => {
    await readyGateway();
    const idempotencyKey = crypto.randomUUID();
    const first = await createRequest(phone, idempotencyKey);
    expect(first.status).toBe(201);
    const firstBody = await first.json();
    expect(firstBody.snapshot.status).toBe('pending_delivery');
    expect(firstBody.grant).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const replay = await request('/api/v1/demo-verifications', {
      method: 'POST', headers: postHeaders(idempotencyKey),
      body: JSON.stringify({ callType: 'order-confirmation', callLanguage: 'darija', phone, consent: true }),
    });
    expect(replay.status).toBe(200);
    const replayBody = await replay.json();
    expect(replayBody.grant).toBe(firstBody.grant);
    expect(replayBody.snapshot.verificationId).toBe(firstBody.snapshot.verificationId);
    expect(replayBody.snapshot.status).toBe(firstBody.snapshot.status);

    await env.DB.prepare('UPDATE demo_verification_operation SET expires_at = ? WHERE verification_id = ?')
      .bind(Date.now() - 1, firstBody.snapshot.verificationId).run();
    const operationCountBeforeStatus = await env.DB.prepare('SELECT COUNT(*) AS count FROM demo_verification_operation WHERE verification_id = ?')
      .bind(firstBody.snapshot.verificationId).first();

    const status = await request(`/api/v1/demo-verifications/${firstBody.snapshot.verificationId}`, {
      headers: { authorization: `Bearer ${firstBody.grant}` },
    });
    expect(status.status).toBe(200);
    const operationCountAfterStatus = await env.DB.prepare('SELECT COUNT(*) AS count FROM demo_verification_operation WHERE verification_id = ?')
      .bind(firstBody.snapshot.verificationId).first();
    expect(operationCountAfterStatus).toEqual(operationCountBeforeStatus);
    const unauthorized = await request(`/api/v1/demo-verifications/${firstBody.snapshot.verificationId}`, {
      headers: { authorization: `Bearer ${'x'.repeat(43)}` },
    });
    expect(unauthorized.status).toBe(404);
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare("SELECT reserved_minor FROM call_global_budget WHERE id = 'global'").first())
      .resolves.toEqual({ reserved_minor: 500 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_run').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM call_attempt_reservation').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT consent, consent_version, call_type, call_language, attempts_remaining FROM demo_verification').first())
      .resolves.toMatchObject({ consent: 1, consent_version: 'demo-call-consent-v1', call_type: 'order-confirmation', call_language: 'darija', attempts_remaining: 5 });

    const confirmation = await request(`/api/v1/demo-verifications/${firstBody.snapshot.verificationId}/confirm`, {
      method: 'POST',
      headers: { authorization: `Bearer ${firstBody.grant}`, 'content-type': 'application/json' },
      body: JSON.stringify({ expectedChallengeVersion: 1, code: '123456' }),
    });
    expect(confirmation.status).toBe(400);
    expect((await confirmation.json()).error.code).toBe('INVALID_INPUT');
    await expect(env.DB.prepare('SELECT attempts_remaining FROM demo_verification WHERE id = ?')
      .bind(firstBody.snapshot.verificationId).first()).resolves.toEqual({ attempts_remaining: 5 });

    const cooldown = await request(`/api/v1/demo-verifications/${firstBody.snapshot.verificationId}/resend`, {
      method: 'POST',
      headers: { ...postHeaders(crypto.randomUUID()), authorization: `Bearer ${firstBody.grant}` },
      body: JSON.stringify({ expectedChallengeVersion: 1 }),
    });
    expect(cooldown.status).toBe(429);
    expect((await cooldown.json()).error.code).toBe('RESEND_COOLDOWN');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });

    const invalidated = await request(`/api/v1/demo-verifications/${firstBody.snapshot.verificationId}/invalidate`, {
      method: 'POST',
      headers: { ...postHeaders(crypto.randomUUID()), authorization: `Bearer ${firstBody.grant}` },
      body: '[]',
    });
    expect(invalidated.status).toBe(400);
    const acceptedInvalidation = await request(`/api/v1/demo-verifications/${firstBody.snapshot.verificationId}/invalidate`, {
      method: 'POST',
      headers: { ...postHeaders(crypto.randomUUID()), authorization: `Bearer ${firstBody.grant}` },
      body: '{}',
    });
    expect(acceptedInvalidation.status).toBe(200);
    expect((await acceptedInvalidation.json()).snapshot.status).toBe('invalidated');
    await expect(env.DB.prepare('SELECT destination_ciphertext FROM demo_verification WHERE id = ?')
      .bind(firstBody.snapshot.verificationId).first()).resolves.toEqual({ destination_ciphertext: null });
    await expect(env.DB.prepare("SELECT reserved_minor FROM call_global_budget WHERE id = 'global'").first())
      .resolves.toEqual({ reserved_minor: 0 });
  });

  it('allows only one active verification for a destination under concurrent requests', async () => {
    await readyGateway();
    const results = await Promise.all([
      createRequest(phone, crypto.randomUUID()),
      createRequest(phone, crypto.randomUUID()),
    ]);
    expect(results.map((response) => response.status).sort()).toEqual([201, 409]);
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare("SELECT reserved_minor FROM call_global_budget WHERE id = 'global'").first())
      .resolves.toEqual({ reserved_minor: 500 });
  });

  it('replays concurrent creates that share the same idempotency key', async () => {
    await readyGateway();
    const idempotencyKey = crypto.randomUUID();
    const responses = await Promise.all([
      createRequest(phone, idempotencyKey),
      createRequest(phone, idempotencyKey),
    ]);
    expect(responses.map((response) => response.status).sort()).toEqual([200, 201]);
    const bodies = await Promise.all(responses.map((response) => response.json()));
    expect(bodies[0].grant).toBe(bodies[1].grant);
    expect(bodies[0].snapshot.verificationId).toBe(bodies[1].snapshot.verificationId);
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare("SELECT reserved_minor FROM call_global_budget WHERE id = 'global'").first())
      .resolves.toEqual({ reserved_minor: 500 });
  });

  it('caps per-phone admissions to three SMS sends per rolling fifteen minutes', async () => {
    await readyGateway();
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const created = await createRequest(phone, crypto.randomUUID());
      expect(created.status).toBe(201);
      const body = await created.json();
      const invalidated = await request(`/api/v1/demo-verifications/${body.snapshot.verificationId}/invalidate`, {
        method: 'POST',
        headers: { ...postHeaders(crypto.randomUUID()), authorization: `Bearer ${body.grant}` },
        body: '{}',
      });
      expect(invalidated.status).toBe(200);
    }
    const overLimit = await createRequest(phone, crypto.randomUUID());
    expect(overLimit.status).toBe(429);
    expect((await overLimit.json()).error.code).toBe('RATE_LIMITED');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 3 });
    await expect(env.DB.prepare("SELECT reserved_minor FROM call_global_budget WHERE id = 'global'").first())
      .resolves.toEqual({ reserved_minor: 0 });
  });
});
