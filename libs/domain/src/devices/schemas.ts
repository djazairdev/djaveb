import { IdentifierSchema } from '@djaveb/core';
import { z } from 'zod';

const OpaqueCredentialSchema = z.string().min(48).max(96).regex(/^[A-Za-z0-9_-]+$/);

export const TrialEnrollmentRequestSchema = z.object({}).strict();

export const TrialEnrollmentSchema = z.object({
  organizationId: IdentifierSchema,
  enrolledBy: IdentifierSchema,
  status: z.literal('enrolled'),
  allowance: z.object({
    status: z.literal('unavailable'),
    reason: z.literal('quota_source_unavailable'),
  }).strict(),
  createdAt: z.number().int().nonnegative().safe(),
}).strict();

export const TrialEnrollmentResponseSchema = z.object({
  enrollment: TrialEnrollmentSchema.nullable(),
}).strict();

export const CreateDevicePairingTokenRequestSchema = z.object({
  operatorPairingCode: OpaqueCredentialSchema.optional(),
}).strict();

export const DevicePairingTokenResponseSchema = z.union([
  z.object({
    pairingToken: OpaqueCredentialSchema,
    expiresAt: z.number().int().positive().safe(),
  }).strict(),
  z.object({
    expiresAt: z.number().int().positive().safe(),
    registration: z.enum(['created', 'existing']),
  }).strict(),
]);

export const EnrollDeviceRequestSchema = z.object({
  pairingToken: OpaqueCredentialSchema,
  displayName: z.string().trim().min(1).max(64),
  model: z.string().trim().max(128).optional(),
  osBuild: z.string().trim().max(64).optional(),
  appVersion: z.string().trim().max(64).optional(),
}).strict();

export const DeviceSummarySchema = z.object({
  id: IdentifierSchema,
  displayName: z.string().min(1).max(64),
  model: z.string().max(128).nullable(),
  osBuild: z.string().max(64).nullable(),
  appVersion: z.string().max(64).nullable(),
  state: z.enum(['paired', 'checking', 'ready', 'busy', 'paused', 'blocked', 'offline', 'revoked']),
  capabilityStatus: z.literal('unknown'),
  pairedAt: z.number().int().nonnegative().safe(),
  lastSeenAt: z.number().int().nonnegative().safe().nullable(),
  revokedAt: z.number().int().nonnegative().safe().nullable(),
}).strict();

export const DeviceListResponseSchema = z.object({
  devices: z.array(DeviceSummarySchema).max(100),
}).strict();

export const DeviceResponseSchema = z.object({ device: DeviceSummarySchema }).strict();

export const DeviceEnrollmentResponseSchema = z.object({
  device: DeviceSummarySchema,
  deviceToken: OpaqueCredentialSchema,
}).strict();

export const DeviceCredentialResponseSchema = z.object({
  deviceId: IdentifierSchema,
  deviceToken: OpaqueCredentialSchema,
}).strict();

export const DeviceCredentialRequestSchema = z.object({}).strict();

export const DevicePresenceSchema = z.object({
  state: z.enum(['checking', 'offline', 'revoked']),
  lastHeartbeatAt: z.number().int().nonnegative().safe().nullable(),
  capabilityStatus: z.literal('unknown'),
  activeConnections: z.number().int().nonnegative().safe(),
}).strict();

export type TrialEnrollment = z.infer<typeof TrialEnrollmentSchema>;
export type DeviceSummary = z.infer<typeof DeviceSummarySchema>;
export type EnrollDeviceRequest = z.infer<typeof EnrollDeviceRequestSchema>;
