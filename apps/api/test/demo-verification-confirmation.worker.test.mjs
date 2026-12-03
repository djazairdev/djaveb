import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApiApp } from '../src/index.ts';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { decryptDemoSmsPayload } from '../src/services/demo-sms-payload.ts';
import { allowDemoSmsDestination } from '../src/services/demo-sms-delivery-service.ts';
import { createDemoSmsDeliveryRepository } from '@djaveb/db/repositories';

const origin = 'https://localhost:3011';
const organizationId = 'a16a-test-org';
const deviceId = 'a16a-test-device';
const credentialHash = 'a'.repeat(64);
const ownerId = 'a16c-test-owner';
const phone = '+213555010501';
let sequence = 0;
let socket;

const siteverifyFetch = async (_input, init) => Response.json({
  success: new URLSearchParams(init.body).get('response')?.startsWith('valid-') ?? false,
  hostname: 'localhost',
  action: 'demo_phone_verification',
  challenge_ts: new Date().toISOString(),
});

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
  await new Promise((resolve) => {
    socket.addEventListener('message', resolve, { once: true });
    socket.send(JSON.stringify({ type: 'heartbeat', sequence: 1 }));
  });
  await new Promise((resolve) => {
    socket.addEventListener('message', resolve, { once: true });
    socket.send(JSON.stringify({ type: 'sms_readiness', sequence: 1, simSlotIndex: 0,
      carrierLabel: 'Djezzy', sendSmsPermission: 'granted', selectedSubscriptionActive: true }));
  });
};

const createVerification = async (destination = phone, markDelivered = true) => {
  if (destination !== phone) await allowDemoSmsDestination(env, organizationId, ownerId, destination);
  const response = await request('/api/v1/demo-verifications', {
    method: 'POST',
    headers: postHeaders(crypto.randomUUID()),
    body: JSON.stringify({ callType: 'order-confirmation', callLanguage: 'darija', phone: destination, consent: true }),
  });
  expect(response.status).toBe(201);
  const body = await response.json();
  const verificationRow = await env.DB.prepare('SELECT latest_sms_job_id FROM demo_verification WHERE id = ?')
    .bind(body.snapshot.verificationId).first();
  const job = await env.DB.prepare('SELECT id, encrypted_payload FROM demo_sms_outbox WHERE id = ?')
    .bind(verificationRow.latest_sms_job_id).first();
  const payload = await decryptDemoSmsPayload(env.DEMO_SMS_ENCRYPTION_KEY, job.encrypted_payload);
  if (markDelivered) {
    const deliveryRepository = createDemoSmsDeliveryRepository(env.DB);
    const now = Date.now();
    const claimed = await deliveryRepository.claimApproved(job.id, deviceId, organizationId, now);
    expect(claimed).not.toBeNull();
    expect(await deliveryRepository.finish(job.id, organizationId, deviceId, 'sent', now + 1)).toBe(true);
  }
  return { id: body.snapshot.verificationId, grant: body.grant, code: payload.code, smsJobId: job.id };
};

const transitionSmsJob = async (verification, status) => {
  const repository = createDemoSmsDeliveryRepository(env.DB);
  const now = Date.now();
  if (status === 'expired') return repository.expirePending(verification.smsJobId, deviceId, now);
  const claimed = await repository.claimApproved(verification.smsJobId, deviceId, organizationId, now);
  expect(claimed).not.toBeNull();
  if (status === 'claimed') return;
  expect(await repository.finish(verification.smsJobId, organizationId, deviceId, status, now + 1)).toBe(true);
};

const confirm = (verification, code, idempotencyKey = crypto.randomUUID(), version = 1) => request(
  `/api/v1/demo-verifications/${verification.id}/confirm`,
  {
    method: 'POST',
    headers: { ...postHeaders(idempotencyKey), authorization: `Bearer ${verification.grant}` },
    body: JSON.stringify({ expectedChallengeVersion: version, code }),
  },
);

const readAttempts = (verificationId) => env.DB.prepare('SELECT attempts_remaining FROM demo_verification WHERE id = ?')
  .bind(verificationId).first();

