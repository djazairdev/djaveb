import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  acceptSocket,
  activateDevice,
  callDevice,
  cleanupOrganization,
  connectDevice,
  credentialHashFor,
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
  const organizationId = `m21-reports-${crypto.randomUUID()}`;
  const deviceId = `m21-device-${crypto.randomUUID()}`;
  const credentialHash = credentialHashFor(crypto.randomUUID().replace(/-/g, ''));
  organizationIds.push(organizationId);
  await activateDevice(organizationId, deviceId, credentialHash);
  const { coordinator, connection } = await connectDevice(organizationId, deviceId, credentialHash);
  const socket = acceptSocket(connection);
  return { organizationId, deviceId, coordinator, socket };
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

const ackMessage = (overrides = {}) => ({
  type: 'call_ack',
  protocolVersion: 1,
  commandId: 'cmd-1',
  runId: 'run-1',
  leaseId: 'lease-1',
  leaseGeneration: 1,
  sessionGeneration: 1,
  outcome: 'accepted',
  observedState: 'idle',
  ...overrides,
});

const lifecycleMessage = (fromState, toState, overrides = {}) => ({
  type: 'call_lifecycle',
  protocolVersion: 1,
  commandId: 'cmd-1',
  runId: 'run-1',
  leaseId: 'lease-1',
  leaseGeneration: 1,
  sessionGeneration: 1,
  fromState,
  toState,
  observedAt: Date.now(),
  ...overrides,
});

