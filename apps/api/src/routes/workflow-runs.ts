import { hasMerchantPermission } from '@djaveb/auth/permissions';
import { IdentifierSchema } from '@djaveb/core';
import { createWorkflowPersistenceRepository } from '@djaveb/db/repositories';
import {
  evaluateCallAuthorizationPolicy,
  getUnavailableQuota,
  WorkflowRunCreateRequestSchema,
  validateWorkflowPersistenceEvent,
  WorkflowApiRunDetailResponseSchema,
  WorkflowApiRunHistoryResponseSchema,
  WorkflowApiRunResponseSchema,
  WorkflowApiRunSnapshotV1Schema,
} from '@djaveb/domain/workflows';
import { Hono } from 'hono';
import { z } from 'zod';
import type { ApiBindings, ApiContext, ApiVariables, SessionProvider } from '../api-types.ts';
import { jsonError } from '../api-types.ts';
import { requireTenantAccess } from '../services/tenant-access.ts';

const cancellationRequestSchema = z.object({}).strict();

const historyQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(10_000).default(0),
}).strict();

const runIdSchema = IdentifierSchema;

const readBody = async (context: ApiContext): Promise<unknown | null> => {
  if (!context.req.header('content-type')?.toLowerCase().startsWith('application/json')) return null;
  try {
    return await context.req.json();
  } catch {
    return null;
  }
};

const authorizeOwner = async (context: ApiContext, sessionProvider?: SessionProvider) => {
  const access = await requireTenantAccess(context, sessionProvider);
  if ('error' in access) return access;
  return hasMerchantPermission(access.role, 'organization:manage')
    ? access
    : { error: jsonError(context, 403, 'FORBIDDEN', 'Your workspace role cannot manage workflow runs.') };
};

const mapRun = (run: Awaited<ReturnType<ReturnType<typeof createWorkflowPersistenceRepository>['get']>>) => {
  if (run === null) return null;
  const internal = run.snapshot;
  return WorkflowApiRunSnapshotV1Schema.parse({
    schemaVersion: 1,
    runId: run.runId,
    workflowId: internal.workflowId,
    workflowVersion: internal.workflowVersion,
    status: internal.status,
    ...(internal.status === 'succeeded' && internal.result !== undefined ? { result: internal.result } : {}),
    ...(['failed', 'uncertain'].includes(internal.status) && internal.failureCode !== undefined
      ? { failure: { code: internal.failureCode } } : {}),
  });
};

const runAndStepsPassPrivacyGate = (
  organizationId: string,
  run: NonNullable<Awaited<ReturnType<ReturnType<typeof createWorkflowPersistenceRepository>['get']>>>,
  steps: Awaited<ReturnType<ReturnType<typeof createWorkflowPersistenceRepository>['listSteps']>>,
): boolean => {
  const eventBase = {
    organizationId,
    runId: run.runId,
    expectedVersion: run.version,
    snapshot: run.snapshot,
    updatedAt: run.updatedAt,
  };
  return validateWorkflowPersistenceEvent({ ...eventBase, eventId: `read_${run.version}` }).ok
    && steps.every((step, index) => validateWorkflowPersistenceEvent({
      ...eventBase,
      eventId: `step_${index}_${run.version}`,
      step,
    }).ok);
};

