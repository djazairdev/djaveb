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

export const trialEnrollment = sqliteTable('trial_enrollment', {
  organizationId: text('organization_id').primaryKey().references(() => organization.id, { onDelete: 'cascade' }),
  enrolledBy: text('enrolled_by').notNull().references(() => user.id, { onDelete: 'restrict' }),
  status: text('status').notNull().default('enrolled'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  check('trial_enrollment_status_check', sql`${table.status} = 'enrolled'`),
]);

export const devicePairingToken = sqliteTable('device_pairing_token', {
  tokenHash: text('token_hash').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  issuedBy: text('issued_by').notNull().references(() => user.id, { onDelete: 'restrict' }),
  expiresAt: integer('expires_at').notNull(),
  consumedAt: integer('consumed_at'),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  check('device_pairing_token_hash_check', sql`length(${table.tokenHash}) = 64`),
  check('device_pairing_token_expiry_check', sql`${table.expiresAt} > ${table.createdAt}`),
  index('device_pairing_token_organization_expiry_idx').on(table.organizationId, table.expiresAt),
]);

export const device = sqliteTable('device', {
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  credentialHash: text('credential_hash').notNull().unique(),
  displayName: text('display_name').notNull(),
  model: text('model'),
  osBuild: text('os_build'),
  appVersion: text('app_version'),
  state: text('state').notNull().default('paired'),
  capabilityStatus: text('capability_status').notNull().default('unknown'),
  pairedAt: integer('paired_at').notNull(),
  lastSeenAt: integer('last_seen_at'),
  revokedAt: integer('revoked_at'),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.id], name: 'device_pk' }),
  check('device_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('device_credential_hash_check', sql`length(${table.credentialHash}) = 64`),
  check('device_display_name_check', sql`length(${table.displayName}) BETWEEN 1 AND 64`),
  check('device_model_check', sql`${table.model} IS NULL OR length(${table.model}) <= 128`),
  check('device_os_build_check', sql`${table.osBuild} IS NULL OR length(${table.osBuild}) <= 64`),
  check('device_app_version_check', sql`${table.appVersion} IS NULL OR length(${table.appVersion}) <= 64`),
  check('device_state_check', sql`${table.state} IN ('paired', 'checking', 'ready', 'busy', 'paused', 'blocked', 'offline', 'revoked')`),
  check('device_capability_status_check', sql`${table.capabilityStatus} = 'unknown'`),
  check('device_revoked_state_check', sql`(${table.state} = 'revoked' AND ${table.revokedAt} IS NOT NULL) OR (${table.state} <> 'revoked' AND ${table.revokedAt} IS NULL)`),
  index('device_organization_paired_idx').on(table.organizationId, table.pairedAt, table.id),
]);

export const auditEvent = sqliteTable('audit_event', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  actorUserId: text('actor_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  action: text('action').notNull(),
  targetId: text('target_id').notNull(),
  metadataJson: text('metadata_json').notNull().default('{}'),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  check('audit_event_action_check', sql`${table.action} IN ('trial.enrolled', 'device.pairing_token_issued', 'device.enrolled', 'device.token_rotated', 'device.revoked')`),
  check('audit_event_metadata_check', sql`json_valid(${table.metadataJson}) AND length(${table.metadataJson}) <= 2048`),
  index('audit_event_organization_created_idx').on(table.organizationId, table.createdAt, table.id),
]);

