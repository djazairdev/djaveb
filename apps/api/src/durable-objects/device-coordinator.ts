import { DurableObject } from 'cloudflare:workers';
import { createTrialDeviceRepository } from '@djaveb/db/repositories';
import { z } from 'zod';
import { getDevicePresenceResponse } from './device-coordinator-presence.ts';

const DeviceClaimsSchema = z.object({
  organizationId: z.string().min(1).max(128),
  deviceId: z.string().min(1).max(128),
}).strict();
const DeviceCredentialHashSchema = z.string().regex(/^[a-f0-9]{64}$/);

const HeartbeatSchema = z.object({ type: z.literal('heartbeat'), sequence: z.number().int().nonnegative().safe() }).strict();
const LeaseRequestSchema = z.object({
  leaseId: z.string().min(1).max(128),
  runId: z.string().min(1).max(128),
  expiresAt: z.number().int().positive().safe(),
  generation: z.number().int().positive().safe().optional(),
}).strict();

interface DeviceCoordinatorEnvironment { DB: D1Database }

interface DevicePresence {
  lastHeartbeatAt: number | null;
  lastSequence: number;
  revoked: boolean;
}

interface DeviceLease {
  leaseId: string;
  runId: string;
  generation: number;
  expiresAt: number;
}

const presenceKey = 'presence';
const leaseKey = 'lease';
const generationKey = 'fence-generation';
const socketGenerationKey = 'socket-generation';
const heartbeatTimeoutMs = 90_000;
const maximumLeaseDurationMs = 60_000;

export const deviceCoordinatorName = (organizationId: string, deviceId: string): string =>
  `device:${organizationId}:${deviceId}`;

const jsonResponse = (body: unknown, status = 200): Response => Response.json(body, { status });

const deviceClaims = (request: Request, durableObjectName: string) => {
  const parsed = DeviceClaimsSchema.safeParse({
    organizationId: request.headers.get('x-verified-organization'),
    deviceId: request.headers.get('x-verified-device'),
  });
  return parsed.success && deviceCoordinatorName(parsed.data.organizationId, parsed.data.deviceId) === durableObjectName
    ? parsed.data
    : null;
};

export class DeviceCoordinator extends DurableObject<DeviceCoordinatorEnvironment> {
  fetch = async (request: Request): Promise<Response> => {
    const claims = deviceClaims(request, this.ctx.id.name ?? '');
    if (claims === null) return jsonResponse({ error: 'DEVICE_SCOPE_INVALID' }, 403);
    const url = new URL(request.url);
    if (url.pathname === '/connect' && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const credentialHash = DeviceCredentialHashSchema.safeParse(request.headers.get('x-verified-device-credential-hash'));
      if (!credentialHash.success || !(await this.isCurrentCredential(claims.organizationId, claims.deviceId, credentialHash.data))) {
        return jsonResponse({ error: 'DEVICE_REVOKED_OR_MISSING' }, 403);
      }
      return this.connectDevice(request, claims, credentialHash.data);
    }
    if (request.method === 'GET' && url.pathname === '/presence') return this.readPresence();
    if (request.method === 'POST' && url.pathname === '/lease/acquire') return this.acquireLease(request, claims);
    if (request.method === 'POST' && url.pathname === '/lease/renew') return this.renewLease(request, claims);
    if (request.method === 'POST' && url.pathname === '/lease/release') return this.releaseLease(request, claims);
    if (request.method === 'POST' && url.pathname === '/credential-rotated') return this.invalidateDeviceSession();
    if (request.method === 'POST' && url.pathname === '/revoke') return this.revokeDevice();
    return jsonResponse({ error: 'NOT_FOUND' }, 404);
  };

