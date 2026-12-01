import { createId } from '@djaveb/core';

type DestinationRow = {
  id: string;
  destination_last_digits: string;
  status: 'pending_review' | 'eligible' | 'revoked';
  created_at: number;
};

export const createCallQuotaDestinationRepository = (database: D1Database) => ({
  addDestination: async (input: {
    organizationId: string;
    id: string;
    destinationHash: string;
    lastDigits: string;
    actorUserId: string;
    now: number;
  }): Promise<'created' | 'duplicate'> => {
    const auditId = createId('audit');
    try {
      const result = await database.batch([
        database.prepare(`INSERT INTO call_destination_allowlist
          (organization_id, id, destination_hash, destination_last_digits, status, created_by, created_at)
          VALUES (?, ?, ?, ?, 'pending_review', ?, ?)
          ON CONFLICT(organization_id, destination_hash) DO NOTHING`)
          .bind(input.organizationId, input.id, input.destinationHash, input.lastDigits, input.actorUserId, input.now),
        database.prepare(`INSERT INTO call_quota_audit
          (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
          SELECT ?, ?, ?, 'destination.added', ?, '{}', ? WHERE changes() = 1`)
          .bind(auditId, input.organizationId, input.actorUserId, input.id, input.now),
      ]);
      return result[0].meta.changes > 0 ? 'created' : 'duplicate';
    } catch (error) {
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) return 'duplicate';
      throw error;
    }
  },

  listDestinations: async (organizationId: string) => {
    const result = await database.prepare(`SELECT id, destination_last_digits, status, created_at
      FROM call_destination_allowlist WHERE organization_id = ? ORDER BY created_at, id`)
      .bind(organizationId).all<DestinationRow>();
    return result.results.map((row) => ({
      id: row.id,
      maskedDestination: `+****${row.destination_last_digits}`,
      status: row.status,
      createdAt: row.created_at,
    }));
  },

  removeDestination: async (input: {
    organizationId: string;
    destinationId: string;
    actorUserId: string;
    now: number;
  }): Promise<boolean> => {
    const auditId = createId('audit');
    const result = await database.batch([
      database.prepare(`DELETE FROM call_destination_allowlist AS destination
        WHERE destination.organization_id = ? AND destination.id = ?
          AND NOT EXISTS (SELECT 1 FROM call_attempt_reservation AS attempt
            WHERE attempt.organization_id = destination.organization_id
              AND attempt.destination_hash = destination.destination_hash
              AND attempt.status IN ('reserved', 'dispatched', 'connected', 'unknown'))`)
        .bind(input.organizationId, input.destinationId),
      database.prepare(`INSERT INTO call_quota_audit
        (id, organization_id, actor_user_id, action, target_id, metadata_json, created_at)
        SELECT ?, ?, ?, 'destination.removed', ?, '{}', ? WHERE changes() = 1`)
        .bind(auditId, input.organizationId, input.actorUserId, input.destinationId, input.now),
    ]);
    return result[0].meta.changes > 0;
  },
});
