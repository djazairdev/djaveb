import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptSocket,
  activateDevice,
  callDevice,
  callReadinessMessage,
  cleanupOrganization,
  connectDevice,
  credentialHashFor,
  expectNoMessage,
  readCallCommand,
  seedCallCommand,
  sendAndRead,
} from './device-call-fixtures.mjs';

let organizationIds = [];

beforeEach(() => { organizationIds = []; });
afterEach(async () => {
  for (const organizationId of organizationIds) await cleanupOrganization(organizationId);
});

const setup = async () => {
  const organizationId = `m21-recovery-${crypto.randomUUID()}`;
  const deviceId = `m21-device-${crypto.randomUUID()}`;
  const credentialHash = credentialHashFor(crypto.randomUUID().replace(/-/g, ''));
  organizationIds.push(organizationId);
  await activateDevice(organizationId, deviceId, credentialHash);
  return { organizationId, deviceId, credentialHash };
};

const seedCommand = (overrides = {}) => ({
  commandId: 'cmd-1',
  runId: 'run-1',
  command: 'dial',
  leaseId: 'lease-1',
  leaseGeneration: 1,
  sessionGeneration: 1,
  expiresAt: Date.now() + 30_000,
  ...overrides,
});

describe('M21.4 fail-closed recovery on Miniflare Durable Objects', () => {
  it('marks stale in-flight commands unknown on reconnect and never resumes them', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const first = await connectDevice(organizationId, deviceId, credentialHash);
    acceptSocket(first.connection);
    await seedCallCommand(first.coordinator, seedCommand());
    await seedCallCommand(first.coordinator, seedCommand({
      commandId: 'cmd-terminal', state: 'cleanup_confirmed',
      lastTransition: { fromState: 'ended', toState: 'cleanup_confirmed' },
      history: [{ fromState: 'ended', toState: 'cleanup_confirmed' }],
      outcome: 'accepted', observedState: 'ended', terminal: true,
    }));
    const second = await connectDevice(organizationId, deviceId, credentialHash);
    const secondSocket = acceptSocket(second.connection);
    expect(await readCallCommand(second.coordinator, 'cmd-1')).toMatchObject({
      unknown: true, terminal: false, outcome: null, state: 'idle', history: [],
    });
    expect(await readCallCommand(second.coordinator, 'cmd-terminal')).toMatchObject({
      unknown: false, terminal: true, state: 'cleanup_confirmed',
    });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      quarantined: true, available: false,
    });
    await expect(expectNoMessage(secondSocket)).resolves.toBe(true);
    secondSocket.close();
  });

  it('accepts late terminal evidence on the new session and clears quarantine', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const first = await connectDevice(organizationId, deviceId, credentialHash);
    acceptSocket(first.connection);
    await seedCallCommand(first.coordinator, seedCommand({ leaseGeneration: 2 }));
    const second = await connectDevice(organizationId, deviceId, credentialHash);
    const secondSocket = acceptSocket(second.connection);
    await expect(sendAndRead(secondSocket, {
      type: 'call_lifecycle', protocolVersion: 1, commandId: 'cmd-1', runId: 'run-1',
      leaseId: 'lease-1', leaseGeneration: 1, sessionGeneration: 2,
      fromState: 'quarantined', toState: 'cleanup_confirmed', observedAt: Date.now(),
    })).resolves.toMatchObject({ type: 'call_lifecycle_ack', recorded: true, reason: 'OK' });
    expect(await readCallCommand(second.coordinator, 'cmd-1')).toMatchObject({
      state: 'cleanup_confirmed', terminal: true, unknown: false,
    });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      quarantined: false,
    });
    secondSocket.close();
  });

  it('clears quarantine on positive no-action evidence after reconnect', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const first = await connectDevice(organizationId, deviceId, credentialHash);
    acceptSocket(first.connection);
    await seedCallCommand(first.coordinator, seedCommand());
    const second = await connectDevice(organizationId, deviceId, credentialHash);
    const secondSocket = acceptSocket(second.connection);
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      quarantined: true,
    });
    await expect(sendAndRead(secondSocket, {
      type: 'call_ack', protocolVersion: 1, commandId: 'cmd-1', runId: 'run-1',
      leaseId: 'lease-1', leaseGeneration: 1, sessionGeneration: 2,
      outcome: 'rejected_before_action', reasonCode: 'EXPIRED', observedState: 'idle',
    })).resolves.toMatchObject({ type: 'call_ack_ack', recorded: true, reason: 'OK' });
    expect(await readCallCommand(second.coordinator, 'cmd-1')).toMatchObject({
      outcome: 'rejected_before_action', rejected: true, terminal: true, unknown: false,
    });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      quarantined: false,
    });
    secondSocket.close();
  });

  it('marks in-flight commands unknown and quarantines on rotation and revocation', async () => {
    const rotated = await setup();
    const firstRotated = await connectDevice(rotated.organizationId, rotated.deviceId, rotated.credentialHash);
    acceptSocket(firstRotated.connection);
    await seedCallCommand(firstRotated.coordinator, seedCommand());
    await callDevice(rotated.organizationId, rotated.deviceId, '/credential-rotated');
    expect(await readCallCommand(firstRotated.coordinator, 'cmd-1')).toMatchObject({ unknown: true });
    expect(await (await callDevice(rotated.organizationId, rotated.deviceId, '/call/availability')).json())
      .toMatchObject({ quarantined: true, available: false });

    const revoked = await setup();
    const firstRevoked = await connectDevice(revoked.organizationId, revoked.deviceId, revoked.credentialHash);
    acceptSocket(firstRevoked.connection);
    await seedCallCommand(firstRevoked.coordinator, seedCommand());
    await callDevice(revoked.organizationId, revoked.deviceId, '/revoke');
    expect(await readCallCommand(firstRevoked.coordinator, 'cmd-1')).toMatchObject({ unknown: true });
    expect(await (await callDevice(revoked.organizationId, revoked.deviceId, '/call/availability')).json())
      .toMatchObject({ quarantined: true, available: false });
  });

  it('renews past half the TTL so one missed renewal never loses the lease', async () => {
    const { organizationId, deviceId, credentialHash } = await setup();
    const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
    const socket = acceptSocket(connection);
    await sendAndRead(socket, { type: 'heartbeat', sequence: 1 });
    await sendAndRead(socket, callReadinessMessage(1));
    const acquired = await callDevice(organizationId, deviceId, '/lease/acquire', {
      leaseId: 'lease-renew', runId: 'run-renew', expiresAt: Date.now() + 6000, sessionGeneration: 1,
    }, credentialHash);
    expect(acquired.status).toBe(201);
    await new Promise((resolve) => setTimeout(resolve, 3100));
    const renewed = await callDevice(organizationId, deviceId, '/lease/renew', {
      leaseId: 'lease-renew', runId: 'run-renew', generation: 1,
      expiresAt: Date.now() + 6000, sessionGeneration: 1,
    }, credentialHash);
    expect(renewed.status).toBe(200);
    expect(await renewed.json()).toMatchObject({ status: 'renewed', generation: 1 });
    const released = await callDevice(organizationId, deviceId, '/lease/release', {
      leaseId: 'lease-renew', runId: 'run-renew', generation: 1,
      expiresAt: Date.now() + 6000, sessionGeneration: 1,
    }, credentialHash);
    expect(released.status).toBe(200);
    socket.close();
  }, 15000);
});
