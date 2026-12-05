import { evaluateLeaseExpiry, isLeaseFenceMatch } from '@djaveb/domain/device-control';
import { z } from 'zod';
import { hasFreshCallReadiness } from './device-coordinator-call.ts';
import {
  DeviceClaimsSchema,
  DeviceCredentialHashSchema,
  isCurrentDeviceCredential,
  jsonResponse,
  LeaseRequestSchema,
} from './device-coordinator-contract.ts';

export interface DeviceLeaseState {
  leaseId: string;
  runId: string;
  generation: number;
  sessionGeneration: number;
  expiresAt: number;
}

interface DeviceLeasePresence {
  lastHeartbeatAt: number | null;
  revoked: boolean;
}

export interface LeaseOperationContext {
  storage: DurableObjectStorage;
  database: D1Database;
  claims: z.infer<typeof DeviceClaimsSchema>;
}

const presenceKey = 'presence';
const leaseKey = 'lease';
const generationKey = 'fence-generation';
const socketGenerationKey = 'socket-generation';
const heartbeatTimeoutMs = 90_000;

const parseLeaseRequest = async (request: Request) => {
  try {
    return LeaseRequestSchema.parse(await request.json());
  } catch {
    return null;
  }
};

const requestCredentialHash = (request: Request): string | null => {
  const parsed = DeviceCredentialHashSchema.safeParse(request.headers.get('x-verified-device-credential-hash'));
  return parsed.success ? parsed.data : null;
};

const isDeviceOnline = async (storage: DurableObjectStorage, now: number): Promise<'online' | 'revoked' | 'offline'> => {
  const presence = await storage.get<DeviceLeasePresence>(presenceKey);
  if (presence?.revoked) return 'revoked';
  if (presence?.lastHeartbeatAt === null || presence?.lastHeartbeatAt === undefined
    || now - presence.lastHeartbeatAt > heartbeatTimeoutMs) return 'offline';
  return 'online';
};

const currentCredential = async (
  context: LeaseOperationContext,
  request: Request,
): Promise<boolean> => {
  const credentialHash = requestCredentialHash(request);
  return credentialHash !== null && await isCurrentDeviceCredential(
    context.database, context.claims.organizationId, context.claims.deviceId, credentialHash,
  );
};

/** Fenced acquire binds the lease to the acquiring session and requires fresh call readiness. */
export const acquireDeviceLease = async (request: Request, context: LeaseOperationContext): Promise<Response> => {
  const parsed = await parseLeaseRequest(request);
  if (parsed === null) return jsonResponse({ error: 'INVALID_LEASE' }, 400);
  const now = Date.now();
  const expiry = evaluateLeaseExpiry(parsed.expiresAt, now);
  if (!expiry.valid) return jsonResponse({ error: 'INVALID_LEASE_EXPIRY' }, 400);
  if (!await currentCredential(context, request)) return jsonResponse({ error: 'DEVICE_CREDENTIAL_INVALID' }, 403);
  const result = await context.storage.transaction(async (transaction) => {
    const online = await isDeviceOnline(context.storage, now);
    if (online !== 'online') return { status: online === 'revoked' ? 'revoked' as const : 'device_offline' as const };
    const sessionGeneration = await transaction.get<number>(socketGenerationKey);
    if (sessionGeneration === undefined || parsed.sessionGeneration !== sessionGeneration) {
      return { status: 'fence_rejected' as const };
    }
    if (!await hasFreshCallReadiness(context.storage, sessionGeneration, now)) {
      return { status: 'call_readiness_required' as const };
    }
    const current = await transaction.get<DeviceLeaseState>(leaseKey);
    if (current !== undefined) {
      if (current.expiresAt <= now) return { status: 'reconciliation_required' as const };
      if (current.leaseId === parsed.leaseId && current.runId === parsed.runId
        && current.sessionGeneration === parsed.sessionGeneration) {
        return { status: 'existing' as const, lease: current };
      }
      return { status: 'busy' as const };
    }
    const generation = (await transaction.get<number>(generationKey) ?? 0) + 1;
    const lease: DeviceLeaseState = {
      leaseId: parsed.leaseId,
      runId: parsed.runId,
      generation,
      sessionGeneration: parsed.sessionGeneration,
      expiresAt: parsed.expiresAt,
    };
    await transaction.put({ [generationKey]: generation, [leaseKey]: lease });
    return { status: 'acquired' as const, lease };
  });
  if (result.status === 'fence_rejected') return jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
  const status = result.status === 'acquired' ? 201 : result.status === 'existing' ? 200
    : result.status === 'revoked' ? 403 : 409;
  return jsonResponse(result, status);
};

/** Fenced renew requires the lease, run, fence generation, and bound session to all match. */
export const renewDeviceLease = async (request: Request, context: LeaseOperationContext): Promise<Response> => {
  const parsed = await parseLeaseRequest(request);
  if (parsed === null || parsed.generation === undefined) return jsonResponse({ error: 'INVALID_LEASE' }, 400);
  const generation = parsed.generation;
  const now = Date.now();
  if (!evaluateLeaseExpiry(parsed.expiresAt, now).valid) return jsonResponse({ error: 'INVALID_LEASE_EXPIRY' }, 400);
  if (!await currentCredential(context, request)) return jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
  const renewed = await context.storage.transaction(async (transaction) => {
    if (await isDeviceOnline(context.storage, now) !== 'online') return false;
    const sessionGeneration = await transaction.get<number>(socketGenerationKey);
    if (sessionGeneration === undefined || parsed.sessionGeneration !== sessionGeneration) return false;
    const current = await transaction.get<DeviceLeaseState>(leaseKey);
    if (current === undefined || !isLeaseFenceMatch({
      leaseId: parsed.leaseId,
      runId: parsed.runId,
      generation,
      sessionGeneration: parsed.sessionGeneration,
    }, current)) return false;
    if (current.expiresAt <= now) return false;
    await transaction.put(leaseKey, { ...current, expiresAt: parsed.expiresAt });
    return true;
  });
  return renewed
    ? jsonResponse({ status: 'renewed', generation })
    : jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
};

/** Fenced release deletes only on a full fence match; mismatches fail closed without side effects. */
export const releaseDeviceLease = async (request: Request, context: LeaseOperationContext): Promise<Response> => {
  const parsed = await parseLeaseRequest(request);
  if (parsed === null || parsed.generation === undefined) return jsonResponse({ error: 'INVALID_LEASE' }, 400);
  const generation = parsed.generation;
  if (!await currentCredential(context, request)) return jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
  const released = await context.storage.transaction(async (transaction) => {
    const current = await transaction.get<DeviceLeaseState>(leaseKey);
    if (current === undefined || !isLeaseFenceMatch({
      leaseId: parsed.leaseId,
      runId: parsed.runId,
      generation,
      sessionGeneration: parsed.sessionGeneration,
    }, current)) return false;
    await transaction.delete(leaseKey);
    return true;
  });
  return released
    ? jsonResponse({ status: 'released', generation })
    : jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
};