beforeEach(async () => {
  sequence = 0;
  await env.DB.batch([
    env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
      .bind(Date.now()),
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
      .bind(ownerId, 'A16c Owner', 'a16c-owner@example.test', now, now),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'A16c Test', organizationId, now),
    env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'A16c Gateway','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, credentialHash, now, now),
  ]);
  await allowDemoSmsDestination(env, organizationId, ownerId, phone);
  await readyGateway();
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

describe('A16c OTP confirmation on Miniflare', () => {
  it('consumes a delivered code once and replays the persisted no-call handoff', async () => {
    const verification = await createVerification();
    const key = crypto.randomUUID();
    const first = await confirm(verification, verification.code, key);
    expect(first.status).toBe(200);
    const snapshot = (await first.json()).snapshot;
    expect(snapshot).toMatchObject({ status: 'verified', callHandoff: {
      status: 'call_unavailable', reasonCode: 'CALL_DISPATCH_DISABLED',
    } });
    const stored = await env.DB.prepare(`SELECT status, verified_at, call_handoff_status,
      call_handoff_reason_code, destination_ciphertext FROM demo_verification WHERE id = ?`)
      .bind(verification.id).first();
    expect(stored).toMatchObject({ status: 'verified', call_handoff_status: 'call_unavailable',
      call_handoff_reason_code: 'CALL_DISPATCH_DISABLED', destination_ciphertext: null });
    expect(stored.verified_at).toEqual(expect.any(Number));
    await expect(readAttempts(verification.id)).resolves.toEqual({ attempts_remaining: 5 });
    const replay = await confirm(verification, verification.code, key);
    expect(replay.status).toBe(200);
    expect((await replay.json()).snapshot).toMatchObject({
      verificationId: snapshot.verificationId,
      status: snapshot.status,
      callHandoff: snapshot.callHandoff,
    });
    const status = await request(`/api/v1/demo-verifications/${verification.id}`, {
      headers: { authorization: `Bearer ${verification.grant}` },
    });
    expect((await status.json()).snapshot.callHandoff).toEqual(snapshot.callHandoff);
    const conflict = await confirm(verification, '999999', key);
    expect(conflict.status).toBe(409);
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_run').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_outbox').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM call_attempt_reservation').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox').first()).resolves.toEqual({ count: 1 });
  });

  it('atomically decrements wrong codes, replays request keys, and exhausts without underflow', async () => {
    const verification = await createVerification();
    const incorrectCode = verification.code === '000000' ? '000001' : '000000';
    const firstKey = crypto.randomUUID();
    const first = await confirm(verification, incorrectCode, firstKey);
    expect((await first.json()).snapshot.challenge.attemptsRemaining).toBe(4);
    const replay = await confirm(verification, incorrectCode, firstKey);
    expect((await replay.json()).snapshot.challenge.attemptsRemaining).toBe(4);
    expect((await confirm(verification, '999999', firstKey)).status).toBe(409);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const response = await confirm(verification, incorrectCode);
      const snapshot = (await response.json()).snapshot;
      expect(response.status).toBe(200);
      expect(snapshot.challenge.attemptsRemaining).toBe(3 - attempt);
    }
    expect((await confirm(verification, incorrectCode)).status).toBe(200);
    await expect(readAttempts(verification.id)).resolves.toEqual({ attempts_remaining: 0 });
    await expect(env.DB.prepare('SELECT status FROM demo_verification WHERE id = ?')
      .bind(verification.id).first()).resolves.toEqual({ status: 'exhausted' });
  });

  it('does not consume attempts for undelivered, stale, expired, invalid grants, or changed bindings', async () => {
    const verification = await createVerification();
    const second = await createVerification('+213555010502');
    const unresolved = await createVerification('+213555010503', false);
    expect((await confirm(unresolved, '000001')).status).toBe(409);
    await expect(readAttempts(unresolved.id)).resolves.toEqual({ attempts_remaining: 5 });
    expect((await confirm(verification, '000001', crypto.randomUUID(), 2)).status).toBe(409);
    const wrongGrant = { ...second, grant: verification.grant };
    expect((await confirm(wrongGrant, second.code)).status).toBe(404);
    await expect(readAttempts(second.id)).resolves.toEqual({ attempts_remaining: 5 });
    let foreignCode = verification.code;
    if (foreignCode === second.code) foreignCode = second.code === '999999' ? '999998' : '999999';
    const changedBinding = await confirm(second, foreignCode);
    expect((await changedBinding.json()).snapshot.status).toBe('awaiting_code');
    await expect(readAttempts(second.id)).resolves.toEqual({ attempts_remaining: 4 });
    await env.DB.prepare('UPDATE demo_verification SET code_expires_at = ? WHERE id = ?')
      .bind(Date.now() - 1, verification.id).run();
    const expiredCode = await confirm(verification, '000001');
    expect((await expiredCode.json()).snapshot.status).toBe('expired');
    await expect(readAttempts(verification.id)).resolves.toEqual({ attempts_remaining: 5 });
    await env.DB.prepare('UPDATE demo_verification SET grant_expires_at = ? WHERE id = ?')
      .bind(Date.now() - 1, second.id).run();
    expect((await confirm(second, second.code)).status).toBe(410);
    await expect(readAttempts(second.id)).resolves.toEqual({ attempts_remaining: 4 });
  });

  it.each(['claimed', 'ambiguous', 'failed', 'expired'])(
    'does not consume attempts for %s SMS delivery', async (status) => {
      const verification = await createVerification(phone, false);
      await transitionSmsJob(verification, status);
      const response = await confirm(verification, verification.code);
      expect(response.status).toBe(409);
      expect((await response.json()).error.code).toBe('GATEWAY_NOT_READY');
      await expect(readAttempts(verification.id)).resolves.toEqual({ attempts_remaining: 5 });
    },
  );

  it('serializes competing correct confirmations to one verified handoff', async () => {
    const verification = await createVerification();
    const [left, right] = await Promise.all([
      confirm(verification, verification.code),
      confirm(verification, verification.code),
    ]);
    expect([left.status, right.status]).toEqual([200, 200]);
    expect((await left.json()).snapshot).toMatchObject({ status: 'verified', callHandoff: { status: 'call_unavailable' } });
    expect((await right.json()).snapshot).toMatchObject({ status: 'verified', callHandoff: { status: 'call_unavailable' } });
    await expect(env.DB.prepare(`SELECT COUNT(*) AS count FROM demo_verification_operation
      WHERE verification_id = ? AND action = 'confirm'`).bind(verification.id).first()).resolves.toEqual({ count: 2 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_run').first()).resolves.toEqual({ count: 0 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM call_attempt_reservation').first()).resolves.toEqual({ count: 0 });
  });
});
