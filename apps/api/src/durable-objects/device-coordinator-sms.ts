import { claimDemoSmsCommand } from '../services/demo-sms-delivery-service.ts';

export interface SmsDeviceClaims {
  organizationId: string;
  deviceId: string;
}

export interface SmsCoordinatorEnvironment {
  DB: D1Database;
  BETTER_AUTH_SECRET?: string;
}

export interface SmsDevicePresence {
  lastHeartbeatAt: number | null;
  revoked: boolean;
}

export interface SmsReadiness {
  ready: boolean;
  sessionGeneration: number;
  sequence: number;
  updatedAt: number;
}

export const smsDeviceHeartbeatTimeoutMs = 90_000;

export const hasFreshSmsReadiness = async (
  storage: DurableObjectStorage,
  sessionGeneration: number,
  now = Date.now(),
): Promise<boolean> => {
  const readiness = await storage.get<SmsReadiness>('sms-readiness');
  return readiness?.ready === true && readiness.sessionGeneration === sessionGeneration
    && now - readiness.updatedAt <= smsDeviceHeartbeatTimeoutMs;
};

const parseSocketAttachment = (socket: WebSocket): Record<string, unknown> | null => {
  const attachment: unknown = socket.deserializeAttachment();
  return typeof attachment === 'object' && attachment !== null ? attachment as Record<string, unknown> : null;
};

export const readSmsDeviceAvailability = async (
  storage: DurableObjectStorage,
  sockets: WebSocket[],
  coordinatorName: string | undefined,
  claims: SmsDeviceClaims,
  isCurrentCredential: (organizationId: string, deviceId: string, credentialHash: string) => Promise<boolean>,
): Promise<Response> => {
  const presence = await storage.get<SmsDevicePresence>('presence');
  const now = Date.now();
  if (presence?.revoked || presence?.lastHeartbeatAt === null || presence?.lastHeartbeatAt === undefined
    || now - presence.lastHeartbeatAt > smsDeviceHeartbeatTimeoutMs) return Response.json({ available: false });
  const generation = await storage.get<number>('socket-generation');
  if (generation === undefined || !await hasFreshSmsReadiness(storage, generation, now)) {
    return Response.json({ available: false });
  }
  for (const socket of sockets) {
    const attachment = parseSocketAttachment(socket);
    const credentialHash = attachment?.credentialHash;
    if (attachment !== null && attachment.coordinatorName === coordinatorName && attachment.organizationId === claims.organizationId
      && attachment.deviceId === claims.deviceId && attachment.sessionGeneration === generation
      && typeof credentialHash === 'string' && /^[a-f0-9]{64}$/.test(credentialHash)
      && await isCurrentCredential(claims.organizationId, claims.deviceId, credentialHash)) {
      return Response.json({ available: true });
    }
  }
  return Response.json({ available: false });
};

export const dispatchSmsToDevice = async (
  request: Request,
  input: {
    storage: DurableObjectStorage;
    sockets: WebSocket[];
    coordinatorName: string | undefined;
    claims: SmsDeviceClaims;
    environment: SmsCoordinatorEnvironment;
    isCurrentCredential: (organizationId: string, deviceId: string, credentialHash: string) => Promise<boolean>;
  },
): Promise<Response> => {
  let jobId: string;
  try {
    const body: unknown = await request.json();
    if (typeof body !== 'object' || body === null || !('jobId' in body)
      || typeof body.jobId !== 'string' || body.jobId.length < 1 || body.jobId.length > 128
      || Object.keys(body).length !== 1) return Response.json({ error: 'INVALID_SMS_DISPATCH' }, { status: 400 });
    jobId = body.jobId;
  } catch {
    return Response.json({ error: 'INVALID_SMS_DISPATCH' }, { status: 400 });
  }
  const now = Date.now();
  const presence = await input.storage.get<SmsDevicePresence>('presence');
  if (presence?.revoked || presence?.lastHeartbeatAt === null || presence?.lastHeartbeatAt === undefined
    || now - presence.lastHeartbeatAt > smsDeviceHeartbeatTimeoutMs) {
    return Response.json({ error: 'DEVICE_OFFLINE' }, { status: 409 });
  }
  const generation = await input.storage.get<number>('socket-generation');
  if (generation === undefined || !await hasFreshSmsReadiness(input.storage, generation, now)) {
    return Response.json({ error: 'SMS_GATEWAY_NOT_READY' }, { status: 409 });
  }
  for (const socket of input.sockets) {
    const attachment = parseSocketAttachment(socket);
    const credentialHash = attachment?.credentialHash;
    if (attachment === null || attachment.coordinatorName !== input.coordinatorName || attachment.organizationId !== input.claims.organizationId
      || attachment.deviceId !== input.claims.deviceId || attachment.sessionGeneration !== generation
      || typeof credentialHash !== 'string' || !/^[a-f0-9]{64}$/.test(credentialHash)
      || !(await input.isCurrentCredential(input.claims.organizationId, input.claims.deviceId, credentialHash))) continue;
    const command = await claimDemoSmsCommand(
      input.environment, input.claims.organizationId, jobId, input.claims.deviceId, now,
    );
    if (command === null) {
      const row = await input.environment.DB.prepare('SELECT status FROM demo_sms_outbox WHERE id = ? AND organization_id = ? AND device_id = ?')
        .bind(jobId, input.claims.organizationId, input.claims.deviceId).first<{ status: string }>();
      const isClaimed = row?.status === 'claimed';
      return Response.json({ status: isClaimed ? 'already_claimed' : 'unavailable' }, { status: isClaimed ? 200 : 409 });
    }
    socket.send(JSON.stringify(command));
    return Response.json({ status: 'dispatched' });
  }
  return Response.json({ error: 'DEVICE_OFFLINE' }, { status: 409 });
};

export const claimNextSmsCommand = async (
  environment: SmsCoordinatorEnvironment,
  organizationId: string,
  deviceId: string,
) => {
  const pending = await environment.DB.prepare(`SELECT id FROM demo_sms_outbox
    WHERE organization_id = ? AND device_id = ? AND status = 'pending' ORDER BY created_at, id LIMIT 1`)
    .bind(organizationId, deviceId).first<{ id: string }>();
  return pending === null ? null : claimDemoSmsCommand(environment, organizationId, pending.id, deviceId);
};
