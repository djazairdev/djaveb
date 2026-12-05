import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { smsDeviceHeartbeatTimeoutMs } from '../src/durable-objects/device-coordinator-sms.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { allowDemoSmsDestination, createDemoSmsDelivery, getDemoSmsStatus } from '../src/services/demo-sms-delivery-service.ts';

let organizationIds = [];
let smsJobIds = [];
let smsOwnerIds = [];

beforeEach(() => { organizationIds = []; smsJobIds = []; smsOwnerIds = []; });
afterEach(async () => {
  for (const jobId of smsJobIds) await env.DB.prepare('DELETE FROM demo_sms_outbox WHERE id = ?').bind(jobId).run();
  await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
    .bind(Date.now()).run();
  for (const organizationId of organizationIds) {
    await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  }
  for (const ownerId of smsOwnerIds) await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId).run();
});

const callDevice = async (organizationId, deviceId, path, body, credentialHash = 'a'.repeat(64)) => {
  const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
  return coordinator.fetch(new Request(`https://device-coordinator${path}`, {
    method: path === '/presence' || path === '/sms/availability' ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json', 'x-verified-organization': organizationId,
      'x-verified-device': deviceId, 'x-verified-device-credential-hash': credentialHash },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
};

const activateDevice = async (organizationId, deviceId) => {
  organizationIds.push(organizationId);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'A05 Test', `slug-${organizationId}`, Date.now()),
    env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'A05 test device','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, 'a'.repeat(64), Date.now(), Date.now()),
  ]);
};

const sendAndRead = (socket, body) => new Promise((resolve) => {
  socket.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true });
  socket.send(JSON.stringify(body));
});