  webSocketMessage = async (socket: WebSocket, message: string | ArrayBuffer): Promise<void> => {
    const attachment = socket.deserializeAttachment() as {
      coordinatorName?: unknown; organizationId?: unknown; deviceId?: unknown;
      credentialHash?: unknown; sessionGeneration?: unknown;
    } | null;
    const socketSessionGeneration = attachment?.sessionGeneration;
    const attachedClaims = DeviceClaimsSchema.safeParse({
      organizationId: attachment?.organizationId,
      deviceId: attachment?.deviceId,
    });
    const credentialHash = DeviceCredentialHashSchema.safeParse(attachment?.credentialHash);
    if (attachment?.coordinatorName !== this.ctx.id.name || typeof socketSessionGeneration !== 'number'
      || !attachedClaims.success || !credentialHash.success) {
      socket.close(1008, 'Device session is invalid.');
      return;
    }
    if (typeof message !== 'string' || message.length > 512) {
      socket.close(1009, 'Message is too large.');
      return;
    }
    let input: unknown;
    try {
      input = JSON.parse(message);
    } catch {
      socket.close(1008, 'Message is invalid.');
      return;
    }
    const parsed = HeartbeatSchema.safeParse(input);
    if (!parsed.success) {
      socket.close(1008, 'Message is invalid.');
      return;
    }
    const deviceIsActive = await this.isCurrentCredential(
      attachedClaims.data.organizationId, attachedClaims.data.deviceId, credentialHash.data,
    );
    if (!deviceIsActive) {
      socket.close(1008, 'Device is revoked or unavailable.');
      return;
    }
    const result = await this.ctx.storage.transaction(async (transaction) => {
      const sessionGeneration = await transaction.get<number>(socketGenerationKey);
      if (socketSessionGeneration !== sessionGeneration) return null;
      const presence = await transaction.get<DevicePresence>(presenceKey) ?? {
        lastHeartbeatAt: null, lastSequence: -1, revoked: false,
      };
      if (presence.revoked || parsed.data.sequence <= presence.lastSequence) return null;
      const updated = { ...presence, lastHeartbeatAt: Date.now(), lastSequence: parsed.data.sequence };
      await transaction.put(presenceKey, updated);
      return updated.lastHeartbeatAt;
    });
    if (result === null) {
      socket.close(1008, 'Device is revoked or heartbeat is stale.');
      return;
    }
    socket.send(JSON.stringify({ type: 'heartbeat_ack', sequence: parsed.data.sequence, lastHeartbeatAt: result, state: 'checking' }));
  };

  webSocketClose = async (socket: WebSocket): Promise<void> => {
    socket.close();
  };

  private connectDevice = async (
    request: Request,
    claims: z.infer<typeof DeviceClaimsSchema>,
    credentialHash: string,
  ): Promise<Response> => {
    const sessionGeneration = await this.ctx.storage.transaction(async (transaction) => {
      const presence = await transaction.get<DevicePresence>(presenceKey);
      if (presence?.revoked) return null;
      const nextGeneration = (await transaction.get<number>(socketGenerationKey) ?? 0) + 1;
      const presenceState: DevicePresence = { lastHeartbeatAt: null, lastSequence: -1, revoked: false };
      await transaction.put({ [socketGenerationKey]: nextGeneration, [presenceKey]: presenceState });
      return nextGeneration;
    });
    if (sessionGeneration === null) return jsonResponse({ error: 'DEVICE_REVOKED' }, 403);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    for (const socket of this.ctx.getWebSockets()) socket.close(1012, 'A newer device connection replaced this one.');
    server.serializeAttachment({
      coordinatorName: this.ctx.id.name,
      organizationId: claims.organizationId,
      deviceId: claims.deviceId,
      credentialHash,
      sessionGeneration,
    });
    this.ctx.acceptWebSocket(server, [`device:${claims.deviceId}`]);
    return new Response(null, { status: 101, webSocket: client });
  };

  private readPresence = (): Promise<Response> =>
    getDevicePresenceResponse(this.ctx.storage, this.ctx.getWebSockets().length);

  private acquireLease = async (request: Request, claims: z.infer<typeof DeviceClaimsSchema>): Promise<Response> => {
    const parsed = await this.parseLeaseRequest(request);
    if (parsed === null) return jsonResponse({ error: 'INVALID_LEASE' }, 400);
    const now = Date.now();
    if (parsed.expiresAt <= now || parsed.expiresAt - now > maximumLeaseDurationMs) {
      return jsonResponse({ error: 'INVALID_LEASE_EXPIRY' }, 400);
    }
    const credentialHash = this.requestCredentialHash(request);
    if (credentialHash === null || !(await this.isCurrentCredential(claims.organizationId, claims.deviceId, credentialHash))) {
      return jsonResponse({ error: 'DEVICE_CREDENTIAL_INVALID' }, 403);
    }
    const result = await this.ctx.storage.transaction(async (transaction) => {
      const presence = await transaction.get<DevicePresence>(presenceKey);
      if (presence?.revoked) return { status: 'revoked' as const };
      if (presence?.lastHeartbeatAt === null || presence?.lastHeartbeatAt === undefined || now - presence.lastHeartbeatAt > heartbeatTimeoutMs) {
        return { status: 'device_offline' as const };
      }
      const current = await transaction.get<DeviceLease>(leaseKey);
      if (current !== undefined) {
        if (current.expiresAt <= now) return { status: 'reconciliation_required' as const };
        if (current.leaseId === parsed.leaseId && current.runId === parsed.runId) return { status: 'existing' as const, lease: current };
        return { status: 'busy' as const };
      }
      const generation = (await transaction.get<number>(generationKey) ?? 0) + 1;
      const lease = { leaseId: parsed.leaseId, runId: parsed.runId, generation, expiresAt: parsed.expiresAt };
      await transaction.put({ [generationKey]: generation, [leaseKey]: lease });
      return { status: 'acquired' as const, lease };
    });
    const status = result.status === 'acquired' ? 201 : result.status === 'existing' ? 200 : result.status === 'revoked' ? 403 : 409;
    return jsonResponse(result, status);
  };

