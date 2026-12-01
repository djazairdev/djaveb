// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from the Better Auth D1/Drizzle table patterns in
// djazairdev/founders.coffee libs/db/src/schema.ts at
// 4b3613c9f86793ef9d5d3cf79715cea2158a6d04 (AGPL-3.0-only).
// License and per-file provenance: licenses/third-party/founders-coffee/NOTICE.md.
import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const timestamp = (name: string) => integer(name, { mode: 'timestamp_ms' });

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: integer('email_verified', { mode: 'boolean' }).notNull().default(false),
  image: text('image'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  token: text('token').notNull().unique(),
  expiresAt: timestamp('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  activeOrganizationId: text('active_organization_id'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
});

export const organization = sqliteTable('organization', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  logo: text('logo'),
  createdAt: timestamp('created_at').notNull(),
  metadata: text('metadata'),
});

export const member = sqliteTable('member', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  role: text('role').notNull(),
  createdAt: timestamp('created_at').notNull(),
}, (table) => [
  uniqueIndex('member_organization_user_unique').on(table.organizationId, table.userId),
]);

export const invitation = sqliteTable('invitation', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  role: text('role'),
  status: text('status').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  inviterId: text('inviter_id').notNull().references(() => user.id),
  createdAt: timestamp('created_at').notNull(),
});

export const syntheticOrder = sqliteTable('synthetic_order', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').notNull().references(() => user.id),
  reference: text('reference').notNull(),
  productName: text('product_name').notNull(),
  quantity: integer('quantity').notNull(),
  totalMinor: integer('total_minor').notNull(),
  currency: text('currency').notNull().default('DZD'),
  state: text('state').notNull().default('NEW'),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at').notNull(),
  updatedAt: timestamp('updated_at').notNull(),
}, (table) => [
  uniqueIndex('synthetic_order_organization_reference_unique').on(table.organizationId, table.reference),
  uniqueIndex('synthetic_order_organization_id_unique').on(table.organizationId, table.id),
  check('synthetic_order_state_check', sql`${table.state} IN ('NEW', 'CONFIRMED', 'CANCELLED')`),
  check('synthetic_order_version_check', sql`${table.version} >= 1`),
]);

export const syntheticOrderWorkflowMutation = sqliteTable('synthetic_order_workflow_mutation', {
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  idempotencyKey: text('idempotency_key').notNull(),
  recordId: text('record_id').notNull(),
  expectedVersion: integer('expected_version').notNull(),
  requestedState: text('requested_state').notNull(),
  outcome: text('outcome').notNull(),
  resultRecord: text('result_record'),
  createdAt: timestamp('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.idempotencyKey], name: 'synthetic_order_workflow_mutation_pk' }),
  foreignKey({
    columns: [table.organizationId, table.recordId],
    foreignColumns: [syntheticOrder.organizationId, syntheticOrder.id],
    name: 'synthetic_order_workflow_mutation_record_fk',
  }).onDelete('cascade'),
  check('synthetic_order_workflow_mutation_key_check', sql`length(${table.idempotencyKey}) BETWEEN 1 AND 128`),
  check('synthetic_order_workflow_mutation_version_check', sql`${table.expectedVersion} >= 1`),
  check('synthetic_order_workflow_mutation_state_check', sql`${table.requestedState} IN ('CONFIRMED', 'CANCELLED')`),
  check('synthetic_order_workflow_mutation_outcome_check', sql`${table.outcome} IN ('PENDING', 'UPDATED', 'VERSION_CONFLICT')`),
  check('synthetic_order_workflow_mutation_result_check', sql`(${table.outcome} = 'UPDATED' AND ${table.resultRecord} IS NOT NULL) OR (${table.outcome} IN ('PENDING', 'VERSION_CONFLICT') AND ${table.resultRecord} IS NULL)`),
  index('synthetic_order_workflow_mutation_record_idx').on(table.organizationId, table.recordId, table.createdAt),
]);

export const workflowRun = sqliteTable('workflow_run', {
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  version: integer('version').notNull().default(1),
  status: text('status').notNull(),
  snapshotJson: text('snapshot_json').notNull(),
  lastEventId: text('last_event_id').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.id], name: 'workflow_run_pk' }),
  check('workflow_run_version_check', sql`${table.version} >= 1`),
  check('workflow_run_status_check', sql`${table.status} IN ('created', 'validated', 'running', 'waiting', 'succeeded', 'failed', 'cancelled', 'uncertain')`),
  check('workflow_run_snapshot_check', sql`json_valid(${table.snapshotJson}) AND length(${table.snapshotJson}) <= 65536`),
]);

export const workflowRunStep = sqliteTable('workflow_run_step', {
  organizationId: text('organization_id').notNull(),
  runId: text('run_id').notNull(),
  nodeId: text('node_id').notNull(),
  nodeType: text('node_type').notNull(),
  status: text('status').notNull(),
  sideEffecting: integer('side_effecting', { mode: 'boolean' }).notNull(),
  idempotencyKey: text('idempotency_key').notNull(),
  payloadJson: text('payload_json').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.runId, table.nodeId], name: 'workflow_run_step_pk' }),
  foreignKey({
    columns: [table.organizationId, table.runId],
    foreignColumns: [workflowRun.organizationId, workflowRun.id],
    name: 'workflow_run_step_run_fk',
  }).onDelete('cascade'),
  check('workflow_run_step_node_check', sql`length(${table.nodeId}) BETWEEN 1 AND 128 AND length(${table.nodeType}) BETWEEN 1 AND 128`),
  check('workflow_run_step_status_check', sql`${table.status} IN ('started', 'succeeded', 'failed', 'uncertain')`),
  check('workflow_run_step_idempotency_check', sql`length(${table.idempotencyKey}) BETWEEN 1 AND 128`),
  check('workflow_run_step_payload_check', sql`json_valid(${table.payloadJson}) AND length(${table.payloadJson}) <= 16384`),
  index('workflow_run_step_status_idx').on(table.organizationId, table.runId, table.status),
  uniqueIndex('workflow_run_step_idempotency_unique').on(table.organizationId, table.runId, table.idempotencyKey),
]);

export const workflowRunEvent = sqliteTable('workflow_run_event', {
  organizationId: text('organization_id').notNull(),
  runId: text('run_id').notNull(),
  eventId: text('event_id').notNull(),
  requestJson: text('request_json').notNull(),
  resultingVersion: integer('resulting_version').notNull(),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.runId, table.eventId], name: 'workflow_run_event_pk' }),
  foreignKey({
    columns: [table.organizationId, table.runId],
    foreignColumns: [workflowRun.organizationId, workflowRun.id],
    name: 'workflow_run_event_run_fk',
  }).onDelete('cascade'),
  check('workflow_run_event_id_check', sql`length(${table.eventId}) BETWEEN 1 AND 128`),
  check('workflow_run_event_request_check', sql`json_valid(${table.requestJson}) AND length(${table.requestJson}) <= 98304`),
]);

export const authRateLimit = sqliteTable('auth_rate_limit', {
  keyHash: text('key_hash').primaryKey(),
  windowStartedAt: integer('window_started_at').notNull(),
  attempts: integer('attempts').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

export const orderMutationLimit = sqliteTable('order_mutation_limit', {
  keyHash: text('key_hash').primaryKey(),
  windowStartedAt: integer('window_started_at').notNull(),
  attempts: integer('attempts').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

export const turnstileReplay = sqliteTable('turnstile_replay', {
  tokenHash: text('token_hash').primaryKey(),
  expiresAt: integer('expires_at').notNull(),
});

export const authSchema = { user, session, account, verification, organization, member, invitation };
