import { env } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';
const organizationId = 'sms-route-org';
const ownerId = 'sms-route-owner';
const managerId = 'sms-route-manager';
const timestamp = 1_730_000_000_000;

const makeSession = (userId, email) => ({
  user: { id: userId, name: 'SMS Test User', email },
  session: { id: `session-${userId}`, activeOrganizationId: organizationId },
});

const insertIdentity = async (userId, email, role) => {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(userId, 'SMS Test User', email, timestamp, timestamp),
    env.DB.prepare('INSERT OR IGNORE INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'SMS Route Test', organizationId, timestamp),
    env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind(`member-${userId}`, organizationId, userId, role, timestamp),
  ]);
};

const createFixture = () => {
  const sessions = new Map([
    ['owner', makeSession(ownerId, 'owner@example.test')],
    ['manager', makeSession(managerId, 'manager@example.test')],
  ]);
  const app = createApiApp(async (_environment, headers) => {
    const token = headers.get('cookie')?.match(/(?:^|;\s*)test_session=([^;]+)/)?.[1];
    return token ? sessions.get(token) ?? null : null;
  });
  const request = (path, token, init = {}) => {
    const headers = new Headers(init.headers);
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    if (token) headers.set('cookie', `test_session=${token}`);
    headers.set('cf-connecting-ip', '192.0.2.92');
    if (init.method && !['GET', 'HEAD'].includes(init.method)) headers.set('origin', origin);
    return app.request(`${origin}${path}`, { ...init, headers }, env);
  };
  return { request };
};

const sendAndRead = (socket, body) => new Promise((resolve) => {
  socket.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true });
  socket.send(JSON.stringify(body));
});

const enrollInput = (pairingToken) => ({
  pairingToken,
  displayName: 'Managed OPPO',
  model: 'OPPO CPH2203',
  osBuild: 'Android test build',
  appVersion: '0.1.0',
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM auth_rate_limit').run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id IN (?, ?)').bind(ownerId, managerId).run();
  await insertIdentity(ownerId, 'owner@example.test', 'owner');
  await insertIdentity(managerId, 'manager@example.test', 'operations_manager');
});

afterEach(async () => {
  await env.DB.prepare('DELETE FROM auth_rate_limit').run();
  await env.DB.prepare('DELETE FROM demo_sms_delivery_audit WHERE organization_id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM demo_sms_outbox WHERE organization_id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id IN (?, ?)').bind(ownerId, managerId).run();
  await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
    .bind(Date.now()).run();
});