describe('A05 device coordinator on Miniflare Durable Objects', () => {
  it('rejects a mismatched object scope, reports offline, and refuses offline acquire or renewal', async () => {
    const organizationId = `a05-org-${crypto.randomUUID()}`;
    const deviceId = `a05-device-${crypto.randomUUID()}`;
    organizationIds.push(organizationId);
    await activateDevice(organizationId, deviceId);
    const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
    const mismatched = await coordinator.fetch(new Request('https://device-coordinator/presence', {
      headers: { 'x-verified-organization': organizationId, 'x-verified-device': `${deviceId}-other` },
    }));
    expect(mismatched.status).toBe(403);
    const presence = await callDevice(organizationId, deviceId, '/presence');
    expect(await presence.json()).toMatchObject({ state: 'offline', capabilityStatus: 'unknown' });
    const lease = { leaseId: 'lease-a', runId: 'run-a', expiresAt: Date.now() + 30_000, sessionGeneration: 1 };
    const acquire = await callDevice(organizationId, deviceId, '/lease/acquire', lease);
    expect(acquire.status).toBe(409);
    expect(await acquire.json()).toMatchObject({ status: 'device_offline' });
    const renew = await callDevice(organizationId, deviceId, '/lease/renew', { ...lease, generation: 1 });
    expect(renew.status).toBe(409);
  });

  it('persists revocation and refuses future lease acquisition for the scoped device', async () => {
    const organizationId = `a05-org-${crypto.randomUUID()}`;
    const deviceId = `a05-device-${crypto.randomUUID()}`;
    const revoked = await callDevice(organizationId, deviceId, '/revoke');
    expect(await revoked.json()).toEqual({ status: 'revoked' });
    const presence = await callDevice(organizationId, deviceId, '/presence');
    expect(await presence.json()).toMatchObject({ state: 'revoked', activeConnections: 0 });
    const acquire = await callDevice(organizationId, deviceId, '/lease/acquire', {
      leaseId: 'lease-b', runId: 'run-b', expiresAt: Date.now() + 30_000, sessionGeneration: 1,
    });
    expect(acquire.status).toBe(403);
  });

  it('requires fresh slot-0 Djezzy SMS readiness on the credential-bound websocket', async () => {
    const organizationId = `a05-org-${crypto.randomUUID()}`;
    const deviceId = `a05-device-${crypto.randomUUID()}`;
    await activateDevice(organizationId, deviceId);
    const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
    const headers = { upgrade: 'websocket', 'x-verified-organization': organizationId,
      'x-verified-device': deviceId, 'x-verified-device-credential-hash': 'a'.repeat(64) };
    const firstConnection = await coordinator.fetch(new Request('https://device-coordinator/connect', { headers }));
    expect(firstConnection.status).toBe(101);
    const firstSocket = firstConnection.webSocket;
    firstSocket.accept();
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: false });
    await expect(sendAndRead(firstSocket, { type: 'heartbeat', sequence: 1 })).resolves.toMatchObject({ type: 'heartbeat_ack' });
    await expect(sendAndRead(firstSocket, {
      type: 'sms_readiness', sequence: 1, simSlotIndex: 1, carrierLabel: 'Djezzy',
      sendSmsPermission: 'granted', selectedSubscriptionActive: true,
    })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: false });
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: false });
    const ownerId = `sms-readiness-owner-${crypto.randomUUID()}`;
    smsOwnerIds.push(ownerId);
    await env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'Readiness Test Owner', `${ownerId}@example.test`, Date.now(), Date.now()).run();
    const destination = '+213555010208';
    await allowDemoSmsDestination(env, organizationId, ownerId, destination);
    const job = await createDemoSmsDelivery(env, organizationId, deviceId, {
      destination, code: '123456', idempotencyKey: `readiness-job-${crypto.randomUUID()}`,
    });
    smsJobIds.push(job.status.id);
    await expect(sendAndRead(firstSocket, { type: 'heartbeat', sequence: 2 })).resolves.toMatchObject({
      type: 'heartbeat_ack', sequence: 2,
    });
    await expect(getDemoSmsStatus(env, job.status.id, organizationId, deviceId)).resolves.toMatchObject({ status: 'pending' });
    await expect(sendAndRead(firstSocket, {
      type: 'sms_readiness', sequence: 2, simSlotIndex: 0, carrierLabel: 'Djezzy',
      sendSmsPermission: 'denied', selectedSubscriptionActive: true,
    })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: false });
    await expect(sendAndRead(firstSocket, { type: 'heartbeat', sequence: 3 })).resolves.toMatchObject({
      type: 'heartbeat_ack', sequence: 3,
    });
    await expect(getDemoSmsStatus(env, job.status.id, organizationId, deviceId)).resolves.toMatchObject({ status: 'pending' });
    await expect(sendAndRead(firstSocket, {
      type: 'sms_readiness', sequence: 3, simSlotIndex: 0, carrierLabel: 'Djezzy',
      sendSmsPermission: 'granted', selectedSubscriptionActive: true,
    })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: true });
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: true });
    await runInDurableObject(coordinator, async (_instance, state) => {
      const sessionGeneration = await state.storage.get('socket-generation');
      await state.storage.put('sms-readiness', {
        ready: true,
        sessionGeneration,
        sequence: 3,
        updatedAt: Date.now() - smsDeviceHeartbeatTimeoutMs - 1,
      });
    });
    await expect(sendAndRead(firstSocket, { type: 'heartbeat', sequence: 4 })).resolves.toMatchObject({
      type: 'heartbeat_ack', sequence: 4,
    });
    await expect(getDemoSmsStatus(env, job.status.id, organizationId, deviceId)).resolves.toMatchObject({ status: 'pending' });
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: false });
    await expect(sendAndRead(firstSocket, {
      type: 'sms_readiness', sequence: 4, simSlotIndex: 0, carrierLabel: 'Djezzy',
      sendSmsPermission: 'granted', selectedSubscriptionActive: true,
    })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: true });
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: true });
    await expect(sendAndRead(firstSocket, {
      type: 'call_readiness', protocolVersion: 1, sequence: 1, shizukuReady: true, simReady: true,
      cellularService: true, idleNoActiveCall: true, controllerIdle: true, quarantined: false,
    })).resolves.toMatchObject({ type: 'call_readiness_ack', ready: true });
    const lease = await callDevice(organizationId, deviceId, '/lease/acquire', {
      leaseId: 'lease-current', runId: 'run-current', expiresAt: Date.now() + 30_000, sessionGeneration: 1,
    });
    expect(lease.status).toBe(201);
    expect(await lease.json()).toMatchObject({ status: 'acquired' });
    await env.DB.prepare(`UPDATE device SET credential_hash = ? WHERE organization_id = ? AND id = ?`)
      .bind('b'.repeat(64), organizationId, deviceId).run();
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: false });
    firstSocket.close();
  });

  it('invalidates an open credential-bound session and rejects its lease operations after credential rotation', async () => {
    const organizationId = `a05-org-${crypto.randomUUID()}`;
    const deviceId = `a05-device-${crypto.randomUUID()}`;
    await activateDevice(organizationId, deviceId);
    const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
    const oldHash = 'a'.repeat(64);
    const headers = {
      upgrade: 'websocket',
      'x-verified-organization': organizationId,
      'x-verified-device': deviceId,
      'x-verified-device-credential-hash': oldHash,
    };
    const connection = await coordinator.fetch(new Request('https://device-coordinator/connect', { headers }));
    expect(connection.status).toBe(101);
    connection.webSocket.accept();
    await env.DB.prepare(`UPDATE device SET credential_hash = ? WHERE organization_id = ? AND id = ?`)
      .bind('b'.repeat(64), organizationId, deviceId).run();

    const oldConnection = await coordinator.fetch(new Request('https://device-coordinator/connect', { headers }));
    expect(oldConnection.status).toBe(403);
    const oldLease = await callDevice(organizationId, deviceId, '/lease/acquire', {
      leaseId: 'lease-after-rotation', runId: 'run-after-rotation', expiresAt: Date.now() + 30_000,
      sessionGeneration: 1,
    }, oldHash);
    expect(oldLease.status).toBe(403);
    const staleLease = {
      leaseId: 'lease-after-rotation', runId: 'run-after-rotation',
      expiresAt: Date.now() + 30_000, generation: 1, sessionGeneration: 1,
    };
    expect((await callDevice(organizationId, deviceId, '/lease/renew', staleLease, oldHash)).status).toBe(409);
    expect((await callDevice(organizationId, deviceId, '/lease/release', staleLease, oldHash)).status).toBe(409);

    const invalidated = await coordinator.fetch(new Request('https://device-coordinator/credential-rotated', {
      method: 'POST', headers: { 'x-verified-organization': organizationId, 'x-verified-device': deviceId },
    }));
    expect(await invalidated.json()).toEqual({ status: 'invalidated' });
    const presence = await callDevice(organizationId, deviceId, '/presence');
    expect(await presence.json()).toMatchObject({ state: 'offline', activeConnections: 0 });
    const currentConnection = await coordinator.fetch(new Request('https://device-coordinator/connect', {
      headers: { ...headers, 'x-verified-device-credential-hash': 'b'.repeat(64) },
    }));
    expect(currentConnection.status).toBe(101);
    currentConnection.webSocket.accept();
    currentConnection.webSocket.close();
  });
});