export const createWorkflowRunRoutes = (sessionProvider?: SessionProvider) => {
  const routes = new Hono<{ Bindings: ApiBindings; Variables: ApiVariables }>();

  routes.get('/workflow-runs', async (context) => {
    const access = await authorizeOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const query = historyQuerySchema.safeParse(context.req.query());
    if (!query.success) return jsonError(context, 400, 'INVALID_INPUT', 'The workflow history request is invalid.');
    const repository = createWorkflowPersistenceRepository(context.env.DB);
    const runs = await repository.list(access.organizationId, query.data.limit, query.data.offset);
    const runsWithSteps = await Promise.all(runs.map(async (run) => ({
      run,
      steps: await repository.listSteps(access.organizationId, run.runId),
    })));
    if (runsWithSteps.some(({ run, steps }) => !runAndStepsPassPrivacyGate(access.organizationId, run, steps))) {
      return context.json({ error: { code: 'WORKFLOW_DATA_UNAVAILABLE', message: 'The workflow history is unavailable.' } }, 500);
    }
    return context.json(WorkflowApiRunHistoryResponseSchema.parse({ runs: runs.map((run) => mapRun(run)) }));
  });

  routes.post('/workflow-runs', async (context) => {
    const access = await authorizeOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const request = WorkflowRunCreateRequestSchema.safeParse(await readBody(context));
    if (!request.success) return jsonError(context, 400, 'INVALID_INPUT', 'The workflow run request is invalid.');
    const authorization = evaluateCallAuthorizationPolicy();
    return context.json({
      error: { code: 'CALL_AUTHORIZATION_DENIED', message: 'Call authorization is unavailable.' },
      authorization,
      quota: getUnavailableQuota(),
    }, 409);
  });

  routes.get('/workflow-runs/:runId', async (context) => {
    const access = await authorizeOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const runId = runIdSchema.safeParse(context.req.param('runId'));
    if (!runId.success) return jsonError(context, 400, 'INVALID_INPUT', 'The workflow run identifier is invalid.');
    const repository = createWorkflowPersistenceRepository(context.env.DB);
    const run = await repository.get(access.organizationId, runId.data);
    if (run === null) return jsonError(context, 404, 'WORKFLOW_RUN_NOT_FOUND', 'The workflow run was not found.');
    const steps = await repository.listSteps(access.organizationId, run.runId);
    if (!runAndStepsPassPrivacyGate(access.organizationId, run, steps)) {
      return context.json({ error: { code: 'WORKFLOW_DATA_UNAVAILABLE', message: 'The workflow run data is unavailable.' } }, 500);
    }
    return context.json(WorkflowApiRunDetailResponseSchema.parse({
      run: mapRun(run),
      steps: steps.map(({ nodeId, nodeType, status, selectedPort, failureCode }) => ({
        nodeId, nodeType, status,
        ...(selectedPort === undefined ? {} : { selectedPort }),
        ...(failureCode === undefined ? {} : { failureCode }),
      })),
    }));
  });

  routes.post('/workflow-runs/:runId/cancel', async (context) => {
    const access = await authorizeOwner(context, sessionProvider);
    if ('error' in access) return access.error;
    const runId = runIdSchema.safeParse(context.req.param('runId'));
    const body = cancellationRequestSchema.safeParse(await readBody(context));
    const eventId = runIdSchema.safeParse(context.req.header('idempotency-key'));
    const expectedVersion = Number(context.req.header('if-match'));
    if (!runId.success || !body.success || !eventId.success || !Number.isSafeInteger(expectedVersion) || expectedVersion < 1) {
      return jsonError(context, 400, 'INVALID_INPUT', 'The cancellation request is invalid.');
    }
    const repository = createWorkflowPersistenceRepository(context.env.DB);
    const current = await repository.get(access.organizationId, runId.data);
    if (current === null) return jsonError(context, 404, 'WORKFLOW_RUN_NOT_FOUND', 'The workflow run was not found.');
    if (current.snapshot.status === 'cancelled') {
      return context.json(WorkflowApiRunResponseSchema.parse({ run: mapRun(current) }));
    }
    const event = validateWorkflowPersistenceEvent({
      organizationId: access.organizationId,
      runId: runId.data,
      eventId: eventId.data,
      expectedVersion,
      snapshot: {
        ...current.snapshot,
        status: 'cancelled',
        stateTransitions: [...current.snapshot.stateTransitions, 'cancelled'],
      },
      updatedAt: Date.now(),
    });
    if (!event.ok) return jsonError(context, 400, 'INVALID_WORKFLOW_EVENT', 'The cancellation event is invalid.');
    const result = await repository.append(event.event);
    if (result.kind === 'not_found') return jsonError(context, 404, 'WORKFLOW_RUN_NOT_FOUND', 'The workflow run was not found.');
    if (result.kind !== 'updated' && result.kind !== 'replayed') {
      return jsonError(context, 409, 'WORKFLOW_RUN_CONFLICT', 'The workflow run changed before cancellation completed.');
    }
    return context.json(WorkflowApiRunResponseSchema.parse({ run: mapRun(result.run) }));
  });

  return routes;
};