describe('owner-only A16b SMS routes on Miniflare', () => {
  it('uses an owner-issued one-time token to enroll a device without a Better Auth session', async () => {
    const { request } = createFixture();
    const issued = await request('/api/v1/devices/pairing-tokens', 'owner', { method: 'POST', body: '{}' });
    expect(issued.status).toBe(201);
    const pairingToken = (await issued.json()).pairingToken;
    const enrolled = await request('/api/v1/devices/enroll', null, {
      method: 'POST', body: JSON.stringify(enrollInput(pairingToken)),
    });
    expect(enrolled.status).toBe(201);
    expect(await enrolled.json()).toMatchObject({
      device: { displayName: 'Managed OPPO', state: 'paired' },
      deviceToken: expect.stringMatching(/^device_[A-Za-z0-9_-]{48,96}$/),
    });
    const replay = await request('/api/v1/devices/enroll', null, {
      method: 'POST', body: JSON.stringify(enrollInput(pairingToken)),
    });
    expect(replay.status).toBe(409);
  });

  it('denies destination changes, job creation, and reconciliation to an operations manager', async () => {
    const { request } = createFixture();
    const destinationInput = { destination: '+213555010207' };
    const smsInput = { destination: destinationInput.destination, code: '123456', idempotencyKey: 'job-idempotency-key-12345' };
    const destinationDenied = await request('/api/v1/devices/sms-destinations', 'manager', {
      method: 'POST', body: JSON.stringify(destinationInput),
    });
    expect(destinationDenied.status).toBe(403);
    const destinationRemovalDenied = await request(`/api/v1/devices/sms-destinations/${'a'.repeat(64)}`, 'manager', {
      method: 'DELETE',
    });
    expect(destinationRemovalDenied.status).toBe(403);
    const jobDenied = await request('/api/v1/devices/device-not-enrolled/sms-jobs', 'manager', {
      method: 'POST', body: JSON.stringify(smsInput),
    });
    expect(jobDenied.status).toBe(403);
    const reconciliationDenied = await request('/api/v1/devices/device-not-enrolled/sms-jobs/job-not-found/reconcile', 'manager', {
      method: 'POST', body: JSON.stringify({ outcome: 'failed' }),
    });
    expect(reconciliationDenied.status).toBe(403);
  });

  it('allows the owner to manage an SMS destination and fails job creation closed while the gateway is offline', async () => {
    const { request } = createFixture();
    const destination = '+213555010208';
    const allowed = await request('/api/v1/devices/sms-destinations', 'owner', {
      method: 'POST', body: JSON.stringify({ destination }),
    });
    expect(allowed.status).toBe(201);
    const destinationId = (await allowed.json()).destinationId;
    expect(destinationId).toMatch(/^[a-f0-9]{64}$/);
    const revoked = await request(`/api/v1/devices/sms-destinations/${destinationId}`, 'owner', { method: 'DELETE' });
    expect(revoked.status).toBe(200);

    const now = Date.now();
    await env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?, 'sms-offline-route-device', ?, 'Managed device', 'paired', 'unknown', ?, ?)`)
      .bind(organizationId, 'e'.repeat(64), now, now).run();
    const job = await request('/api/v1/devices/sms-offline-route-device/sms-jobs', 'owner', {
      method: 'POST', body: JSON.stringify({ destination, code: '123456', idempotencyKey: 'owner-job-idempotency-12345' }),
    });
    expect(job.status).toBe(409);
    expect((await job.json()).error.code).toBe('DEVICE_OFFLINE');
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM demo_sms_outbox WHERE device_id = ?')
      .bind('sms-offline-route-device').first()).resolves.toEqual({ count: 0 });
  });

  it('returns a matching idempotency replay before checking disconnected gateway readiness', async () => {
    const { request } = createFixture();
    const deviceId = 'sms-replay-device';
    const credentialHash = 'f'.repeat(64);
    const now = Date.now();
    await env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?, ?, ?, 'Managed device', 'paired', 'unknown', ?, ?)`)
      .bind(organizationId, deviceId, credentialHash, now, now).run();
    const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
    const connection = await coordinator.fetch(new Request('https://device-coordinator/connect', {
      headers: { upgrade: 'websocket', 'x-verified-organization': organizationId, 'x-verified-device': deviceId,
        'x-verified-device-credential-hash': credentialHash },
    }));
    expect(connection.status).toBe(101);
    const socket = connection.webSocket;
    socket.accept();
    await expect(sendAndRead(socket, { type: 'heartbeat', sequence: 1 })).resolves.toMatchObject({ type: 'heartbeat_ack' });
    await expect(sendAndRead(socket, {
      type: 'sms_readiness', sequence: 1, simSlotIndex: 0, carrierLabel: 'Djezzy',
      sendSmsPermission: 'granted', selectedSubscriptionActive: true,
    })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: true });
    const destination = '+213555010211';
    const approval = await request('/api/v1/devices/sms-destinations', 'owner', {
      method: 'POST', body: JSON.stringify({ destination }),
    });
    expect(approval.status).toBe(201);
    const requestBody = { destination, code: '889900', idempotencyKey: 'same-request-key-offline-replay' };
    const created = await request(`/api/v1/devices/${deviceId}/sms-jobs`, 'owner', {
      method: 'POST', body: JSON.stringify(requestBody),
    });
    expect(created.status).toBe(201);
    const original = await created.json();
    const closed = new Promise((resolve) => socket.addEventListener('close', resolve, { once: true }));
    socket.close();
    await closed;
    await expect((await coordinator.fetch(new Request('https://device-coordinator/sms/availability', {
      headers: { 'x-verified-organization': organizationId, 'x-verified-device': deviceId },
    })).then((response) => response.json()))).toEqual({ available: false });
    const replay = await request(`/api/v1/devices/${deviceId}/sms-jobs`, 'owner', {
      method: 'POST', body: JSON.stringify(requestBody),
    });
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ id: original.id, status: original.status, replay: true });
  });

  it('reconciles an ambiguous job once and audits the owner action while settling shared budget', async () => {
    const { request } = createFixture();
    const deviceId = 'sms-reconciliation-device';
    const jobId = 'sms-reconciliation-job';
    const now = Date.now();
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO device
        (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
        VALUES (?, ?, ?, 'Managed SMS device', 'paired', 'unknown', ?, ?)`)
        .bind(organizationId, deviceId, 'e'.repeat(64), now, now),
      env.DB.prepare(`INSERT INTO demo_sms_outbox
        (id,organization_id,device_id,destination_hash,request_fingerprint,encrypted_payload,idempotency_key,status,
          reserved_minor,created_at,expires_at,claimed_at,completed_at,result_code)
        VALUES (?,?,?,?,?,NULL,?,'ambiguous',500,?,?,? ,?,'ambiguous')`)
        .bind(jobId, organizationId, deviceId, 'd'.repeat(64), 'f'.repeat(64), 'sms-reconcile-idempotency', now,
          now + 60_000, now, now),
    ]);
    const reconciliation = await request(`/api/v1/devices/${deviceId}/sms-jobs/${jobId}/reconcile`, 'owner', {
      method: 'POST', body: JSON.stringify({ outcome: 'sent' }),
    });
    expect(reconciliation.status).toBe(200);
    expect(await reconciliation.json()).toMatchObject({ id: jobId, status: 'sent', completedAt: expect.any(Number) });
    await expect(env.DB.prepare('SELECT status,encrypted_payload FROM demo_sms_outbox WHERE id = ?')
      .bind(jobId).first()).resolves.toEqual({ status: 'sent', encrypted_payload: null });
    await expect(env.DB.prepare('SELECT reserved_minor,spent_minor FROM call_global_budget WHERE id = \'global\'')
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 500 });
    await expect(env.DB.prepare('SELECT outcome FROM demo_sms_delivery_audit WHERE job_id = ?').bind(jobId).first())
      .resolves.toEqual({ outcome: 'sent' });
    const replay = await request(`/api/v1/devices/${deviceId}/sms-jobs/${jobId}/reconcile`, 'owner', {
      method: 'POST', body: JSON.stringify({ outcome: 'failed' }),
    });
    expect(replay.status).toBe(409);
  });
});