export const workflowOutbox = sqliteTable('workflow_outbox', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull(),
  runId: text('run_id').notNull(),
  eventType: text('event_type').notNull(),
  deduplicationKey: text('deduplication_key').notNull().unique(),
  status: text('status').notNull().default('pending'),
  attemptCount: integer('attempt_count').notNull().default(0),
  availableAt: integer('available_at').notNull(),
  publishedAt: integer('published_at'),
  processedAt: integer('processed_at'),
  lastErrorCode: text('last_error_code'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  foreignKey({ columns: [table.organizationId, table.runId], foreignColumns: [workflowRun.organizationId, workflowRun.id], name: 'workflow_outbox_run_fk' }).onDelete('cascade'),
  check('workflow_outbox_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('workflow_outbox_type_check', sql`${table.eventType} = 'run.dispatch'`),
  check('workflow_outbox_key_check', sql`length(${table.deduplicationKey}) BETWEEN 1 AND 128`),
  check('workflow_outbox_status_check', sql`${table.status} IN ('pending', 'published', 'blocked', 'cancelled', 'dead_lettered')`),
  check('workflow_outbox_attempts_check', sql`${table.attemptCount} >= 0`),
  check('workflow_outbox_error_check', sql`${table.lastErrorCode} IS NULL OR length(${table.lastErrorCode}) <= 64`),
  index('workflow_outbox_pending_idx').on(table.status, table.availableAt, table.createdAt),
  index('workflow_outbox_run_idx').on(table.organizationId, table.runId, table.createdAt),
]);

export const workflowQueueReceipt = sqliteTable('workflow_queue_receipt', {
  queueName: text('queue_name').notNull(),
  outboxId: text('outbox_id').notNull().references(() => workflowOutbox.id, { onDelete: 'cascade' }),
  messageId: text('message_id').notNull(),
  result: text('result').notNull(),
  reasonCode: text('reason_code').notNull(),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.queueName, table.outboxId], name: 'workflow_queue_receipt_pk' }),
  check('workflow_queue_name_check', sql`length(${table.queueName}) BETWEEN 1 AND 128`),
  check('workflow_queue_message_id_check', sql`length(${table.messageId}) BETWEEN 1 AND 128`),
  check('workflow_queue_result_check', sql`${table.result} IN ('blocked', 'dead_lettered')`),
  check('workflow_queue_reason_check', sql`length(${table.reasonCode}) BETWEEN 1 AND 64`),
  index('workflow_queue_receipt_created_idx').on(table.createdAt),
]);

export const callGlobalBudget = sqliteTable('call_global_budget', {
  id: text('id').primaryKey(),
  currency: text('currency').notNull(),
  capMinor: integer('cap_minor').notNull(),
  reservedMinor: integer('reserved_minor').notNull().default(0),
  spentMinor: integer('spent_minor').notNull().default(0),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  check('call_global_budget_id_check', sql`${table.id} = 'global'`),
  check('call_global_budget_currency_check', sql`${table.currency} = 'DZD'`),
  check('call_global_budget_cap_check', sql`${table.capMinor} = 100000`),
  check('call_global_budget_reserved_check', sql`${table.reservedMinor} >= 0`),
  check('call_global_budget_spent_check', sql`${table.spentMinor} >= 0`),
]);

export const organizationCallQuota = sqliteTable('organization_call_quota', {
  organizationId: text('organization_id').primaryKey().references(() => organization.id, { onDelete: 'cascade' }),
  attemptLimit: integer('attempt_limit').notNull().default(1),
  attemptsUsed: integer('attempts_used').notNull().default(0),
  resetCount: integer('reset_count').notNull().default(0),
  maxDurationSeconds: integer('max_duration_seconds').notNull().default(120),
  windowStart: text('window_start').notNull().default('07:00'),
  windowEnd: text('window_end').notNull().default('18:00'),
  timezone: text('timezone').notNull().default('Africa/Algiers'),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  check('organization_call_quota_attempt_limit_check', sql`${table.attemptLimit} = 1`),
  check('organization_call_quota_attempts_check', sql`${table.attemptsUsed} >= 0`),
  check('organization_call_quota_reset_count_check', sql`${table.resetCount} >= 0`),
  check('organization_call_quota_duration_check', sql`${table.maxDurationSeconds} = 120`),
  check('organization_call_quota_window_start_check', sql`${table.windowStart} = '07:00'`),
  check('organization_call_quota_window_end_check', sql`${table.windowEnd} = '18:00'`),
  check('organization_call_quota_timezone_check', sql`${table.timezone} = 'Africa/Algiers'`),
]);

