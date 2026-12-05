import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptSocket,
  activateDevice,
  callDevice,
  callReadinessMessage,
  cleanupOrganization,
  connectDevice,
  credentialHashFor,
  expectSocketClose,
  sendAndRead,
} from './device-call-fixtures.mjs';

let organizationIds = [];

beforeEach(() => { organizationIds = []; });
afterEach(async () => {
  for (const organizationId of organizationIds) await cleanupOrganization(organizationId);
});

const setup = async () => {
  const organizationId = `m21-ready-${crypto.randomUUID()}`;
  const deviceId = `m21-device-${crypto.randomUUID()}`;
  const credentialHash = credentialHashFor(crypto.randomUUID().replace(/-/g, ''));
  organizationIds.push(organizationId);
  await activateDevice(organizationId, deviceId, credentialHash);
  return { organizationId, deviceId, credentialHash };
};

describe('M21.2 call readiness on Miniflare Durable Objects', () => {
  it('acks fresh readiness and reports call availability with the bound session', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
    expect(connection.status).toBe(101);
    const socket = acceptSocket(connection);
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: false, presenceFresh: false, ready: false, quarantined: false, lease: null,
    });
    await expect(sendAndRead(socket, { type: 'heartbeat', sequence: 1 })).resolves.toMatchObject({
      type: 'heartbeat_ack', sequence: 1,
    });
    await expect(sendAndRead(socket, callReadinessMessage(1))).resolves.toMatchObject({
      type: 'call_readiness_ack', protocolVersion: 1, sequence: 1, ready: true,
    });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: true, presenceFresh: true, ready: true, quarantined: false, sessionGeneration: 1, lease: null,
    });
    socket.close();
  });

  it('marks any false dial-path gate not ready and keeps the device unavailable', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
    const socket = acceptSocket(connection);
    const gates = ['shizukuReady', 'simReady', 'cellularService', 'idleNoActiveCall', 'controllerIdle'];
    let sequence = 0;
    for (const gate of gates) {
      sequence += 1;
      await expect(sendAndRead(socket, callReadinessMessage(sequence, { [gate]: false })))
        .resolves.toMatchObject({ type: 'call_readiness_ack', ready: false });
    }
    sequence += 1;
    await expect(sendAndRead(socket, callReadinessMessage(sequence, { quarantined: true })))
      .resolves.toMatchObject({ type: 'call_readiness_ack', ready: false });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: false, ready: false,
    });
    sequence += 1;
    await expect(sendAndRead(socket, callReadinessMessage(sequence))).resolves.toMatchObject({ ready: true });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: true, ready: true,
    });
    socket.close();
  });

  it('closes stale or replayed readiness sequences and restarts them on reconnect', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const first = await connectDevice(organizationId, deviceId, credentialHash);
    const firstSocket = acceptSocket(first.connection);
    await expect(sendAndRead(firstSocket, callReadinessMessage(4))).resolves.toMatchObject({ ready: true });
    await expect(expectSocketClose(firstSocket, callReadinessMessage(4))).resolves.toMatchObject({ code: 1008 });
    const second = await connectDevice(organizationId, deviceId, credentialHash);
    const secondSocket = acceptSocket(second.connection);
    await expect(sendAndRead(secondSocket, callReadinessMessage(1))).resolves.toMatchObject({
      type: 'call_readiness_ack', sequence: 1, ready: true,
    });
    await expect(expectSocketClose(secondSocket, callReadinessMessage(1))).resolves.toMatchObject({ code: 1008 });
  });

  it('closes version-mismatched, unknown, malformed, and oversize frames', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const first = await connectDevice(organizationId, deviceId, credentialHash);
    const versioned = acceptSocket(first.connection);
    await expect(expectSocketClose(versioned, callReadinessMessage(1, { protocolVersion: 2 })))
      .resolves.toMatchObject({ code: 1008 });
    const second = await connectDevice(organizationId, deviceId, credentialHash);
    const unknown = acceptSocket(second.connection);
    await expect(expectSocketClose(unknown, { type: 'call_takeoff', protocolVersion: 1 })).resolves
      .toMatchObject({ code: 1008 });
    const third = await connectDevice(organizationId, deviceId, credentialHash);
    const malformed = acceptSocket(third.connection);
    await expect(expectSocketClose(malformed, '{not json')).resolves.toMatchObject({ code: 1008 });
    const fourth = await connectDevice(organizationId, deviceId, credentialHash);
    const oversize = acceptSocket(fourth.connection);
    await expect(expectSocketClose(oversize, JSON.stringify(callReadinessMessage(1)).padEnd(513, ' ')))
      .resolves.toMatchObject({ code: 1009 });
  });

  it('closes call messages once the device credential stops being current', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
    const socket = acceptSocket(connection);
    await expect(sendAndRead(socket, callReadinessMessage(1))).resolves.toMatchObject({ ready: true });
    await env.DB.prepare('UPDATE device SET credential_hash = ? WHERE organization_id = ? AND id = ?')
      .bind(credentialHashFor('d02'), organizationId, deviceId).run();
    await expect(expectSocketClose(socket, callReadinessMessage(2))).resolves.toMatchObject({ code: 1008 });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: false,
    });
  });

  it('keeps SMS readiness independent from call readiness on the same socket', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
    const socket = acceptSocket(connection);
    await expect(sendAndRead(socket, {
      type: 'sms_readiness', sequence: 1, simSlotIndex: 0, carrierLabel: 'Djezzy',
      sendSmsPermission: 'granted', selectedSubscriptionActive: true,
    })).resolves.toMatchObject({ type: 'sms_readiness_ack', ready: true });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: false, ready: false,
    });
    await expect(sendAndRead(socket, callReadinessMessage(1))).resolves.toMatchObject({ ready: true });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      available: true, ready: true,
    });
    expect(await (await callDevice(organizationId, deviceId, '/sms/availability')).json()).toEqual({ available: true });
    socket.close();
  });
});
