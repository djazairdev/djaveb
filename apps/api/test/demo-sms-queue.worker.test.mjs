import { env } from 'cloudflare:workers';
import { createExecutionContext, createMessageBatch, getQueueResult } from 'cloudflare:test';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoSmsDeliveryRepository } from '@djaveb/db/repositories';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { handleQueueBatch } from '../src/index.ts';
import { allowDemoSmsDestination, createDemoSmsDelivery, getDemoSmsStatus } from '../src/services/demo-sms-delivery-service.ts';
import { ApiQueueMessageSchema } from '../src/queue-contract.ts';
import { processDemoSmsQueueMessage } from '../src/services/workflow-queue-service.ts';

const ids = new Set();
const organizations = new Set();
const testOrganizationId = 'demo-sms-queue-test-org';

beforeEach(async () => {
  const now = Date.now();
  await env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
    .bind(testOrganizationId, 'SMS Queue Test', testOrganizationId, now).run();
});

afterEach(async () => {
  for (const id of ids) await env.DB.prepare('DELETE FROM demo_sms_outbox WHERE id = ?').bind(id).run();
  ids.clear();
  for (const id of organizations) {
    await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(id).run();
    await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(`owner-${id}`).run();
  }
  organizations.clear();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(testOrganizationId).run();
  await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ? WHERE id = 'global'`)
    .bind(Date.now()).run();
});

const createSmsOrganization = async () => {
  const id = `demo-sms-org-${crypto.randomUUID()}`;
  const ownerId = `owner-${id}`;
  const now = Date.now();
  organizations.add(id);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'SMS Test Owner', `${id}@example.test`, now, now),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(id, 'SMS Test Workspace', id, now),
  ]);
  return { id, ownerId };
};

const createSmsDevice = async (organizationId, deviceId) => {
  const now = Date.now();
  const credentialHash = await hash(`${organizationId}:${deviceId}`);
  await env.DB.prepare(`INSERT INTO device
    (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
    VALUES (?,?,?,'SMS test device','paired','unknown',?,?)`)
    .bind(organizationId, deviceId, credentialHash, now, now).run();
  return credentialHash;
};

const hash = async (value) => {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

const sendAndRead = (socket, body) => new Promise((resolve) => {
  socket.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true });
  socket.send(JSON.stringify(body));
});

const createJob = (id, idempotencyKey, now = Date.now()) => ({
  id,
  organization_id: testOrganizationId,
  device_id: 'paired-device-1',
  destination_hash: 'a'.repeat(64),
  request_fingerprint: 'b'.repeat(64),
  encrypted_payload: 'encrypted-test-payload',
  idempotency_key: idempotencyKey,
  reserved_minor: 500,
  created_at: now,
  expires_at: now + 30_000,
});

describe('SMS Queue dispatch on Miniflare', () => {
  it('uses a dedicated SMS Queue message contract, separate from call-job dispatch', async () => {
    expect(ApiQueueMessageSchema.parse({ type: 'demo_sms_dispatch', jobId: 'sms-opaque-id' }))
      .toEqual({ type: 'demo_sms_dispatch', jobId: 'sms-opaque-id' });
    expect(ApiQueueMessageSchema.parse({ outboxId: 'workflow-opaque-id' })).toEqual({ outboxId: 'workflow-opaque-id' });
    expect(ApiQueueMessageSchema.safeParse({ type: 'demo_sms_dispatch', jobId: 'sms-opaque-id', code: '123456' }).success)
      .toBe(false);
    expect(ApiQueueMessageSchema.safeParse({ jobId: 'sms-opaque-id' }).success).toBe(false);
  });

  it('retries an opaque Queue dispatch while its paired gateway is offline without claiming the job', async () => {
    const { id: organizationId } = await createSmsOrganization();
    const deviceId = `sms-offline-device-${crypto.randomUUID()}`;
    const now = Date.now();
    await env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'SMS offline test device','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, 'c'.repeat(64), now, now).run();
    const repository = createDemoSmsDeliveryRepository(env.DB);
    const input = createJob('sms-queue-offline', `sms-queue-idempotency-${crypto.randomUUID()}`, now);
    input.organization_id = organizationId;
    input.device_id = deviceId;
    ids.add(input.id);
    await repository.create(input);
    await expect(processDemoSmsQueueMessage(env, env.CALL_JOBS_QUEUE_NAME, {
      type: 'demo_sms_dispatch', jobId: input.id,
    }, now + 1)).resolves.toBe('invalid');
    await expect(processDemoSmsQueueMessage(env, env.DEMO_SMS_QUEUE_NAME, {
      type: 'demo_sms_dispatch', jobId: input.id,
    }, now + 1)).resolves.toBe('retry');
    await expect(repository.get(input.id)).resolves.toMatchObject({ status: 'pending', encrypted_payload: 'encrypted-test-payload' });
    await repository.claim(input.id, deviceId, now + 2);
    await expect(processDemoSmsQueueMessage(env, env.DEMO_SMS_QUEUE_NAME, {
      type: 'demo_sms_dispatch', jobId: input.id,
    }, now + 3)).resolves.toBe('duplicate');
  });

  it('delivers an opaque Queue job through the authenticated coordinator and settles its WebSocket receipt', async () => {
    const { id: organizationId, ownerId } = await createSmsOrganization();
    const deviceId = `sms-e2e-device-${crypto.randomUUID()}`;
    const credentialHash = await createSmsDevice(organizationId, deviceId);
    const destination = '+213555010209';
    await allowDemoSmsDestination(env, organizationId, ownerId, destination);
    const created = await createDemoSmsDelivery(env, organizationId, deviceId, {
      destination,
      code: '998877',
      idempotencyKey: `demo-sms-e2e-${crypto.randomUUID()}`,
    });
    ids.add(created.status.id);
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
    const commandPromise = new Promise((resolve) => {
      socket.addEventListener('message', (event) => resolve(JSON.parse(event.data)), { once: true });
    });
    const batch = createMessageBatch(env.DEMO_SMS_QUEUE_NAME, [{
      id: `queue-sms-${crypto.randomUUID()}`,
      timestamp: Date.now(),
      attempts: 1,
      body: { type: 'demo_sms_dispatch', jobId: created.status.id },
    }]);
    const executionContext = createExecutionContext();
    await handleQueueBatch(batch, env);
    const queueResult = await getQueueResult(batch, executionContext);
    expect(queueResult.explicitAcks).toHaveLength(1);
    await expect(commandPromise).resolves.toEqual({
      type: 'sms_send', jobId: created.status.id, expiresAt: created.status.expiresAt, destination, code: '998877',
    });
    await expect(sendAndRead(socket, { type: 'sms_receipt', jobId: created.status.id, result: 'sent' }))
      .resolves.toMatchObject({ type: 'sms_receipt_ack', jobId: created.status.id, accepted: true });
    await expect(getDemoSmsStatus(env, created.status.id, organizationId, deviceId)).resolves.toMatchObject({ status: 'sent' });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 500 });
    socket.close();
  });

  it('rejects a reservation that exceeds the shared budget cap', async () => {
    const repository = createDemoSmsDeliveryRepository(env.DB);
    const input = createJob('sms-budget-denied', 'sms-key-budget-denied');
    ids.add(input.id);
    await env.DB.prepare(`UPDATE call_global_budget SET spent_minor = 99_501 WHERE id = 'global'`).run();
    await expect(repository.create(input)).rejects.toThrow('DEMO_SMS_BUDGET_EXHAUSTED');
    expect(await repository.get(input.id)).toBeNull();
  });

  it('allows an exact-cap reservation and serializes concurrent reservations across devices', async () => {
    const repository = createDemoSmsDeliveryRepository(env.DB);
    const first = createJob('sms-concurrent-cap-first', `sms-cap-first-${crypto.randomUUID()}`);
    const second = createJob('sms-concurrent-cap-second', `sms-cap-second-${crypto.randomUUID()}`);
    first.device_id = 'paired-device-cap-first';
    second.device_id = 'paired-device-cap-second';
    await createSmsDevice(testOrganizationId, first.device_id);
    await createSmsDevice(testOrganizationId, second.device_id);
    ids.add(first.id);
    ids.add(second.id);
    await env.DB.prepare(`UPDATE call_global_budget SET spent_minor = 99_500 WHERE id = 'global'`).run();
    const attempts = await Promise.allSettled([repository.create(first), repository.create(second)]);
    expect(attempts.filter((attempt) => attempt.status === 'fulfilled')).toHaveLength(1);
    expect(attempts.filter((attempt) => attempt.status === 'rejected')).toHaveLength(1);
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 500, spent_minor: 99_500 });
    await expect(env.DB.prepare(`SELECT COUNT(*) AS count FROM demo_sms_outbox WHERE id IN (?, ?)`)
      .bind(first.id, second.id).first()).resolves.toEqual({ count: 1 });
  });
});
