import {
  CallAckSchema,
  CallLifecycleSchema,
  CallReadinessSchema,
  type CallReportAckReason,
} from '@djaveb/domain/device-control';
import { DurableObject } from 'cloudflare:workers';
import { z } from 'zod';
import { getDevicePresenceResponse } from './device-coordinator-presence.ts';
import { recordDemoSmsReceipt } from '../services/demo-sms-delivery-service.ts';
import { claimNextSmsCommand, dispatchSmsToDevice, hasFreshSmsReadiness, readSmsDeviceAvailability } from './device-coordinator-sms.ts';
import { hasFreshCallReadiness, readCallDeviceAvailability, recordCallReadiness } from './device-coordinator-call.ts';
import { reconcileCommandsOnConnect, recordCallAck, recordCallLifecycle } from './device-coordinator-call-reports.ts';
import { acquireDeviceLease, releaseDeviceLease, renewDeviceLease } from './device-coordinator-lease.ts';
import { invalidateDeviceSession, revokeDeviceSession } from './device-coordinator-revocation.ts';
import {
  deviceClaims,
  DeviceClaimsSchema,
  DeviceCredentialHashSchema,
  HeartbeatSchema,
  jsonResponse,
  isCurrentDeviceCredential,
  SmsReadinessSchema,
  SmsReceiptSchema,
} from './device-coordinator-contract.ts';

interface DeviceCoordinatorEnvironment { DB: D1Database; BETTER_AUTH_SECRET?: string }

export interface DevicePresence {
  lastHeartbeatAt: number | null;
  lastSequence: number;
  revoked: boolean;
}

interface CallReportReceipt {
  type: 'call_ack_ack' | 'call_lifecycle_ack';
  commandId: string;
  recorded: boolean;
  reason: CallReportAckReason;
}

const presenceKey = 'presence';
const socketGenerationKey = 'socket-generation';

export { deviceCoordinatorName } from './device-coordinator-contract.ts';