  private renewLease = async (request: Request, claims: z.infer<typeof DeviceClaimsSchema>): Promise<Response> => {
    const parsed = await this.parseLeaseRequest(request);
    if (parsed === null || parsed.generation === undefined) return jsonResponse({ error: 'INVALID_LEASE' }, 400);
    const now = Date.now();
    if (parsed.expiresAt <= now || parsed.expiresAt - now > maximumLeaseDurationMs) return jsonResponse({ error: 'INVALID_LEASE_EXPIRY' }, 400);
    const credentialHash = this.requestCredentialHash(request);
    if (credentialHash === null || !(await this.isCurrentCredential(claims.organizationId, claims.deviceId, credentialHash))) {
      return jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
    }
    const result = await this.ctx.storage.transaction(async (transaction) => {
      const presence = await transaction.get<DevicePresence>(presenceKey);
      if (presence?.revoked || presence?.lastHeartbeatAt === null || presence?.lastHeartbeatAt === undefined
        || now - presence.lastHeartbeatAt > heartbeatTimeoutMs) return false;
      const current = await transaction.get<DeviceLease>(leaseKey);
      if (current === undefined || current.leaseId !== parsed.leaseId || current.runId !== parsed.runId || current.generation !== parsed.generation) return false;
      if (current.expiresAt <= now) return false;
      await transaction.put(leaseKey, { ...current, expiresAt: parsed.expiresAt });
      return true;
    });
    return jsonResponse(result ? { status: 'renewed', generation: parsed.generation } : { error: 'LEASE_FENCE_REJECTED' }, result ? 200 : 409);
  };

  private releaseLease = async (request: Request, claims: z.infer<typeof DeviceClaimsSchema>): Promise<Response> => {
    const parsed = await this.parseLeaseRequest(request);
    if (parsed === null || parsed.generation === undefined) return jsonResponse({ error: 'INVALID_LEASE' }, 400);
    const credentialHash = this.requestCredentialHash(request);
    if (credentialHash === null || !(await this.isCurrentCredential(claims.organizationId, claims.deviceId, credentialHash))) {
      return jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
    }
    const released = await this.ctx.storage.transaction(async (transaction) => {
      const current = await transaction.get<DeviceLease>(leaseKey);
      if (current === undefined || current.leaseId !== parsed.leaseId || current.runId !== parsed.runId || current.generation !== parsed.generation) return false;
      await transaction.delete(leaseKey);
      return true;
    });
    return released ? jsonResponse({ status: 'released', generation: parsed.generation }) : jsonResponse({ error: 'LEASE_FENCE_REJECTED' }, 409);
  };

  private revokeDevice = async (): Promise<Response> => {
    await this.ctx.storage.transaction(async (transaction) => {
      const presence = await transaction.get<DevicePresence>(presenceKey) ?? {
        lastHeartbeatAt: null, lastSequence: -1, revoked: false,
      };
      const generation = (await transaction.get<number>(generationKey) ?? 0) + 1;
      const socketGeneration = (await transaction.get<number>(socketGenerationKey) ?? 0) + 1;
      await transaction.put({
        [presenceKey]: { ...presence, revoked: true },
        [generationKey]: generation,
        [socketGenerationKey]: socketGeneration,
      });
      await transaction.delete(leaseKey);
    });
    for (const socket of this.ctx.getWebSockets()) socket.close(1008, 'Device is revoked.');
    return jsonResponse({ status: 'revoked' });
  };

  private invalidateDeviceSession = async (): Promise<Response> => {
    await this.ctx.storage.transaction(async (transaction) => {
      const generation = (await transaction.get<number>(generationKey) ?? 0) + 1;
      const socketGeneration = (await transaction.get<number>(socketGenerationKey) ?? 0) + 1;
      await transaction.put({
        [presenceKey]: { lastHeartbeatAt: null, lastSequence: -1, revoked: false } satisfies DevicePresence,
        [generationKey]: generation,
        [socketGenerationKey]: socketGeneration,
      });
      await transaction.delete(leaseKey);
    });
    for (const socket of this.ctx.getWebSockets()) socket.close(1012, 'Device credentials rotated.');
    return jsonResponse({ status: 'invalidated' });
  };

  private parseLeaseRequest = async (request: Request) => {
    try {
      return LeaseRequestSchema.parse(await request.json());
    } catch {
      return null;
    }
  };

  private requestCredentialHash = (request: Request): string | null => {
    const parsed = DeviceCredentialHashSchema.safeParse(request.headers.get('x-verified-device-credential-hash'));
    return parsed.success ? parsed.data : null;
  };

  private isCurrentCredential = async (
    organizationId: string,
    deviceId: string,
    credentialHash: string,
  ): Promise<boolean> => {
    try {
      return await createTrialDeviceRepository(this.env.DB)
        .isCurrentDeviceCredential(organizationId, deviceId, credentialHash);
    } catch {
      return false;
    }
  };
}
