import { env } from 'cloudflare:workers';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

let organizationIds = [];

beforeEach(() => { organizationIds = []; });
afterEach(async () => {
  for (const organizationId of organizationIds) {
    await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  }
});

const callDevice = async (organizationId, deviceId, path, body, credentialHash = 'a'.repeat(64)) => {
  const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));
  return coordinator.fetch(new Request(`https://device-coordinator${path}`, {
    method: path === '/presence' ? 'GET' : 'POST',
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
    const lease = { leaseId: 'lease-a', runId: 'run-a', expiresAt: Date.now() + 30_000 };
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
      leaseId: 'lease-b', runId: 'run-b', expiresAt: Date.now() + 30_000,
    });
    expect(acquire.status).toBe(403);
  });

  it('accepts a scoped websocket handshake and keeps lease acquisition denied until a server heartbeat is observed', async () => {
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
    const lease = await callDevice(organizationId, deviceId, '/lease/acquire', {
      leaseId: 'lease-current', runId: 'run-current', expiresAt: Date.now() + 30_000,
    });
    expect(lease.status).toBe(409);
    expect(await lease.json()).toMatchObject({ status: 'device_offline' });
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
    }, oldHash);
    expect(oldLease.status).toBe(403);
    const staleLease = {
      leaseId: 'lease-after-rotation', runId: 'run-after-rotation',
      expiresAt: Date.now() + 30_000, generation: 1,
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
