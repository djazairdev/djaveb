import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptSocket,
  activateDevice,
  callDevice,
  callReadinessMessage,
  cleanupOrganization,
  connectDevice,
  credentialHashFor,
  sendAndRead,
} from './device-call-fixtures.mjs';

let organizationIds = [];

beforeEach(() => { organizationIds = []; });
afterEach(async () => {
  for (const organizationId of organizationIds) await cleanupOrganization(organizationId);
});

const setup = async () => {
  const organizationId = `m21-lease-${crypto.randomUUID()}`;
  const deviceId = `m21-device-${crypto.randomUUID()}`;
  const credentialHash = credentialHashFor(crypto.randomUUID().replace(/-/g, ''));
  organizationIds.push(organizationId);
  await activateDevice(organizationId, deviceId, credentialHash);
  return { organizationId, deviceId, credentialHash };
};

const leaseRequest = (overrides = {}) => ({
  leaseId: 'lease-1',
  runId: 'run-1',
  expiresAt: Date.now() + 30_000,
  sessionGeneration: 1,
  ...overrides,
});

const readySocket = async (organizationId, deviceId, credentialHash) => {
  const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
  expect(connection.status).toBe(101);
  const socket = acceptSocket(connection);
  await sendAndRead(socket, { type: 'heartbeat', sequence: 1 });
  await sendAndRead(socket, callReadinessMessage(1));
  return socket;
};