export const callAttemptReservation = sqliteTable('call_attempt_reservation', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'restrict' }),
  deviceId: text('device_id').notNull(),
  runId: text('run_id').notNull(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  destinationHash: text('destination_hash').notNull(),
  requestFingerprint: text('request_fingerprint').notNull(),
  status: text('status').notNull(),
  reservedMinor: integer('reserved_minor').notNull(),
  actualMinor: integer('actual_minor'),
  currency: text('currency').notNull().default('DZD'),
  resetEpoch: integer('reset_epoch').notNull().default(0),
  createdAt: integer('created_at').notNull(),
  dispatchedAt: integer('dispatched_at'),
  settledAt: integer('settled_at'),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  foreignKey({ columns: [table.organizationId, table.deviceId], foreignColumns: [device.organizationId, device.id], name: 'call_attempt_device_fk' }).onDelete('restrict'),
  foreignKey({ columns: [table.organizationId, table.runId], foreignColumns: [workflowRun.organizationId, workflowRun.id], name: 'call_attempt_run_fk' }).onDelete('restrict'),
  check('call_attempt_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('call_attempt_device_check', sql`length(${table.deviceId}) BETWEEN 1 AND 128`),
  check('call_attempt_run_check', sql`length(${table.runId}) BETWEEN 1 AND 128`),
  check('call_attempt_key_check', sql`length(${table.idempotencyKey}) BETWEEN 1 AND 128`),
  check('call_attempt_destination_hash_check', sql`length(${table.destinationHash}) = 64`),
  check('call_attempt_status_check', sql`${table.status} IN ('reserved', 'dispatched', 'connected', 'unknown', 'settled', 'overrun', 'released')`),
  check('call_attempt_reserved_check', sql`${table.reservedMinor} > 0`),
  check('call_attempt_actual_check', sql`${table.actualMinor} IS NULL OR ${table.actualMinor} >= 0`),
  check('call_attempt_currency_check', sql`${table.currency} = 'DZD'`),
  check('call_attempt_reset_epoch_check', sql`${table.resetEpoch} >= 0`),
  check('call_attempt_settlement_check', sql`(${table.status} IN ('settled', 'overrun') AND ${table.actualMinor} IS NOT NULL AND ${table.settledAt} IS NOT NULL) OR (${table.status} NOT IN ('settled', 'overrun') AND ${table.actualMinor} IS NULL AND ${table.settledAt} IS NULL)`),
  index('call_attempt_organization_created_idx').on(table.organizationId, table.createdAt, table.id),
]);

export const callDestinationAllowlist = sqliteTable('call_destination_allowlist', {
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  id: text('id').notNull(),
  destinationHash: text('destination_hash').notNull(),
  destinationLastDigits: text('destination_last_digits').notNull(),
  status: text('status').notNull().default('pending_review'),
  createdBy: text('created_by').notNull().references(() => user.id, { onDelete: 'restrict' }),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.id], name: 'call_destination_allowlist_pk' }),
  uniqueIndex('call_destination_allowlist_hash_unique').on(table.organizationId, table.destinationHash),
  check('call_destination_allowlist_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('call_destination_allowlist_hash_check', sql`length(${table.destinationHash}) = 64`),
  check('call_destination_allowlist_digits_check', sql`length(${table.destinationLastDigits}) BETWEEN 2 AND 4`),
  check('call_destination_allowlist_status_check', sql`${table.status} IN ('pending_review', 'eligible', 'revoked')`),
  index('call_destination_allowlist_created_idx').on(table.organizationId, table.createdAt, table.id),
]);

