import { IdentifierSchema } from '@djaveb/core';
import { z } from 'zod';

export const CallProtocolVersionSchema = z.literal(1);

export const CallCommandActionSchema = z.enum(['dial', 'end']);

export const CallEndCauseSchema = z.enum(['REMOTE_STOP', 'RUN_CANCELLED', 'LEASE_LOST']);

export const CallCommandSchema = z.object({
  type: z.literal('call_command'),
  protocolVersion: CallProtocolVersionSchema,
  command: CallCommandActionSchema,
  commandId: IdentifierSchema,
  runId: IdentifierSchema,
  expiresAt: z.number().int().positive().safe(),
  sessionGeneration: z.number().int().positive().safe(),
  leaseId: IdentifierSchema,
  leaseGeneration: z.number().int().positive().safe(),
  endCause: CallEndCauseSchema.optional(),
}).strict().superRefine((value, context) => {
  if (value.command === 'end' && value.endCause === undefined) {
    context.addIssue({ code: 'custom', path: ['endCause'], message: 'end commands carry an end cause.' });
  }
  if (value.command === 'dial' && value.endCause !== undefined) {
    context.addIssue({ code: 'custom', path: ['endCause'], message: 'dial commands carry no end cause.' });
  }
});

export const CallReadinessSchema = z.object({
  type: z.literal('call_readiness'),
  protocolVersion: CallProtocolVersionSchema,
  sequence: z.number().int().nonnegative().safe(),
  shizukuReady: z.boolean(),
  simReady: z.boolean(),
  cellularService: z.boolean(),
  idleNoActiveCall: z.boolean(),
  controllerIdle: z.boolean(),
  quarantined: z.boolean(),
}).strict();

export const CallAckOutcomeSchema = z.enum(['accepted', 'rejected_before_action', 'ambiguous']);

export const CallRejectReasonSchema = z.enum([
  'EXPIRED', 'STALE_SESSION', 'STALE_LEASE', 'SCOPE_MISMATCH',
  'NOT_READY', 'BUSY_ACTIVE_CALL', 'INVALID_TRANSITION',
  'QUARANTINED', 'M20_REJECTED', 'INTERNAL_ERROR',
]);

export const CallDeviceStateSchema = z.enum([
  'idle', 'dialing', 'ringing', 'answered', 'busy', 'unanswered',
  'terminating', 'ended', 'cleanup_confirmed', 'cleanup_unconfirmed',
  'failed', 'ambiguous', 'quarantined',
]);

export const CallAckSchema = z.object({
  type: z.literal('call_ack'),
  protocolVersion: CallProtocolVersionSchema,
  commandId: IdentifierSchema,
  runId: IdentifierSchema,
  leaseId: IdentifierSchema,
  leaseGeneration: z.number().int().positive().safe(),
  sessionGeneration: z.number().int().positive().safe(),
  outcome: CallAckOutcomeSchema,
  reasonCode: CallRejectReasonSchema.optional(),
  observedState: CallDeviceStateSchema,
}).strict().superRefine((value, context) => {
  if (value.outcome === 'rejected_before_action' && value.reasonCode === undefined) {
    context.addIssue({ code: 'custom', path: ['reasonCode'], message: 'rejections carry a reason code.' });
  }
});

export const CallLifecycleSchema = z.object({
  type: z.literal('call_lifecycle'),
  protocolVersion: CallProtocolVersionSchema,
  commandId: IdentifierSchema,
  runId: IdentifierSchema,
  leaseId: IdentifierSchema,
  leaseGeneration: z.number().int().positive().safe(),
  sessionGeneration: z.number().int().positive().safe(),
  fromState: CallDeviceStateSchema,
  toState: CallDeviceStateSchema,
  observedAt: z.number().int().nonnegative().safe(),
}).strict();

export const CallReadinessAckSchema = z.object({
  type: z.literal('call_readiness_ack'),
  protocolVersion: CallProtocolVersionSchema,
  sequence: z.number().int().nonnegative().safe(),
  ready: z.boolean(),
}).strict();

export const CallReportAckReasonSchema = z.enum([
  'OK', 'STALE_SESSION', 'STALE_LEASE', 'UNKNOWN_COMMAND',
  'SCOPE_MISMATCH', 'INVALID_TRANSITION', 'CONFLICT',
]);

export const CallReportAckSchema = z.object({
  type: z.enum(['call_ack_ack', 'call_lifecycle_ack']),
  protocolVersion: CallProtocolVersionSchema,
  commandId: IdentifierSchema,
  recorded: z.boolean(),
  reason: CallReportAckReasonSchema.optional(),
}).strict();

export const CallDeviceMessageSchema = z.discriminatedUnion('type', [
  CallReadinessSchema,
  CallAckSchema,
  CallLifecycleSchema,
]);

export type CallCommand = z.infer<typeof CallCommandSchema>;
export type CallReadiness = z.infer<typeof CallReadinessSchema>;
export type CallAckOutcome = z.infer<typeof CallAckOutcomeSchema>;
export type CallRejectReason = z.infer<typeof CallRejectReasonSchema>;
export type CallDeviceState = z.infer<typeof CallDeviceStateSchema>;
export type CallAck = z.infer<typeof CallAckSchema>;
export type CallLifecycle = z.infer<typeof CallLifecycleSchema>;
export type CallReadinessAck = z.infer<typeof CallReadinessAckSchema>;
export type CallReportAckReason = z.infer<typeof CallReportAckReasonSchema>;
export type CallReportAck = z.infer<typeof CallReportAckSchema>;
export type CallDeviceMessage = z.infer<typeof CallDeviceMessageSchema>;
