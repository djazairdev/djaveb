import { env } from 'cloudflare:workers';
import { createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const organizationId = 'w11-persistence-org';
const timestamp = 1_730_000_000_000;

const snapshot = (runId, status, transitions, overrides = {}) => ({
  runId,
  workflowId: 'w11-test-workflow',
  workflowVersion: 1,
  status,
  stateTransitions: transitions,
  steps: [],
  ...overrides,
});

const initialRun = (runId) => ({
  organizationId,
  runId,
  snapshot: snapshot(runId, 'created', ['created']),
  updatedAt: timestamp,
});

const event = (runId, eventId, expectedVersion, status, transitions, step) => ({
  organizationId,
  runId,
  eventId,
  expectedVersion,
  snapshot: snapshot(runId, status, transitions),
  ...(step === undefined ? {} : { step }),
  updatedAt: timestamp + expectedVersion,
});

const sideEffectStep = (status, idempotencyKey = 'w11-call-once') => ({
  nodeId: 'call',
  nodeType: 'voice.call',
  status,
  sideEffecting: true,
  idempotencyKey,
});

beforeEach(async () => {
  await env.DB.prepare('DROP TRIGGER IF EXISTS w11_abort_event').run();
  await env.DB.prepare('DROP TRIGGER IF EXISTS w11_stale_recovery').run();
  await env.DB.prepare('DROP TRIGGER IF EXISTS a06_abort_outbox').run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(`${organizationId}-user`).run();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(`${organizationId}-user`, 'Persistence Test User', `${organizationId}@example.test`, timestamp, timestamp),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'Persistence Test', `${organizationId}-slug`, timestamp),
  ]);
});

afterEach(async () => {
  await env.DB.prepare('DROP TRIGGER IF EXISTS w11_abort_event').run();
  await env.DB.prepare('DROP TRIGGER IF EXISTS w11_stale_recovery').run();
  await env.DB.prepare('DROP TRIGGER IF EXISTS a06_abort_outbox').run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(`${organizationId}-user`).run();
});