export const callQuotaAudit = sqliteTable('call_quota_audit', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  actorUserId: text('actor_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  action: text('action').notNull(),
  targetId: text('target_id').notNull(),
  metadataJson: text('metadata_json').notNull().default('{}'),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  check('call_quota_audit_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('call_quota_audit_action_check', sql`${table.action} IN ('destination.added', 'destination.removed', 'quota.reset', 'attempt.reserved', 'attempt.dispatched', 'attempt.connected', 'attempt.unknown', 'attempt.reconciled', 'attempt.overrun', 'attempt.released')`),
  check('call_quota_audit_target_check', sql`length(${table.targetId}) BETWEEN 1 AND 128`),
  check('call_quota_audit_metadata_check', sql`json_valid(${table.metadataJson}) AND length(${table.metadataJson}) <= 2048`),
  index('call_quota_audit_organization_created_idx').on(table.organizationId, table.createdAt, table.id),
]);

export const demoSmsDestinationAllowlist = sqliteTable('demo_sms_destination_allowlist', {
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  destinationHash: text('destination_hash').notNull(),
  destinationLastDigits: text('destination_last_digits').notNull(),
  status: text('status').notNull(),
  createdBy: text('created_by').notNull().references(() => user.id, { onDelete: 'restrict' }),
  createdAt: integer('created_at').notNull(),
  revokedAt: integer('revoked_at'),
}, (table) => [
  primaryKey({ columns: [table.organizationId, table.destinationHash] }),
  check('demo_sms_destination_hash_check', sql`length(${table.destinationHash}) = 64`),
  check('demo_sms_destination_digits_check', sql`length(${table.destinationLastDigits}) BETWEEN 2 AND 4`),
  check('demo_sms_destination_status_check', sql`${table.status} IN ('approved', 'revoked')`),
  check('demo_sms_destination_revoked_check', sql`(${table.status} = 'approved' AND ${table.revokedAt} IS NULL) OR (${table.status} = 'revoked' AND ${table.revokedAt} IS NOT NULL)`),
  index('demo_sms_destination_allowlist_status_idx').on(table.organizationId, table.status, table.createdAt),
]);

export const demoSmsDestinationAudit = sqliteTable('demo_sms_destination_audit', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  actorUserId: text('actor_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  destinationHash: text('destination_hash').notNull(),
  action: text('action').notNull(),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  check('demo_sms_destination_audit_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('demo_sms_destination_audit_hash_check', sql`length(${table.destinationHash}) = 64`),
  check('demo_sms_destination_audit_action_check', sql`${table.action} IN ('destination.approved', 'destination.revoked')`),
  index('demo_sms_destination_audit_created_idx').on(table.organizationId, table.createdAt, table.id),
]);

export const demoSmsOutbox = sqliteTable('demo_sms_outbox', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  destinationHash: text('destination_hash').notNull(),
  encryptedPayload: text('encrypted_payload'),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  status: text('status').notNull().default('pending'),
  reservedMinor: integer('reserved_minor').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
  lastEnqueuedAt: integer('last_enqueued_at'),
  claimedAt: integer('claimed_at'),
  completedAt: integer('completed_at'),
  resultCode: text('result_code'),
}, (table) => [
  check('demo_sms_outbox_status_check', sql`${table.status} IN ('pending', 'claimed', 'sent', 'failed', 'ambiguous', 'expired')`),
  check('demo_sms_outbox_reservation_check', sql`${table.reservedMinor} = 500`),
  check('demo_sms_outbox_expiry_check', sql`${table.expiresAt} > ${table.createdAt}`),
  check('demo_sms_outbox_ciphertext_check', sql`length(${table.encryptedPayload}) BETWEEN 1 AND 4096`),
  index('demo_sms_outbox_device_pending_idx').on(table.organizationId, table.deviceId, table.status, table.expiresAt, table.createdAt),
  uniqueIndex('demo_sms_outbox_one_active_per_device_idx').on(table.organizationId, table.deviceId)
    .where(sql`${table.status} IN ('pending', 'claimed', 'ambiguous')`),
  foreignKey({ columns: [table.organizationId, table.deviceId], foreignColumns: [device.organizationId, device.id] })
    .onDelete('restrict'),
]);

export const demoSmsDeliveryAudit = sqliteTable('demo_sms_delivery_audit', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  actorUserId: text('actor_user_id').notNull().references(() => user.id, { onDelete: 'restrict' }),
  jobId: text('job_id').notNull().references(() => demoSmsOutbox.id, { onDelete: 'restrict' }),
  outcome: text('outcome').notNull(),
  createdAt: integer('created_at').notNull(),
}, (table) => [
  check('demo_sms_delivery_audit_id_check', sql`length(${table.id}) BETWEEN 1 AND 128`),
  check('demo_sms_delivery_audit_outcome_check', sql`${table.outcome} IN ('sent', 'failed')`),
  index('demo_sms_delivery_audit_created_idx').on(table.organizationId, table.createdAt, table.id),
  uniqueIndex('demo_sms_delivery_audit_job_idx').on(table.jobId),
]);

