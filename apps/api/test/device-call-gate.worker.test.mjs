import { env } from 'cloudflare:workers';
import { createCallQuotaRepository } from '@djaveb/db/repositories';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluateDeviceCallDispatch } from '../src/services/device-call-dispatch-gate.ts';
import { reservationInput, seedCallQuotaOrganization } from './call-quota-fixtures.mjs';
import {
  acceptSocket,
  activateDevice,
  callDevice,
  callReadinessMessage,
  cleanupOrganization,
  connectDevice,
  coordinatorFor,
  credentialHashFor,
  resetGlobalBudget,
  seedCallCommand,
  sendAndRead,
} from './device-call-fixtures.mjs';

const organizations = new Set();

afterEach(async () => {
  for (const organizationId of organizations) await cleanupOrganization(organizationId);
  organizations.clear();
  await resetGlobalBudget();
});

const hexSuffix = () => crypto.randomUUID().replace(/-/g, '').slice(0, 8);

describe('M21.2 disabled dispatch gate on Miniflare', () => {
  it('denies offline, unready, and unreserved devices with typed reasons', async () => {
    const organizationId = `m21-gate-${crypto.randomUUID()}`;
    const deviceId = `m21-device-${crypto.randomUUID()}`;
    const credentialHash = credentialHashFor(crypto.randomUUID().replace(/-/g, ''));
    organizations.add(organizationId);
    await activateDevice(organizationId, deviceId, credentialHash);
    const coordinator = coordinatorFor(organizationId, deviceId);
    const evaluate = (runId) => evaluateDeviceCallDispatch({
      database: env.DB, coordinator, organizationId, deviceId, runId,
    });
    await expect(evaluate('run-1')).resolves.toMatchObject({ allowed: false, reason: 'DEVICE_OFFLINE' });
    const { connection } = await connectDevice(organizationId, deviceId, credentialHash);
    const socket = acceptSocket(connection);
    await sendAndRead(socket, { type: 'heartbeat', sequence: 1 });
    await expect(evaluate('run-1')).resolves.toMatchObject({ allowed: false, reason: 'DEVICE_NOT_READY' });
    await sendAndRead(socket, callReadinessMessage(1));
    await expect(evaluate('run-1')).resolves.toMatchObject({ allowed: false, reason: 'QUOTA_RESERVATION_MISSING' });
    await expect(evaluateDeviceCallDispatch({
      database: env.DB,
      coordinator: coordinatorFor(organizationId, `other-${deviceId}`),
      organizationId,
      deviceId,
      runId: 'run-1',
    })).resolves.toMatchObject({ allowed: false, reason: 'DEVICE_OFFLINE' });
    socket.close();
  });

  it('denies a fully gated device only with CALL_DISPATCH_DISABLED and quarantined devices earlier', async () => {
    const suffix = hexSuffix();
    const seeded = await seedCallQuotaOrganization(env.DB, suffix);
    organizations.add(seeded.organizationId);
    const credentialHash = credentialHashFor(suffix);
    const repository = createCallQuotaRepository(env.DB);
    const reserved = await repository.reserveAttempt(reservationInput(seeded));
    expect(reserved.kind).toBe('reserved');
    const { coordinator, connection } = await connectDevice(seeded.organizationId, seeded.deviceId, credentialHash);
    expect(connection.status).toBe(101);
    const socket = acceptSocket(connection);
    await sendAndRead(socket, { type: 'heartbeat', sequence: 1 });
    await sendAndRead(socket, callReadinessMessage(1));
    const lease = await callDevice(seeded.organizationId, seeded.deviceId, '/lease/acquire', {
      leaseId: 'lease-gate', runId: seeded.runId, expiresAt: Date.now() + 30_000, sessionGeneration: 1,
    }, credentialHash);
    expect(lease.status).toBe(201);
    const generation = (await lease.json()).lease.generation;
    const evaluate = () => evaluateDeviceCallDispatch({
      database: env.DB,
      coordinator: coordinatorFor(seeded.organizationId, seeded.deviceId),
      organizationId: seeded.organizationId,
      deviceId: seeded.deviceId,
      runId: seeded.runId,
    });
    await expect(evaluate()).resolves.toMatchObject({ allowed: false, reason: 'CALL_DISPATCH_DISABLED' });
    await seedCallCommand(coordinator, {
      commandId: 'cmd-gate', runId: seeded.runId, command: 'dial', leaseId: 'lease-gate',
      leaseGeneration: generation, sessionGeneration: 1, expiresAt: Date.now() + 30_000,
    });
    await expect(sendAndRead(socket, {
      type: 'call_ack', protocolVersion: 1, commandId: 'cmd-gate', runId: seeded.runId,
      leaseId: 'lease-gate', leaseGeneration: generation, sessionGeneration: 1,
      outcome: 'ambiguous', observedState: 'ambiguous',
    })).resolves.toMatchObject({ recorded: true });
    await expect(evaluate()).resolves.toMatchObject({ allowed: false, reason: 'DEVICE_QUARANTINED' });
    socket.close();
  });
});
