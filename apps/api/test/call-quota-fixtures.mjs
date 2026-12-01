import { createWorkflowPersistenceRepository } from '@djaveb/db/repositories';

export const seedCallQuotaOrganization = async (database, suffix, timestamp = 1_730_000_000_000) => {
  const organizationId = `a07-quota-${suffix}`;
  const ownerId = `a07-owner-${suffix}`;
  const deviceId = `a07-device-${suffix}`;
  const runId = `a07-run-${suffix}`;
  const destinationHash = String.fromCharCode(97 + suffix.charCodeAt(0) % 6).repeat(64);
  await database.batch([
    database.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'A07 Owner', `${suffix}@a07.example.test`, timestamp, timestamp),
    database.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'A07 Workspace', `a07-${suffix}`, timestamp),
    database.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind(`a07-member-${suffix}`, organizationId, ownerId, 'owner', timestamp),
    database.prepare('INSERT INTO trial_enrollment (organization_id,enrolled_by,status,created_at,updated_at) VALUES (?,? ,\'enrolled\',?,?)')
      .bind(organizationId, ownerId, timestamp, timestamp),
    database.prepare('INSERT INTO organization_call_quota (organization_id,updated_at) VALUES (?,?)')
      .bind(organizationId, timestamp),
    database.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'A07 test device','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, `${suffix}`.padEnd(64, '0'), timestamp, timestamp),
  ]);
  await createWorkflowPersistenceRepository(database).create({
    organizationId,
    runId,
    snapshot: { runId, workflowId: 'order-confirmation', workflowVersion: 1,
      status: 'created', stateTransitions: ['created'], steps: [] },
    updatedAt: timestamp,
  });
  await database.prepare(`INSERT INTO call_destination_allowlist
    (organization_id,id,destination_hash,destination_last_digits,status,created_by,created_at)
    VALUES (?,?,?,?, 'eligible',?,?)`)
    .bind(organizationId, `a07-destination-${suffix}`, destinationHash, '1234', ownerId, timestamp).run();
  return { organizationId, ownerId, deviceId, runId, destinationHash, timestamp };
};

export const reservationInput = (organization, overrides = {}) => ({
  id: `a07-attempt-${organization.organizationId.slice(-1)}`,
  organizationId: organization.organizationId,
  actorUserId: organization.ownerId,
  deviceId: organization.deviceId,
  runId: organization.runId,
  idempotencyKey: `a07-idempotency-${organization.organizationId.slice(-1)}`,
  destinationHash: organization.destinationHash,
  reservedMinor: 1000,
  now: organization.timestamp + 100,
  ...overrides,
});
