import { env } from 'cloudflare:workers';
import { createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const organizationId = 'a06-run-create-org';
const timestamp = 1_730_000_000_000;
const initialRun = (runId) => ({
  organizationId,
  runId,
  snapshot: { runId, workflowId: 'order-confirmation', workflowVersion: 1,
    status: 'created', stateTransitions: ['created'], steps: [] },
  updatedAt: timestamp,
});

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
    .bind(organizationId, 'A06 run create', 'a06-run-create', timestamp).run();
});

afterEach(async () => {
  await env.DB.prepare('DROP TRIGGER IF EXISTS a06_abort_outbox').run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
});

describe('A06 atomic workflow and outbox creation on Miniflare D1', () => {
  it('commits run and outbox together, skips same-run repeats and rolls back an outbox insert failure', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await expect(repository.createWithOutbox(initialRun('a06-atomic-ok'), {
      id: 'a06-outbox-ok', deduplicationKey: 'a06-dedup-ok',
    })).resolves.toMatchObject({ runId: 'a06-atomic-ok' });
    await expect(repository.createWithOutbox(initialRun('a06-atomic-ok'), {
      id: 'a06-outbox-duplicate', deduplicationKey: 'a06-dedup-ok',
    })).resolves.toBeNull();
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_run WHERE id = ?')
      .bind('a06-atomic-ok').first()).resolves.toEqual({ count: 1 });
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_outbox WHERE deduplication_key = ?')
      .bind('a06-dedup-ok').first()).resolves.toEqual({ count: 1 });

    await env.DB.prepare(`CREATE TRIGGER a06_abort_outbox BEFORE INSERT ON workflow_outbox
      BEGIN SELECT RAISE(ABORT, 'outbox unavailable'); END`).run();
    await expect(repository.createWithOutbox(initialRun('a06-atomic-rollback'), {
      id: 'a06-outbox-rollback', deduplicationKey: 'a06-dedup-rollback',
    })).rejects.toThrow('outbox unavailable');
    await expect(repository.get(organizationId, 'a06-atomic-rollback')).resolves.toBeNull();
  });

  it('rolls back a run when another run owns the deduplication key or outbox ID', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await expect(repository.createWithOutbox(initialRun('a06-collision-first'), {
      id: 'a06-outbox-collision-first', deduplicationKey: 'a06-dedup-collision',
    })).resolves.toMatchObject({ runId: 'a06-collision-first' });
    await expect(repository.createWithOutbox(initialRun('a06-collision-second'), {
      id: 'a06-outbox-collision-second', deduplicationKey: 'a06-dedup-collision',
    })).resolves.toBeNull();
    await expect(repository.get(organizationId, 'a06-collision-second')).resolves.toBeNull();

    await expect(repository.createWithOutbox(initialRun('a06-outbox-id-first'), {
      id: 'a06-shared-outbox-id', deduplicationKey: 'a06-dedup-id-first',
    })).resolves.toMatchObject({ runId: 'a06-outbox-id-first' });
    await expect(repository.createWithOutbox(initialRun('a06-outbox-id-second'), {
      id: 'a06-shared-outbox-id', deduplicationKey: 'a06-dedup-id-second',
    })).resolves.toBeNull();
    await expect(repository.get(organizationId, 'a06-outbox-id-second')).resolves.toBeNull();
    await expect(env.DB.prepare('SELECT COUNT(*) AS count FROM workflow_outbox')
      .first()).resolves.toEqual({ count: 2 });
  });
});