describe('M21.2 call ack and lifecycle on Miniflare Durable Objects', () => {
  it('rejects reports for unknown commands and mismatched scopes without recording', async () => {
    const { coordinator, socket } = await setup();
    await expect(sendAndRead(socket, ackMessage())).resolves.toMatchObject({
      type: 'call_ack_ack', protocolVersion: 1, commandId: 'cmd-1', recorded: false, reason: 'UNKNOWN_COMMAND',
    });
    await expect(sendAndRead(socket, lifecycleMessage('idle', 'dialing'))).resolves.toMatchObject({
      type: 'call_lifecycle_ack', recorded: false, reason: 'UNKNOWN_COMMAND',
    });
    await seedCallCommand(coordinator, seedCommand());
    await expect(sendAndRead(socket, ackMessage({ runId: 'run-2' }))).resolves.toMatchObject({
      recorded: false, reason: 'SCOPE_MISMATCH',
    });
    await expect(sendAndRead(socket, ackMessage({ leaseId: 'lease-2' }))).resolves.toMatchObject({
      recorded: false, reason: 'SCOPE_MISMATCH',
    });
    await expect(sendAndRead(socket, ackMessage({ sessionGeneration: 2 }))).resolves.toMatchObject({
      recorded: false, reason: 'STALE_SESSION',
    });
    await expect(sendAndRead(socket, ackMessage({ leaseGeneration: 2 }))).resolves.toMatchObject({
      recorded: false, reason: 'STALE_LEASE',
    });
    expect(await readCallCommand(coordinator, 'cmd-1')).toMatchObject({ outcome: null, state: 'idle' });
    socket.close();
  });

  it('records the first ack, re-acks duplicates, and keeps the first outcome on conflict', async () => {
    const { coordinator, socket } = await setup();
    await seedCallCommand(coordinator, seedCommand());
    await expect(sendAndRead(socket, ackMessage())).resolves.toMatchObject({
      type: 'call_ack_ack', recorded: true, reason: 'OK',
    });
    await expect(sendAndRead(socket, ackMessage())).resolves.toMatchObject({ recorded: true, reason: 'OK' });
    await expect(sendAndRead(socket, ackMessage({ outcome: 'ambiguous', observedState: 'ambiguous' })))
      .resolves.toMatchObject({ recorded: false, reason: 'CONFLICT' });
    expect(await readCallCommand(coordinator, 'cmd-1')).toMatchObject({
      outcome: 'accepted', observedState: 'idle', rejected: false, terminal: false,
    });
    socket.close();
  });

  it('preserves terminal state on late acks and conflicts late no-action claims', async () => {
    const { coordinator, socket } = await setup();
    await seedCallCommand(coordinator, seedCommand({
      commandId: 'cmd-late-ack', state: 'cleanup_confirmed',
      lastTransition: { fromState: 'ended', toState: 'cleanup_confirmed' },
      history: [{ fromState: 'ended', toState: 'cleanup_confirmed' }],
      terminal: true,
    }));
    await expect(sendAndRead(socket, ackMessage({ commandId: 'cmd-late-ack' })))
      .resolves.toMatchObject({ recorded: true, reason: 'OK' });
    expect(await readCallCommand(coordinator, 'cmd-late-ack')).toMatchObject({
      outcome: 'accepted', state: 'cleanup_confirmed', terminal: true, unknown: false, rejected: false,
    });
    await seedCallCommand(coordinator, seedCommand({
      commandId: 'cmd-late-reject', state: 'dialing',
      lastTransition: { fromState: 'idle', toState: 'dialing' },
      history: [{ fromState: 'idle', toState: 'dialing' }],
    }));
    await expect(sendAndRead(socket, ackMessage({
      commandId: 'cmd-late-reject', outcome: 'rejected_before_action', reasonCode: 'NOT_READY',
    }))).resolves.toMatchObject({ recorded: false, reason: 'CONFLICT' });
    expect(await readCallCommand(coordinator, 'cmd-late-reject')).toMatchObject({
      outcome: null, rejected: false, terminal: false,
    });
    socket.close();
  });

  it('treats rejected-before-action as terminal and refuses later lifecycle as conflict', async () => {
    const { coordinator, socket } = await setup();
    await seedCallCommand(coordinator, seedCommand({ commandId: 'cmd-reject' }));
    await expect(sendAndRead(socket, ackMessage({
      commandId: 'cmd-reject', outcome: 'rejected_before_action', reasonCode: 'NOT_READY',
    }))).resolves.toMatchObject({ recorded: true, reason: 'OK' });
    await expect(sendAndRead(socket, lifecycleMessage('idle', 'dialing', { commandId: 'cmd-reject' })))
      .resolves.toMatchObject({ recorded: false, reason: 'CONFLICT' });
    expect(await readCallCommand(coordinator, 'cmd-reject')).toMatchObject({
      outcome: 'rejected_before_action', rejected: true, terminal: true, state: 'idle',
    });
    socket.close();
  });

  it('walks the frozen happy path and rejects invented transitions', async () => {
    const { coordinator, socket } = await setup();
    await seedCallCommand(coordinator, seedCommand({ commandId: 'cmd-path' }));
    const path = (fromState, toState) => lifecycleMessage(fromState, toState, { commandId: 'cmd-path' });
    await expect(sendAndRead(socket, path('idle', 'answered'))).resolves.toMatchObject({
      recorded: false, reason: 'INVALID_TRANSITION',
    });
    for (const [fromState, toState] of [['idle', 'dialing'], ['dialing', 'ringing'], ['ringing', 'answered']]) {
      await expect(sendAndRead(socket, path(fromState, toState))).resolves.toMatchObject({
        type: 'call_lifecycle_ack', recorded: true, reason: 'OK',
      });
    }
    await expect(sendAndRead(socket, path('answered', 'ended'))).resolves.toMatchObject({
      recorded: false, reason: 'INVALID_TRANSITION',
    });
    await expect(sendAndRead(socket, path('dialing', 'ringing'))).resolves.toMatchObject({
      recorded: true, reason: 'OK',
    });
    expect(await readCallCommand(coordinator, 'cmd-path')).toMatchObject({
      state: 'answered', history: [
        { fromState: 'idle', toState: 'dialing' },
        { fromState: 'dialing', toState: 'ringing' },
        { fromState: 'ringing', toState: 'answered' },
      ],
    });
    for (const [fromState, toState] of [['answered', 'terminating'], ['terminating', 'ended'],
      ['ended', 'cleanup_confirmed']]) {
      await expect(sendAndRead(socket, path(fromState, toState))).resolves.toMatchObject({ recorded: true });
    }
    await expect(sendAndRead(socket, path('idle', 'dialing'))).resolves.toMatchObject({
      recorded: false, reason: 'CONFLICT',
    });
    expect(await readCallCommand(coordinator, 'cmd-path')).toMatchObject({
      state: 'cleanup_confirmed', terminal: true, unknown: false,
    });
    socket.close();
  });

  it('accepts late terminal evidence with an older lease generation', async () => {
    const { coordinator, socket } = await setup();
    await seedCallCommand(coordinator, seedCommand({
      commandId: 'cmd-late', leaseGeneration: 3, state: 'ended',
      lastTransition: { fromState: 'terminating', toState: 'ended' },
      history: [{ fromState: 'terminating', toState: 'ended' }],
    }));
    await expect(sendAndRead(socket, lifecycleMessage('ended', 'cleanup_confirmed', {
      commandId: 'cmd-late', leaseGeneration: 1,
    }))).resolves.toMatchObject({ recorded: true, reason: 'OK' });
    expect(await readCallCommand(coordinator, 'cmd-late')).toMatchObject({
      state: 'cleanup_confirmed', terminal: true,
    });
    socket.close();
  });

  it('quarantines on ambiguous and unconfirmed outcomes until cleanup is confirmed', async () => {
    const { organizationId, deviceId, coordinator, socket } = await setup();
    await seedCallCommand(coordinator, seedCommand({ commandId: 'cmd-quar' }));
    await expect(sendAndRead(socket, ackMessage({
      commandId: 'cmd-quar', outcome: 'ambiguous', observedState: 'ambiguous',
    }))).resolves.toMatchObject({ recorded: true, reason: 'OK' });
    expect(await readCallCommand(coordinator, 'cmd-quar')).toMatchObject({ unknown: true });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      quarantined: true, available: false,
    });
    await expect(sendAndRead(socket, lifecycleMessage('idle', 'ambiguous', { commandId: 'cmd-quar' })))
      .resolves.toMatchObject({ recorded: false, reason: 'INVALID_TRANSITION' });
    await expect(sendAndRead(socket, lifecycleMessage('quarantined', 'cleanup_confirmed', { commandId: 'cmd-quar' })))
      .resolves.toMatchObject({ recorded: true, reason: 'OK' });
    expect(await (await callDevice(organizationId, deviceId, '/call/availability')).json()).toMatchObject({
      quarantined: false,
    });
    socket.close();
  });
});