describe('W11 durable workflow persistence on Miniflare D1', () => {
  it('survives repository reconstruction and isolates tenant-scoped reads', async () => {
    const firstRepository = createWorkflowPersistenceRepository(env.DB);
    expect(await firstRepository.create(initialRun('w11-run-a'))).toMatchObject({ version: 1 });
    const restartedRepository = createWorkflowPersistenceRepository(env.DB);
    await expect(restartedRepository.get(organizationId, 'w11-run-a')).resolves.toMatchObject({
      runId: 'w11-run-a', version: 1, snapshot: { status: 'created' },
    });
    await expect(restartedRepository.get('different-tenant', 'w11-run-a')).resolves.toBeNull();
    await expect(restartedRepository.listSteps('different-tenant', 'w11-run-a')).resolves.toEqual([]);
  });

  it('rejects malformed JSON at the D1 constraint and schema-invalid stored snapshots on read', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-corrupt-json'));
    await expect(env.DB.prepare('UPDATE workflow_run SET snapshot_json = ? WHERE organization_id = ? AND id = ?')
      .bind('{', organizationId, 'w11-corrupt-json').run()).rejects.toThrow();
    await repository.create(initialRun('w11-schema-mismatch'));
    await env.DB.prepare('UPDATE workflow_run SET snapshot_json = ? WHERE organization_id = ? AND id = ?')
      .bind(JSON.stringify({ runId: 'w11-schema-mismatch', status: 'running' }), organizationId, 'w11-schema-mismatch').run();
    await expect(repository.get(organizationId, 'w11-schema-mismatch'))
      .rejects.toThrow('Stored workflow run snapshot is invalid or inconsistent.');
  });

  it('replays identical events and rejects reused event IDs with different content', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-replay'));
    const created = event('w11-replay', 'validate', 1, 'validated', ['created', 'validated']);
    await expect(repository.append(created)).resolves.toMatchObject({ kind: 'updated', run: { version: 2 } });
    await expect(repository.append(created)).resolves.toMatchObject({ kind: 'replayed', run: { version: 2 } });
    await expect(repository.append({ ...created, snapshot: snapshot('w11-replay', 'failed', ['created', 'failed']) }))
      .resolves.toEqual({ kind: 'idempotency_conflict' });
  });

  it('resolves concurrent identical events as one update and one replay, with or without a step', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-race-no-step'));
    const noStepEvent = event('w11-race-no-step', 'validate', 1, 'validated', ['created', 'validated']);
    const noStepResults = await Promise.all([
      repository.append(noStepEvent),
      repository.append(noStepEvent),
    ]);
    expect(noStepResults.map((result) => result.kind).sort()).toEqual(['replayed', 'updated']);

    await repository.create(initialRun('w11-race-step'));
    await repository.append(event('w11-race-step', 'validate', 1, 'validated', ['created', 'validated']));
    const withStepEvent = event(
      'w11-race-step', 'start-call', 2, 'running', ['created', 'validated', 'running'], sideEffectStep('started'),
    );
    const withStepResults = await Promise.all([
      repository.append(withStepEvent),
      repository.append(withStepEvent),
    ]);
    expect(withStepResults.map((result) => result.kind).sort()).toEqual(['replayed', 'updated']);
    await expect(repository.listSteps(organizationId, 'w11-race-step')).resolves.toEqual([sideEffectStep('started')]);
    await expect(env.DB.prepare('SELECT count(*) AS count FROM workflow_run_event WHERE organization_id = ? AND run_id = ?')
      .bind(organizationId, 'w11-race-step').first()).resolves.toEqual({ count: 2 });
  });

  it('uses optimistic versions to reject stale and concurrent writes', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-concurrent'));
    const initial = event('w11-concurrent', 'validate', 1, 'validated', ['created', 'validated']);
    await repository.append(initial);
    const writes = await Promise.all([
      repository.append(event('w11-concurrent', 'start-a', 2, 'running', ['created', 'validated', 'running'])),
      repository.append(event('w11-concurrent', 'start-b', 2, 'running', ['created', 'validated', 'running'])),
    ]);
    expect(writes.filter((result) => result.kind === 'updated')).toHaveLength(1);
    expect(writes.filter((result) => result.kind === 'version_conflict')).toHaveLength(1);
    await expect(repository.get(organizationId, 'w11-concurrent')).resolves.toMatchObject({ version: 3 });
  });

  it('atomically persists a started side-effect marker with the run transition', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-started'));
    await repository.append(event('w11-started', 'validate', 1, 'validated', ['created', 'validated']));
    await expect(repository.append(event('w11-started', 'start', 2, 'running', ['created', 'validated', 'running'], sideEffectStep('started'))))
      .resolves.toMatchObject({ kind: 'updated', run: { version: 3 } });
    await expect(repository.listSteps(organizationId, 'w11-started')).resolves.toEqual([sideEffectStep('started')]);
  });

  it('marks an interrupted side effect uncertain after restart and never resets it to started', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-recovery'));
    await repository.append(event('w11-recovery', 'validate', 1, 'validated', ['created', 'validated']));
    await repository.append(event('w11-recovery', 'start', 2, 'running', ['created', 'validated', 'running'], sideEffectStep('started')));
    const restartedRepository = createWorkflowPersistenceRepository(env.DB);
    await expect(restartedRepository.recoverInterrupted(organizationId, timestamp + 20)).resolves.toBe(1);
    await expect(restartedRepository.get(organizationId, 'w11-recovery')).resolves.toMatchObject({
      version: 4,
      snapshot: { status: 'uncertain', failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN' },
    });
    await expect(restartedRepository.listSteps(organizationId, 'w11-recovery'))
      .resolves.toEqual([{ ...sideEffectStep('uncertain'), failureCode: 'SIDE_EFFECT_OUTCOME_UNKNOWN' }]);
    await expect(env.DB.prepare('SELECT event_id, resulting_version FROM workflow_run_event WHERE organization_id = ? AND run_id = ? ORDER BY resulting_version')
      .bind(organizationId, 'w11-recovery').all()).resolves.toMatchObject({
        results: [
          { event_id: 'validate', resulting_version: 2 },
          { event_id: 'start', resulting_version: 3 },
          { event_id: 'recovery-3', resulting_version: 4 },
        ],
      });
    await expect(restartedRepository.append(event('w11-recovery', 'restart-call', 4, 'running', ['created', 'validated', 'running', 'uncertain', 'running'], sideEffectStep('started'))))
      .resolves.toMatchObject({ kind: 'version_conflict' });
  });

  it('makes concurrent interrupted-step recovery idempotent', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-recovery-race'));
    await repository.append(event('w11-recovery-race', 'validate', 1, 'validated', ['created', 'validated']));
    await repository.append(event(
      'w11-recovery-race', 'start', 2, 'running', ['created', 'validated', 'running'], sideEffectStep('started'),
    ));
    const outcomes = await Promise.all([
      repository.recoverInterrupted(organizationId, timestamp + 30),
      repository.recoverInterrupted(organizationId, timestamp + 30),
    ]);
    expect(outcomes.sort()).toEqual([0, 1]);
    await expect(repository.get(organizationId, 'w11-recovery-race')).resolves.toMatchObject({ version: 4, snapshot: { status: 'uncertain' } });
    await expect(env.DB.prepare('SELECT count(*) AS count FROM workflow_run_event WHERE organization_id = ? AND run_id = ? AND event_id = ?')
      .bind(organizationId, 'w11-recovery-race', 'recovery-3').first()).resolves.toEqual({ count: 1 });
  });

  it('does not update steps or record recovery when the run CAS becomes stale after selection', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-stale-recovery'));
    await repository.append(event('w11-stale-recovery', 'validate', 1, 'validated', ['created', 'validated']));
    await repository.append(event(
      'w11-stale-recovery', 'start', 2, 'running', ['created', 'validated', 'running'], sideEffectStep('started'),
    ));
    await env.DB.prepare(`CREATE TRIGGER w11_stale_recovery BEFORE UPDATE ON workflow_run
      WHEN NEW.id = 'w11-stale-recovery' AND NEW.last_event_id LIKE 'recovery-%'
      BEGIN
        UPDATE workflow_run SET version = version + 1
        WHERE organization_id = NEW.organization_id AND id = NEW.id;
        SELECT RAISE(IGNORE);
      END`).run();

    await expect(repository.recoverInterrupted(organizationId, timestamp + 40)).resolves.toBe(0);
    await expect(repository.get(organizationId, 'w11-stale-recovery')).resolves.toMatchObject({
      version: 4,
      snapshot: { status: 'running' },
    });
    await expect(repository.listSteps(organizationId, 'w11-stale-recovery')).resolves.toEqual([sideEffectStep('started')]);
    await expect(env.DB.prepare('SELECT count(*) AS count FROM workflow_run_event WHERE organization_id = ? AND run_id = ? AND event_id = ?')
      .bind(organizationId, 'w11-stale-recovery', 'recovery-3').first()).resolves.toEqual({ count: 0 });
  });

  it('rolls back run, step, and event together when an atomic batch fails', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-rollback'));
    await repository.append(event('w11-rollback', 'validate', 1, 'validated', ['created', 'validated']));
    await env.DB.prepare(`CREATE TRIGGER w11_abort_event BEFORE INSERT ON workflow_run_event BEGIN SELECT RAISE(ABORT, 'forced W11 rollback'); END`).run();
    await expect(repository.append(event(
      'w11-rollback', 'start', 2, 'running', ['created', 'validated', 'running'], sideEffectStep('started'),
    )))
      .rejects.toThrow('forced W11 rollback');
    await expect(repository.get(organizationId, 'w11-rollback')).resolves.toMatchObject({ version: 2, snapshot: { status: 'validated' } });
    await expect(repository.listSteps(organizationId, 'w11-rollback')).resolves.toEqual([]);
    await expect(env.DB.prepare('SELECT count(*) AS count FROM workflow_run_event WHERE organization_id = ? AND run_id = ?')
      .bind(organizationId, 'w11-rollback').first()).resolves.toEqual({ count: 1 });
  });

  it('fails closed on terminal transitions and oversized snapshots', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-terminal'));
    await expect(repository.append(event('w11-terminal', 'invalid', 1, 'succeeded', ['created', 'succeeded'])))
      .resolves.toMatchObject({ kind: 'version_conflict' });
    const oversized = initialRun('w11-oversized');
    oversized.snapshot = snapshot('w11-oversized', 'created', ['created'], { result: 'x'.repeat(70_000) });
    await expect(repository.create(oversized)).resolves.toBeNull();
    await expect(repository.create({ ...initialRun('w11-invalid'), snapshot: { ...initialRun('w11-invalid').snapshot, runId: 'mismatch' } }))
      .resolves.toBeNull();
  });

  it('rejects oversized step payloads and oversized aggregate event requests before writing', async () => {
    const repository = createWorkflowPersistenceRepository(env.DB);
    await repository.create(initialRun('w11-step-size'));
    await expect(repository.append(event('w11-step-size', 'large-step', 1, 'validated', ['created', 'validated'], {
      nodeId: 'transform',
      nodeType: 'data.transform',
      status: 'succeeded',
      sideEffecting: false,
      idempotencyKey: 'transform-once',
      output: 'x'.repeat(17_000),
    }))).resolves.toEqual({ kind: 'invalid' });
    await expect(repository.get(organizationId, 'w11-step-size')).resolves.toMatchObject({ version: 1 });
    await expect(repository.listSteps(organizationId, 'w11-step-size')).resolves.toEqual([]);

    await repository.create(initialRun('w11-event-size'));
    const oversizedEvent = event('w11-event-size', 'large-event', 1, 'validated', ['created', 'validated'], {
      nodeId: 'transform',
      nodeType: 'data.transform',
      status: 'succeeded',
      sideEffecting: false,
      idempotencyKey: 'transform-once',
      output: 'y'.repeat(15_000),
    });
    oversizedEvent.snapshot.workflowId = 'z'.repeat(65_000);
    await expect(repository.append(oversizedEvent)).resolves.toEqual({ kind: 'invalid' });
    await expect(repository.get(organizationId, 'w11-event-size')).resolves.toMatchObject({ version: 1 });
    await expect(repository.listSteps(organizationId, 'w11-event-size')).resolves.toEqual([]);
  });
});