describe('M21.2 fenced session-bound leases on Miniflare Durable Objects', () => {
  it('denies acquire while offline, revoked, or without fresh call readiness', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const offline = await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    expect(offline.status).toBe(409);
    expect(await offline.json()).toMatchObject({ status: 'device_offline' });
    const socket = acceptSocket((await connectDevice(organizationId, deviceId, credentialHash)).connection);
    await sendAndRead(socket, { type: 'heartbeat', sequence: 1 });
    const unready = await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    expect(unready.status).toBe(409);
    expect(await unready.json()).toMatchObject({ status: 'call_readiness_required' });
    await sendAndRead(socket, callReadinessMessage(1, { controllerIdle: false }));
    const stale = await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({ status: 'call_readiness_required' });
    await callDevice(organizationId, deviceId, '/revoke');
    const revoked = await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    expect(revoked.status).toBe(403);
    socket.close();
  });

  it('acquires idempotently, reports busy, and enforces the 60-second ceiling', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const socket = await readySocket(organizationId, deviceId, credentialHash);
    const first = await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    const firstBody = await first.clone().json();
    expect(first.status, JSON.stringify(firstBody)).toBe(201);
    expect(firstBody).toMatchObject({
      status: 'acquired', lease: { leaseId: 'lease-1', runId: 'run-1', generation: 1, sessionGeneration: 1 },
    });
    const replay = await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    expect(replay.status).toBe(200);
    expect(await replay.json()).toMatchObject({ status: 'existing' });
    const busy = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ leaseId: 'lease-2' }), credentialHash);
    expect(busy.status).toBe(409);
    expect(await busy.json()).toMatchObject({ status: 'busy' });
    const ceiling = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ leaseId: 'lease-3', expiresAt: Date.now() + 60_001 }), credentialHash);
    expect(ceiling.status).toBe(400);
    expect(await ceiling.json()).toMatchObject({ error: 'INVALID_LEASE_EXPIRY' });
    const past = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ leaseId: 'lease-4', expiresAt: Date.now() - 1 }), credentialHash);
    expect(past.status).toBe(400);
    const shaped = await callDevice(organizationId, deviceId, '/lease/acquire',
      { leaseId: 'lease-5', runId: 'run-5', expiresAt: Date.now() + 1000 }, credentialHash);
    expect(shaped.status).toBe(400);
    expect(await shaped.json()).toMatchObject({ error: 'INVALID_LEASE' });
    socket.close();
  });

  it('fences acquire, renew, and release to the bound session generation', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const socket = await readySocket(organizationId, deviceId, credentialHash);
    const foreign = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ sessionGeneration: 2 }), credentialHash);
    expect(foreign.status).toBe(409);
    expect(await foreign.json()).toMatchObject({ error: 'LEASE_FENCE_REJECTED' });
    await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    const renew = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 1, expiresAt: Date.now() + 45_000 }), credentialHash);
    expect(renew.status).toBe(200);
    expect(await renew.json()).toMatchObject({ status: 'renewed', generation: 1 });
    const staleRenew = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 1, sessionGeneration: 2, expiresAt: Date.now() + 45_000 }), credentialHash);
    expect(staleRenew.status).toBe(409);
    expect(await staleRenew.json()).toMatchObject({ error: 'LEASE_FENCE_REJECTED' });
    const wrongFence = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 2, expiresAt: Date.now() + 45_000 }), credentialHash);
    expect(wrongFence.status).toBe(409);
    const staleRelease = await callDevice(organizationId, deviceId, '/lease/release',
      leaseRequest({ generation: 1, sessionGeneration: 2 }), credentialHash);
    expect(staleRelease.status).toBe(409);
    const release = await callDevice(organizationId, deviceId, '/lease/release',
      leaseRequest({ generation: 1 }), credentialHash);
    expect(release.status).toBe(200);
    expect(await release.json()).toMatchObject({ status: 'released', generation: 1 });
    const afterRelease = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 1, expiresAt: Date.now() + 45_000 }), credentialHash);
    expect(afterRelease.status).toBe(409);
    socket.close();
  });

  it('prevents an old session from controlling a newer lease after reconnect', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const firstSocket = await readySocket(organizationId, deviceId, credentialHash);
    await callDevice(organizationId, deviceId, '/lease/acquire', leaseRequest(), credentialHash);
    const second = await connectDevice(organizationId, deviceId, credentialHash);
    const secondSocket = acceptSocket(second.connection);
    await sendAndRead(secondSocket, { type: 'heartbeat', sequence: 1 });
    await sendAndRead(secondSocket, callReadinessMessage(1));
    const oldSession = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 1, expiresAt: Date.now() + 45_000 }), credentialHash);
    expect(oldSession.status).toBe(409);
    expect(await oldSession.json()).toMatchObject({ error: 'LEASE_FENCE_REJECTED' });
    const newSessionOldLease = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 1, sessionGeneration: 2, expiresAt: Date.now() + 45_000 }), credentialHash);
    expect(newSessionOldLease.status).toBe(409);
    const takeover = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ sessionGeneration: 2 }), credentialHash);
    expect(takeover.status).toBe(409);
    expect(await takeover.json()).toMatchObject({ status: 'busy' });
    const release = await callDevice(organizationId, deviceId, '/lease/release',
      leaseRequest({ generation: 1 }), credentialHash);
    expect(release.status).toBe(200);
    const fresh = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ leaseId: 'lease-2', runId: 'run-2', sessionGeneration: 2 }), credentialHash);
    expect(fresh.status).toBe(201);
    expect(await fresh.json()).toMatchObject({
      status: 'acquired', lease: { generation: 2, sessionGeneration: 2 },
    });
    firstSocket.close();
    secondSocket.close();
  });

  it('requires reconciliation once a lease lapses without renewal', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const socket = await readySocket(organizationId, deviceId, credentialHash);
    const acquired = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ expiresAt: Date.now() + 1000 }), credentialHash);
    expect(acquired.status).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 1100));
    const renew = await callDevice(organizationId, deviceId, '/lease/renew',
      leaseRequest({ generation: 1, expiresAt: Date.now() + 30_000 }), credentialHash);
    expect(renew.status).toBe(409);
    const reacquire = await callDevice(organizationId, deviceId, '/lease/acquire',
      leaseRequest({ leaseId: 'lease-next', runId: 'run-next' }), credentialHash);
    expect(reacquire.status).toBe(409);
    expect(await reacquire.json()).toMatchObject({ status: 'reconciliation_required' });
    socket.close();
  }, 15000);
});