export class DeviceCoordinator extends DurableObject<DeviceCoordinatorEnvironment> {
  fetch = async (request: Request): Promise<Response> => {
    const claims = deviceClaims(request, this.ctx.id.name ?? '');
    if (claims === null) return jsonResponse({ error: 'DEVICE_SCOPE_INVALID' }, 403);
    const url = new URL(request.url);
    if (url.pathname === '/connect' && request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const credentialHash = DeviceCredentialHashSchema.safeParse(request.headers.get('x-verified-device-credential-hash'));
      if (!credentialHash.success || !(await isCurrentDeviceCredential(this.env.DB, claims.organizationId, claims.deviceId, credentialHash.data))) {
        return jsonResponse({ error: 'DEVICE_REVOKED_OR_MISSING' }, 403);
      }
      return this.connectDevice(request, claims, credentialHash.data);
    }
    if (request.method === 'GET' && url.pathname === '/presence') return this.readPresence();
    if (request.method === 'GET' && url.pathname === '/sms/availability') {
      return readSmsDeviceAvailability(this.ctx.storage, this.ctx.getWebSockets(), this.ctx.id.name, claims,
        (organizationId, deviceId, credentialHash) => isCurrentDeviceCredential(this.env.DB, organizationId, deviceId, credentialHash));
    }
    if (request.method === 'GET' && url.pathname === '/call/availability') {
      const availability = await readCallDeviceAvailability(this.ctx.storage, this.ctx.getWebSockets(), this.ctx.id.name, claims,
        (organizationId, deviceId, credentialHash) => isCurrentDeviceCredential(this.env.DB, organizationId, deviceId, credentialHash));
      return Response.json(availability);
    }
    if (request.method === 'POST' && url.pathname === '/sms/dispatch') {
      return dispatchSmsToDevice(request, {
        storage: this.ctx.storage,
        sockets: this.ctx.getWebSockets(),
        coordinatorName: this.ctx.id.name,
        claims,
        environment: this.env,
        isCurrentCredential: (organizationId, deviceId, credentialHash) => isCurrentDeviceCredential(this.env.DB, organizationId, deviceId, credentialHash),
      });
    }
    if (request.method === 'POST' && url.pathname === '/lease/acquire') {
      return acquireDeviceLease(request, { storage: this.ctx.storage, database: this.env.DB, claims });
    }
    if (request.method === 'POST' && url.pathname === '/lease/renew') {
      return renewDeviceLease(request, { storage: this.ctx.storage, database: this.env.DB, claims });
    }
    if (request.method === 'POST' && url.pathname === '/lease/release') {
      return releaseDeviceLease(request, { storage: this.ctx.storage, database: this.env.DB, claims });
    }
    if (request.method === 'POST' && url.pathname === '/credential-rotated') {
      return invalidateDeviceSession(this.ctx.storage, this.ctx.getWebSockets());
    }
    if (request.method === 'POST' && url.pathname === '/revoke') {
      return revokeDeviceSession(this.ctx.storage, this.ctx.getWebSockets());
    }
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
    const heartbeat = HeartbeatSchema.safeParse(input);
    const receipt = SmsReceiptSchema.safeParse(input);
    const readiness = SmsReadinessSchema.safeParse(input);
    const callReadiness = CallReadinessSchema.safeParse(input);
    const callAck = CallAckSchema.safeParse(input);
    const callLifecycle = CallLifecycleSchema.safeParse(input);
    if (!heartbeat.success && !receipt.success && !readiness.success
      && !callReadiness.success && !callAck.success && !callLifecycle.success) {
      socket.close(1008, 'Message is invalid.');
      return;
    }
    const deviceIsActive = await isCurrentDeviceCredential(
      this.env.DB, attachedClaims.data.organizationId, attachedClaims.data.deviceId, credentialHash.data,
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
      if (presence.revoked || (heartbeat.success && heartbeat.data.sequence <= presence.lastSequence)) return null;
      if (readiness.success) {
        const previousReadiness = await transaction.get<{ sequence: number; sessionGeneration: number }>('sms-readiness');
        if (previousReadiness?.sessionGeneration === socketSessionGeneration
          && readiness.data.sequence <= previousReadiness.sequence) return null;
        await transaction.put('sms-readiness', {
          ready: readiness.data.simSlotIndex === 0
            && readiness.data.carrierLabel.trim().toLowerCase() === 'djezzy'
            && readiness.data.sendSmsPermission === 'granted'
            && readiness.data.selectedSubscriptionActive,
          sessionGeneration: socketSessionGeneration,
          sequence: readiness.data.sequence,
          updatedAt: Date.now(),
        });
      }
      let callReceipt: CallReportReceipt | null = null;
      if (callReadiness.success) {
        const stored = await recordCallReadiness(transaction, socketSessionGeneration, callReadiness.data, Date.now());
        if (stored === 'stale') return null;
      }
      if (callAck.success) {
        const decision = await recordCallAck(transaction, socketSessionGeneration, callAck.data, Date.now());
        callReceipt = {
          type: 'call_ack_ack', commandId: callAck.data.commandId,
          recorded: decision.recorded, reason: decision.reason,
        };
      }
      if (callLifecycle.success) {
        const decision = await recordCallLifecycle(transaction, socketSessionGeneration, callLifecycle.data, Date.now());
        callReceipt = {
          type: 'call_lifecycle_ack', commandId: callLifecycle.data.commandId,
          recorded: decision.recorded, reason: decision.reason,
        };
      }
      const updated = {
        ...presence,
        lastHeartbeatAt: Date.now(),
        lastSequence: heartbeat.success ? heartbeat.data.sequence : presence.lastSequence,
      };
      await transaction.put(presenceKey, updated);
      return { lastHeartbeatAt: updated.lastHeartbeatAt, callReceipt };
    });
    if (result === null) {
      socket.close(1008, 'Device is revoked or heartbeat is stale.');
      return;
    }
    if (receipt.success) {
      const accepted = await recordDemoSmsReceipt(this.env, receipt.data.jobId, attachedClaims.data.organizationId,
        attachedClaims.data.deviceId, receipt.data.result);
      socket.send(JSON.stringify({ type: 'sms_receipt_ack', jobId: receipt.data.jobId, accepted }));
      return;
    }
    if (readiness.success) {
      const current = await hasFreshSmsReadiness(this.ctx.storage, socketSessionGeneration);
      socket.send(JSON.stringify({ type: 'sms_readiness_ack', sequence: readiness.data.sequence, ready: current }));
      return;
    }
    if (callReadiness.success) {
      const current = await hasFreshCallReadiness(this.ctx.storage, socketSessionGeneration);
      socket.send(JSON.stringify({
        type: 'call_readiness_ack', protocolVersion: 1, sequence: callReadiness.data.sequence, ready: current,
      }));
      return;
    }
    if (result.callReceipt !== null) {
      socket.send(JSON.stringify({ protocolVersion: 1, ...result.callReceipt }));
      return;
    }
    if (!heartbeat.success) {
      socket.close(1008, 'Message is invalid.');
      return;
    }
    socket.send(JSON.stringify({ type: 'heartbeat_ack', sequence: heartbeat.data.sequence, lastHeartbeatAt: result.lastHeartbeatAt, state: 'checking' }));
    if (!await hasFreshSmsReadiness(this.ctx.storage, socketSessionGeneration)) return;
    const command = await claimNextSmsCommand(this.env, attachedClaims.data.organizationId, attachedClaims.data.deviceId);
    if (command !== null) socket.send(JSON.stringify(command));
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
      await transaction.delete('sms-readiness');
      await transaction.delete('call-readiness');
      await reconcileCommandsOnConnect(transaction, nextGeneration, Date.now());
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

}
