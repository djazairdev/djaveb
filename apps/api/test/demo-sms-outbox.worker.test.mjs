import { env } from 'cloudflare:workers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDemoSmsDeliveryRepository } from '@djaveb/db/repositories';
import { claimNextSmsCommand } from '../src/durable-objects/device-coordinator-sms.ts';
import {
  allowDemoSmsDestination,
  claimDemoSmsCommand,
  createDemoSmsDelivery,
  getDemoSmsStatus,
  revokeDemoSmsDestination,
  recordDemoSmsReceipt,
} from '../src/services/demo-sms-delivery-service.ts';

const ids = new Set();
const organizations = new Set();
const testOrganizationId = 'demo-sms-repository-test-org';

beforeEach(async () => {
  const now = Date.now();
  await env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
    .bind(testOrganizationId, 'SMS Repository Test', testOrganizationId, now).run();
  await createSmsDevice(testOrganizationId, 'paired-device-1');
});

afterEach(async () => {
  for (const id of ids) {
    await env.DB.prepare('DELETE FROM demo_sms_outbox WHERE id = ?').bind(id).run();
  }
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

describe('A16b SMS outbox using Miniflare D1', () => {
  it('reserves the shared DZD budget once and releases a provably unclaimed expired job', async () => {
    const repository = createDemoSmsDeliveryRepository(env.DB);
    const input = createJob('sms-unclaimed-expired', 'sms-key-unclaimed-expired');
    ids.add(input.id);
    await repository.create(input);
    expect(await repository.get(input.id)).toMatchObject({ status: 'pending', reserved_minor: 500 });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 500, spent_minor: 0 });
    await repository.expire(input.expires_at + 1);
    expect(await repository.get(input.id)).toMatchObject({ status: 'expired', result_code: 'expired' });
    expect(await env.DB.prepare('SELECT encrypted_payload FROM demo_sms_outbox WHERE id = ?').bind(input.id).first())
      .toEqual({ encrypted_payload: null });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 0 });
  });

  it('retains a claimed timeout reservation until a late device receipt reconciles it', async () => {
    const repository = createDemoSmsDeliveryRepository(env.DB);
    const input = createJob('sms-claimed-timeout', 'sms-key-claimed-timeout');
    ids.add(input.id);
    await repository.create(input);
    expect(await repository.claim(input.id, input.device_id, input.created_at + 1)).toMatchObject({ status: 'claimed' });
    await repository.expire(input.expires_at + 1);
    expect(await repository.get(input.id)).toMatchObject({ status: 'ambiguous' });
    expect(await env.DB.prepare('SELECT encrypted_payload FROM demo_sms_outbox WHERE id = ?').bind(input.id).first())
      .toEqual({ encrypted_payload: null });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 500, spent_minor: 0 });
    await expect(repository.finish(input.id, testOrganizationId, 'another-device', 'sent', input.expires_at + 2)).resolves.toBe(false);
    await expect(repository.finish(input.id, testOrganizationId, input.device_id, 'sent', input.expires_at + 3)).resolves.toBe(true);
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 500 });
  });

  it('claims each job once, sends only decrypted transient data, clears ciphertext, and settles success once', async () => {
    const { id: organizationId, ownerId } = await createSmsOrganization();
    const destination = '+213555010203';
    await createSmsDevice(organizationId, 'paired-device-once');
    await allowDemoSmsDestination(env, organizationId, ownerId, destination);
    const created = await createDemoSmsDelivery(env, organizationId, 'paired-device-once', {
      destination,
      code: '123456',
      idempotencyKey: 'demo-sms-idempotency-once',
    });
    ids.add(created.status.id);
    expect(created.status.status).toBe('pending');
    const raw = await env.DB.prepare('SELECT * FROM demo_sms_outbox WHERE id = ?').bind(created.status.id).first();
    expect(raw.encrypted_payload).not.toContain(destination);
    expect(raw.encrypted_payload).not.toContain('123456');
    expect(raw.destination_hash).not.toContain(destination);
    const command = await claimDemoSmsCommand(env, organizationId, created.status.id, 'paired-device-once');
    expect(command).toMatchObject({ type: 'sms_send', jobId: created.status.id, destination, code: '123456' });
    await expect(claimDemoSmsCommand(env, organizationId, created.status.id, 'paired-device-once')).resolves.toBeNull();
    await expect(env.DB.prepare('SELECT encrypted_payload,status FROM demo_sms_outbox WHERE id = ?')
      .bind(created.status.id).first()).resolves.toEqual({ encrypted_payload: null, status: 'claimed' });
    await expect(recordDemoSmsReceipt(env, created.status.id, organizationId, 'other-device', 'sent')).resolves.toBe(false);
    await expect(recordDemoSmsReceipt(env, created.status.id, organizationId, 'paired-device-once', 'sent')).resolves.toBe(true);
    await expect(recordDemoSmsReceipt(env, created.status.id, organizationId, 'paired-device-once', 'sent')).resolves.toBe(false);
    await expect(getDemoSmsStatus(env, created.status.id, organizationId, 'paired-device-once')).resolves.toMatchObject({ status: 'sent' });
    await expect(env.DB.prepare('SELECT encrypted_payload FROM demo_sms_outbox WHERE id = ?')
      .bind(created.status.id).first()).resolves.toEqual({ encrypted_payload: null });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 500 });
    const replay = await createDemoSmsDelivery(env, organizationId, 'paired-device-once', {
      destination,
      code: '123456',
      idempotencyKey: 'demo-sms-idempotency-once',
    });
    expect(replay).toMatchObject({ isReplay: true, status: { id: created.status.id, status: 'sent' } });
  });

  it('rejects an unapproved destination and denies a private status read across devices', async () => {
    const { id: organizationId } = await createSmsOrganization();
    await expect(createDemoSmsDelivery(env, organizationId, 'paired-device-guard', {
      destination: '+213555010204',
      code: '654321',
      idempotencyKey: 'demo-sms-idempotency-guard',
    })).rejects.toThrow('DEMO_SMS_DESTINATION_NOT_ELIGIBLE');
    const repository = createDemoSmsDeliveryRepository(env.DB);
    const input = createJob('sms-private-status', 'sms-key-private-status');
    ids.add(input.id);
    await repository.create(input);
    await expect(getDemoSmsStatus(env, input.id, testOrganizationId, 'another-device')).resolves.toBeNull();
  });

  it('keeps duplicate device identifiers tenant-scoped for status reads and queue claims', async () => {
    const first = await createSmsOrganization();
    const second = await createSmsOrganization();
    const deviceId = `shared-device-${crypto.randomUUID()}`;
    await createSmsDevice(first.id, deviceId);
    await createSmsDevice(second.id, deviceId);
    const firstDestination = '+213555010210';
    const secondDestination = '+213555010212';
    await allowDemoSmsDestination(env, first.id, first.ownerId, firstDestination);
    await allowDemoSmsDestination(env, second.id, second.ownerId, secondDestination);
    const firstJob = await createDemoSmsDelivery(env, first.id, deviceId, {
      destination: firstDestination, code: '334455', idempotencyKey: `tenant-status-a-${crypto.randomUUID()}`,
    });
    const secondJob = await createDemoSmsDelivery(env, second.id, deviceId, {
      destination: secondDestination, code: '556677', idempotencyKey: `tenant-status-b-${crypto.randomUUID()}`,
    });
    ids.add(firstJob.status.id);
    ids.add(secondJob.status.id);
    await expect(getDemoSmsStatus(env, firstJob.status.id, second.id, deviceId)).resolves.toBeNull();
    await expect(claimNextSmsCommand(env, second.id, deviceId)).resolves.toMatchObject({
      type: 'sms_send', jobId: secondJob.status.id, destination: secondDestination, code: '556677',
    });
    await expect(claimNextSmsCommand(env, first.id, deviceId)).resolves.toMatchObject({
      type: 'sms_send', jobId: firstJob.status.id, destination: firstDestination, code: '334455',
    });
    await expect(getDemoSmsStatus(env, firstJob.status.id, first.id, deviceId)).resolves.toMatchObject({ status: 'claimed' });
    await expect(getDemoSmsStatus(env, secondJob.status.id, second.id, deviceId)).resolves.toMatchObject({ status: 'claimed' });
  });

  it('expires an unclaimed job if its owner-approved destination is revoked before dispatch', async () => {
    const { id: organizationId, ownerId } = await createSmsOrganization();
    const deviceId = 'paired-device-revoked-destination';
    const destination = '+213555010206';
    await createSmsDevice(organizationId, deviceId);
    const allowed = await allowDemoSmsDestination(env, organizationId, ownerId, destination);
    const created = await createDemoSmsDelivery(env, organizationId, deviceId, {
      destination,
      code: '445566',
      idempotencyKey: 'demo-sms-idempotency-revoked-destination',
    });
    ids.add(created.status.id);
    expect(await revokeDemoSmsDestination(env, organizationId, allowed.destinationId, ownerId)).toBe(true);
    await expect(claimDemoSmsCommand(env, organizationId, created.status.id, deviceId)).resolves.toBeNull();
    await expect(getDemoSmsStatus(env, created.status.id, organizationId, deviceId)).resolves.toMatchObject({ status: 'expired' });
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 0 });
  });

  it('releases a confirmed failed callback without charging the shared budget', async () => {
    const { id: organizationId, ownerId } = await createSmsOrganization();
    const destination = '+213555010205';
    await createSmsDevice(organizationId, 'paired-device-failed');
    await allowDemoSmsDestination(env, organizationId, ownerId, destination);
    const created = await createDemoSmsDelivery(env, organizationId, 'paired-device-failed', {
      destination,
      code: '112233',
      idempotencyKey: 'demo-sms-idempotency-failed',
    });
    ids.add(created.status.id);
    await expect(claimDemoSmsCommand(env, organizationId, created.status.id, 'paired-device-failed')).resolves.toMatchObject({
      type: 'sms_send', jobId: created.status.id,
    });
    await expect(recordDemoSmsReceipt(env, created.status.id, organizationId, 'paired-device-failed', 'failed')).resolves.toBe(true);
    await expect(env.DB.prepare(`SELECT reserved_minor, spent_minor FROM call_global_budget WHERE id = 'global'`)
      .first()).resolves.toEqual({ reserved_minor: 0, spent_minor: 0 });
    await expect(env.DB.prepare('SELECT encrypted_payload,status FROM demo_sms_outbox WHERE id = ?')
      .bind(created.status.id).first()).resolves.toEqual({ encrypted_payload: null, status: 'failed' });
  });


});