export const demoVerification = sqliteTable('demo_verification', {
  id: text('id').primaryKey(),
  organizationId: text('organization_id').notNull().references(() => organization.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  destinationHash: text('destination_hash').notNull(),
  destinationCiphertext: text('destination_ciphertext'),
  requestFingerprint: text('request_fingerprint').notNull(),
  grantHash: text('grant_hash').notNull().unique(),
  callType: text('call_type').notNull(),
  callLanguage: text('call_language').notNull(),
  consent: integer('consent').notNull(),
  consentVersion: text('consent_version').notNull(),
  consentAt: integer('consent_at').notNull(),
  status: text('status').notNull(),
  challengeVersion: integer('challenge_version').notNull(),
  latestSmsJobId: text('latest_sms_job_id').notNull().references(() => demoSmsOutbox.id, { onDelete: 'restrict' }),
  codeVerifierHash: text('code_verifier_hash').notNull(),
  codeExpiresAt: integer('code_expires_at').notNull(),
  resendAvailableAt: integer('resend_available_at').notNull(),
  attemptsRemaining: integer('attempts_remaining').notNull(),
  grantExpiresAt: integer('grant_expires_at').notNull(),
  invalidatedAt: integer('invalidated_at'),
  verifiedAt: integer('verified_at'),
  callHandoffStatus: text('call_handoff_status'),
  callHandoffReasonCode: text('call_handoff_reason_code'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  check('demo_verification_destination_hash_check', sql`length(${table.destinationHash}) = 64`),
  check('demo_verification_destination_ciphertext_check', sql`${table.destinationCiphertext} IS NULL OR length(${table.destinationCiphertext}) BETWEEN 1 AND 1024`),
  check('demo_verification_fingerprint_check', sql`length(${table.requestFingerprint}) = 64`),
  check('demo_verification_grant_hash_check', sql`length(${table.grantHash}) = 64`),
  check('demo_verification_code_hash_check', sql`length(${table.codeVerifierHash}) = 64`),
  check('demo_verification_call_type_check', sql`${table.callType} = 'order-confirmation'`),
  check('demo_verification_language_check', sql`${table.callLanguage} IN ('darija', 'arabic', 'french')`),
  check('demo_verification_consent_check', sql`${table.consent} = 1`),
  check('demo_verification_consent_version_check', sql`${table.consentVersion} = 'demo-call-consent-v1'`),
  check('demo_verification_status_check', sql`${table.status} IN ('pending_delivery', 'awaiting_code', 'verified', 'expired', 'exhausted', 'invalidated')`),
  check('demo_verification_version_check', sql`${table.challengeVersion} >= 1`),
  check('demo_verification_attempts_check', sql`${table.attemptsRemaining} BETWEEN 0 AND 5`),
  check('demo_verification_expiry_check', sql`${table.grantExpiresAt} > ${table.createdAt} AND ${table.codeExpiresAt} > ${table.createdAt}`),
  check('demo_verification_invalidation_check', sql`(${table.status} = 'invalidated' AND ${table.invalidatedAt} IS NOT NULL) OR (${table.status} <> 'invalidated' AND ${table.invalidatedAt} IS NULL)`),
  check('demo_verification_confirmation_check', sql`(${table.status} = 'verified' AND ${table.verifiedAt} IS NOT NULL AND ${table.callHandoffStatus} = 'call_unavailable' AND ${table.callHandoffReasonCode} = 'CALL_DISPATCH_DISABLED') OR (${table.status} <> 'verified' AND ${table.verifiedAt} IS NULL AND ${table.callHandoffStatus} IS NULL AND ${table.callHandoffReasonCode} IS NULL)`),
  uniqueIndex('demo_verification_one_active_destination_idx').on(table.destinationHash)
    .where(sql`${table.status} IN ('pending_delivery', 'awaiting_code')`),
  index('demo_verification_sms_job_idx').on(table.latestSmsJobId, table.challengeVersion),
  foreignKey({ columns: [table.organizationId, table.deviceId], foreignColumns: [device.organizationId, device.id] })
    .onDelete('restrict'),
]);

export const demoVerificationOperation = sqliteTable('demo_verification_operation', {
  idempotencyHash: text('idempotency_hash').primaryKey(),
  verificationId: text('verification_id').notNull().references(() => demoVerification.id, { onDelete: 'cascade' }),
  action: text('action').notNull(),
  requestFingerprint: text('request_fingerprint').notNull(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
}, (table) => [
  check('demo_verification_operation_hash_check', sql`length(${table.idempotencyHash}) = 64`),
  check('demo_verification_operation_action_check', sql`${table.action} IN ('create', 'resend', 'confirm', 'invalidate')`),
  check('demo_verification_operation_fingerprint_check', sql`length(${table.requestFingerprint}) = 64`),
  check('demo_verification_operation_expiry_check', sql`${table.expiresAt} > ${table.createdAt}`),
  index('demo_verification_operation_expiry_idx').on(table.expiresAt),
]);

export const demoVerificationPhoneLimit = sqliteTable('demo_verification_phone_limit', {
  destinationHash: text('destination_hash').primaryKey(),
  shortWindowStartedAt: integer('short_window_started_at').notNull(),
  shortWindowCount: integer('short_window_count').notNull(),
  dayWindowStartedAt: integer('day_window_started_at').notNull(),
  dayWindowCount: integer('day_window_count').notNull(),
  updatedAt: integer('updated_at').notNull(),
}, (table) => [
  check('demo_verification_phone_limit_hash_check', sql`length(${table.destinationHash}) = 64`),
  check('demo_verification_phone_limit_short_check', sql`${table.shortWindowCount} BETWEEN 1 AND 3`),
  check('demo_verification_phone_limit_day_check', sql`${table.dayWindowCount} BETWEEN 1 AND 10`),
]);

export const authSchema = { user, session, account, verification, organization, member, invitation };
