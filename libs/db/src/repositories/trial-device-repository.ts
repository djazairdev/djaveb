import { createId } from '@djaveb/core';

type TrialEnrollmentRow = { organization_id: string; enrolled_by: string; created_at: number };
type DeviceRow = {
  id: string;
  display_name: string;
  model: string | null;
  os_build: string | null;
  app_version: string | null;
  state: string;
  paired_at: number;
  last_seen_at: number | null;
  revoked_at: number | null;
};

type DeviceIdentityRow = { organization_id: string; id: string; state: string; revoked_at: number | null };

export interface StoredTrialEnrollment {
  organizationId: string;
  enrolledBy: string;
  createdAt: number;
}

export interface StoredDeviceSummary {
  id: string;
  displayName: string;
  model: string | null;
  osBuild: string | null;
  appVersion: string | null;
  state: string;
  capabilityStatus: 'unknown';
  pairedAt: number;
  lastSeenAt: number | null;
  revokedAt: number | null;
}

const mapTrialEnrollment = (row: TrialEnrollmentRow): StoredTrialEnrollment => ({
  organizationId: row.organization_id,
  enrolledBy: row.enrolled_by,
  createdAt: row.created_at,
});

const mapDevice = (row: DeviceRow): StoredDeviceSummary => ({
  id: row.id,
  displayName: row.display_name,
  model: row.model,
  osBuild: row.os_build,
  appVersion: row.app_version,
  state: row.state,
  capabilityStatus: 'unknown',
  pairedAt: row.paired_at,
  lastSeenAt: row.last_seen_at,
  revokedAt: row.revoked_at,
});

const selectTrial = async (database: D1Database, organizationId: string): Promise<StoredTrialEnrollment | null> => {
  const row = await database.prepare(`SELECT organization_id, enrolled_by, created_at
    FROM trial_enrollment WHERE organization_id = ?`).bind(organizationId).first<TrialEnrollmentRow>();
  return row === null ? null : mapTrialEnrollment(row);
};

const selectDevice = async (database: D1Database, organizationId: string, deviceId: string): Promise<StoredDeviceSummary | null> => {
  const row = await database.prepare(`SELECT id, display_name, model, os_build, app_version, state,
      paired_at, last_seen_at, revoked_at
    FROM device WHERE organization_id = ? AND id = ?`).bind(organizationId, deviceId).first<DeviceRow>();
  return row === null ? null : mapDevice(row);
};

export interface TrialEnrollmentInput {
  organizationId: string;
  actorUserId: string;
  now: number;
}

export interface DevicePairingTokenInput {
  tokenHash: string;
  organizationId: string;
  actorUserId: string;
  expiresAt: number;
  now: number;
}

export type DevicePairingTokenCreateResult =
  | { kind: 'created'; expiresAt: number }
  | { kind: 'existing'; expiresAt: number }
  | { kind: 'conflict' };

export interface DeviceEnrollmentInput {
  pairingTokenHash: string;
  credentialHash: string;
  organizationId: string;
  deviceId: string;
  displayName: string;
  model: string | null;
  osBuild: string | null;
  appVersion: string | null;
  actorUserId: string;
  now: number;
}

