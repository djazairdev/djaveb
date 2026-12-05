import { callPresenceTimeoutMs, type CallReadiness } from '@djaveb/domain/device-control';
import { isCallDeviceQuarantined } from './device-coordinator-call-reports.ts';

export interface CallDeviceClaims {
  organizationId: string;
  deviceId: string;
}

export interface CallDevicePresence {
  lastHeartbeatAt: number | null;
  revoked: boolean;
}

export interface CallReadinessRecord {
  ready: boolean;
  quarantined: boolean;
  sessionGeneration: number;
  sequence: number;
  updatedAt: number;
}

export interface CallLeaseState {
  leaseId: string;
  runId: string;
  generation: number;
  sessionGeneration: number;
  expiresAt: number;
}

export interface CallAvailability {
  available: boolean;
  presenceFresh: boolean;
  ready: boolean;
  quarantined: boolean;
  sessionGeneration: number | null;
  lease: CallLeaseState | null;
}

const callReadinessKey = 'call-readiness';
const presenceKey = 'presence';
const leaseKey = 'lease';
const socketGenerationKey = 'socket-generation';

/** v1 ready means every dial-path gate true and the durable quarantine flag clear. */
export const isCallReadinessReady = (readiness: CallReadiness): boolean =>
  readiness.shizukuReady && readiness.simReady && readiness.cellularService
  && readiness.idleNoActiveCall && readiness.controllerIdle && !readiness.quarantined;

/** Monotonic call-readiness sequence per session generation; stale or replayed reports are refused. */
export const recordCallReadiness = async (
  transaction: DurableObjectTransaction,
  sessionGeneration: number,
  readiness: CallReadiness,
  now: number,
): Promise<'recorded' | 'stale'> => {
  const previous = await transaction.get<CallReadinessRecord>(callReadinessKey);
  if (previous?.sessionGeneration === sessionGeneration && readiness.sequence <= previous.sequence) {
    return 'stale';
  }
  await transaction.put(callReadinessKey, {
    ready: isCallReadinessReady(readiness),
    quarantined: readiness.quarantined,
    sessionGeneration,
    sequence: readiness.sequence,
    updatedAt: now,
  } satisfies CallReadinessRecord);
  return 'recorded';
};

/** Fresh readiness for the current session generation, mirroring the SMS readiness pattern. */
export const hasFreshCallReadiness = async (
  storage: DurableObjectStorage,
  sessionGeneration: number,
  now = Date.now(),
): Promise<boolean> => {
  const readiness = await storage.get<CallReadinessRecord>(callReadinessKey);
  return readiness?.ready === true && readiness.sessionGeneration === sessionGeneration
    && now - readiness.updatedAt <= callPresenceTimeoutMs;
};

const parseSocketAttachment = (socket: WebSocket): Record<string, unknown> | null => {
  const attachment: unknown = socket.deserializeAttachment();
  return typeof attachment === 'object' && attachment !== null ? attachment as Record<string, unknown> : null;
};

const hasLiveCredentialedSocket = async (
  sockets: WebSocket[],
  coordinatorName: string | undefined,
  claims: CallDeviceClaims,
  generation: number,
  isCurrentCredential: (organizationId: string, deviceId: string, credentialHash: string) => Promise<boolean>,
): Promise<boolean> => {
  for (const socket of sockets) {
    const attachment = parseSocketAttachment(socket);
    const credentialHash = attachment?.credentialHash;
    if (attachment !== null && attachment.coordinatorName === coordinatorName
      && attachment.organizationId === claims.organizationId && attachment.deviceId === claims.deviceId
      && attachment.sessionGeneration === generation && typeof credentialHash === 'string'
      && /^[a-f0-9]{64}$/.test(credentialHash)
      && await isCurrentCredential(claims.organizationId, claims.deviceId, credentialHash)) {
      return true;
    }
  }
  return false;
};

/** Read-only call availability for the disabled dispatch gate; quarantined devices are unavailable. */
export const readCallDeviceAvailability = async (
  storage: DurableObjectStorage,
  sockets: WebSocket[],
  coordinatorName: string | undefined,
  claims: CallDeviceClaims,
  isCurrentCredential: (organizationId: string, deviceId: string, credentialHash: string) => Promise<boolean>,
  now = Date.now(),
): Promise<CallAvailability> => {
  const presence = await storage.get<CallDevicePresence>(presenceKey);
  const generation = await storage.get<number>(socketGenerationKey);
  const lease = await storage.get<CallLeaseState>(leaseKey) ?? null;
  if (presence?.revoked || presence?.lastHeartbeatAt === null || presence?.lastHeartbeatAt === undefined
    || now - presence.lastHeartbeatAt > callPresenceTimeoutMs) {
    return {
      available: false,
      presenceFresh: false,
      ready: false,
      quarantined: await isCallDeviceQuarantined(storage),
      sessionGeneration: generation ?? null,
      lease,
    };
  }
  if (generation === undefined || !await hasFreshCallReadiness(storage, generation, now)) {
    return {
      available: false,
      presenceFresh: true,
      ready: false,
      quarantined: await isCallDeviceQuarantined(storage),
      sessionGeneration: generation ?? null,
      lease,
    };
  }
  const quarantined = await isCallDeviceQuarantined(storage);
  const live = await hasLiveCredentialedSocket(sockets, coordinatorName, claims, generation, isCurrentCredential);
  return {
    available: live && !quarantined,
    presenceFresh: true,
    ready: true,
    quarantined,
    sessionGeneration: generation,
    lease,
  };
};