export const createTrialDeviceRepository = (database: D1Database) => ({
  enrollTrial: async (input: TrialEnrollmentInput): Promise<StoredTrialEnrollment> => {
    const auditId = createId('audit');
    await database.batch([
      database.prepare(`INSERT INTO trial_enrollment
        (organization_id, enrolled_by, status, created_at, updated_at)
        VALUES (?, ?, 'enrolled', ?, ?)
        ON CONFLICT(organization_id) DO NOTHING`)
        .bind(input.organizationId, input.actorUserId, input.now, input.now),
      database.prepare(`INSERT INTO audit_event
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, 'trial.enrolled', ?, '{"allowance":"unavailable"}', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, input.organizationId, input.now),
      database.prepare(`INSERT INTO organization_call_quota (organization_id, updated_at)
        SELECT organization_id, ? FROM trial_enrollment WHERE organization_id = ?
        ON CONFLICT(organization_id) DO NOTHING`)
        .bind(input.now, input.organizationId),
    ]);
    const enrollment = await selectTrial(database, input.organizationId);
    if (enrollment === null) throw new Error('Trial enrollment was not persisted.');
    return enrollment;
  },

  getTrial: (organizationId: string): Promise<StoredTrialEnrollment | null> => selectTrial(database, organizationId),

  createPairingToken: async (input: DevicePairingTokenInput): Promise<DevicePairingTokenCreateResult> => {
    const auditId = createId('audit');
    const results = await database.batch([
      database.prepare(`INSERT OR IGNORE INTO device_pairing_token
        (token_hash, organization_id, issued_by, expires_at, consumed_at, created_at)
        VALUES (?, ?, ?, ?, NULL, ?)`)
        .bind(input.tokenHash, input.organizationId, input.actorUserId, input.expiresAt, input.now),
      database.prepare(`INSERT INTO audit_event
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, 'device.pairing_token_issued', 'pairing-token', '{"tokenHash":"redacted"}', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, input.now),
    ]);
    const inserted = results[0]?.meta.changes === 1;
    if (inserted && results[1]?.meta.changes !== 1) throw new Error('Pairing-token issuance audit was not persisted.');
    if (inserted) return { kind: 'created', expiresAt: input.expiresAt };
    const existing = await database.prepare(`SELECT organization_id, issued_by, expires_at, consumed_at
      FROM device_pairing_token WHERE token_hash = ?`).bind(input.tokenHash).first<{
        organization_id: string;
        issued_by: string;
        expires_at: number;
        consumed_at: number | null;
      }>();
    if (existing !== null && existing.organization_id === input.organizationId &&
        existing.issued_by === input.actorUserId && existing.consumed_at === null && existing.expires_at > input.now) {
      return { kind: 'existing', expiresAt: existing.expires_at };
    }
    return { kind: 'conflict' };
  },

  enrollDevice: async (input: DeviceEnrollmentInput): Promise<StoredDeviceSummary | null> => {
    const auditId = createId('audit');
    const results = await database.batch([
      database.prepare(`UPDATE device_pairing_token SET consumed_at = ?
        WHERE token_hash = ? AND organization_id = ? AND consumed_at IS NULL AND expires_at > ?`)
        .bind(input.now, input.pairingTokenHash, input.organizationId, input.now),
      database.prepare(`INSERT INTO device
        (organization_id, id, credential_hash, display_name, model, os_build, app_version,
          state, capability_status, paired_at, last_seen_at, revoked_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, 'paired', 'unknown', ?, NULL, NULL, ? WHERE changes() = 1`)
        .bind(input.organizationId, input.deviceId, input.credentialHash, input.displayName,
          input.model, input.osBuild, input.appVersion, input.now, input.now),
      database.prepare(`INSERT INTO audit_event
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, 'device.enrolled', ?, '{"capabilityStatus":"unknown"}', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, input.deviceId, input.now),
    ]);
    if (results[0]?.meta.changes !== 1) return null;
    if (results[1]?.meta.changes !== 1 || results[2]?.meta.changes !== 1) {
      throw new Error('Device enrollment transaction did not persist all records.');
    }
    return selectDevice(database, input.organizationId, input.deviceId);
  },

  enrollDeviceFromPairingToken: async (input: Omit<DeviceEnrollmentInput, 'organizationId' | 'actorUserId'>): Promise<{
    device: StoredDeviceSummary;
    organizationId: string;
    actorUserId: string;
  } | null> => {
    const auditId = createId('audit');
    const results = await database.batch([
      database.prepare(`UPDATE device_pairing_token SET consumed_at = ?
        WHERE token_hash = ? AND consumed_at IS NULL AND expires_at > ?`)
        .bind(input.now, input.pairingTokenHash, input.now),
      database.prepare(`INSERT INTO device
        (organization_id, id, credential_hash, display_name, model, os_build, app_version,
          state, capability_status, paired_at, last_seen_at, revoked_at, updated_at)
        SELECT organization_id, ?, ?, ?, ?, ?, ?, 'paired', 'unknown', ?, NULL, NULL, ?
        FROM device_pairing_token WHERE token_hash = ? AND consumed_at = ? AND changes() = 1`)
        .bind(input.deviceId, input.credentialHash, input.displayName, input.model, input.osBuild,
          input.appVersion, input.now, input.now, input.pairingTokenHash, input.now),
      database.prepare(`INSERT INTO audit_event
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, device.organization_id, pairing.issued_by, 'device.enrolled', device.id,
          '{"capabilityStatus":"unknown"}', ?
        FROM device JOIN device_pairing_token AS pairing ON pairing.organization_id = device.organization_id
        WHERE device.id = ? AND pairing.token_hash = ? AND pairing.consumed_at = ? AND changes() = 1`)
        .bind(auditId, input.now, input.deviceId, input.pairingTokenHash, input.now),
    ]);
    if (results[0]?.meta.changes !== 1) return null;
    if (results[1]?.meta.changes !== 1 || results[2]?.meta.changes !== 1) {
      throw new Error('Device enrollment transaction did not persist all records.');
    }
    const pairing = await database.prepare(`SELECT organization_id, issued_by FROM device_pairing_token
      WHERE token_hash = ? AND consumed_at = ?`).bind(input.pairingTokenHash, input.now)
      .first<{ organization_id: string; issued_by: string }>();
    if (pairing === null) throw new Error('Consumed pairing token was not persisted.');
    const device = await selectDevice(database, pairing.organization_id, input.deviceId);
    if (device === null) throw new Error('Device enrollment was not persisted.');
    return { device, organizationId: pairing.organization_id, actorUserId: pairing.issued_by };
  },

  listDevices: async (organizationId: string): Promise<StoredDeviceSummary[]> => {
    const rows = await database.prepare(`SELECT id, display_name, model, os_build, app_version, state,
        paired_at, last_seen_at, revoked_at
      FROM device WHERE organization_id = ? ORDER BY paired_at DESC, id DESC LIMIT 100`)
      .bind(organizationId).all<DeviceRow>();
    return rows.results.map(mapDevice);
  },

  getDevice: (organizationId: string, deviceId: string): Promise<StoredDeviceSummary | null> =>
    selectDevice(database, organizationId, deviceId),

  findActiveDeviceByCredentialHash: async (credentialHash: string): Promise<{
    organizationId: string;
    deviceId: string;
    state: string;
  } | null> => {
    const row = await database.prepare(`SELECT organization_id, id, state, revoked_at FROM device
      WHERE credential_hash = ?`).bind(credentialHash).first<DeviceIdentityRow>();
    if (row === null || row.revoked_at !== null || row.state === 'revoked') return null;
    return { organizationId: row.organization_id, deviceId: row.id, state: row.state };
  },

  isCurrentDeviceCredential: async (organizationId: string, deviceId: string, credentialHash: string): Promise<boolean> => {
    const row = await database.prepare(`SELECT credential_hash, state, revoked_at FROM device
      WHERE organization_id = ? AND id = ?`).bind(organizationId, deviceId)
      .first<{ credential_hash: string; state: string; revoked_at: number | null }>();
    return row !== null && row.credential_hash === credentialHash && row.state !== 'revoked' && row.revoked_at === null;
  },

  rotateDeviceCredential: async (
    organizationId: string,
    deviceId: string,
    credentialHash: string,
    actorUserId: string,
    now: number,
  ): Promise<boolean> => {
    const auditId = createId('audit');
    const results = await database.batch([
      database.prepare(`UPDATE device SET credential_hash = ?, updated_at = ?
        WHERE organization_id = ? AND id = ? AND state <> 'revoked' AND revoked_at IS NULL`)
        .bind(credentialHash, now, organizationId, deviceId),
      database.prepare(`INSERT INTO audit_event
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, 'device.token_rotated', ?, '{"credential":"rotated"}', ? WHERE changes() = 1`)
        .bind(auditId, organizationId, actorUserId, deviceId, now),
    ]);
    return results[0]?.meta.changes === 1 && results[1]?.meta.changes === 1;
  },

  revokeDevice: async (
    organizationId: string,
    deviceId: string,
    actorUserId: string,
    now: number,
  ): Promise<'revoked' | 'already_revoked' | 'not_found'> => {
    const auditId = createId('audit');
    const results = await database.batch([
      database.prepare(`UPDATE device SET state = 'revoked', revoked_at = ?, updated_at = ?
        WHERE organization_id = ? AND id = ? AND state <> 'revoked' AND revoked_at IS NULL`)
        .bind(now, now, organizationId, deviceId),
      database.prepare(`INSERT INTO audit_event
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, 'device.revoked', ?, '{}', ? WHERE changes() = 1`)
        .bind(auditId, organizationId, actorUserId, deviceId, now),
    ]);
    if (results[0]?.meta.changes === 1 && results[1]?.meta.changes === 1) return 'revoked';
    const device = await selectDevice(database, organizationId, deviceId);
    return device === null ? 'not_found' : 'already_revoked';
  },
});

export type TrialDeviceRepository = ReturnType<typeof createTrialDeviceRepository>;
