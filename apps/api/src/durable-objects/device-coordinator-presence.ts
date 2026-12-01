interface DevicePresence {
  lastHeartbeatAt: number | null;
  lastSequence: number;
  revoked: boolean;
}

const heartbeatTimeoutMs = 90_000;

export const getDevicePresenceResponse = async (
  storage: DurableObjectStorage,
  activeConnections: number,
  now = Date.now(),
): Promise<Response> => {
  const presence = await storage.get<DevicePresence>('presence') ?? {
    lastHeartbeatAt: null, lastSequence: -1, revoked: false,
  };
  const lastHeartbeatAt = presence.lastHeartbeatAt;
  const isOnline = !presence.revoked && lastHeartbeatAt !== null && now - lastHeartbeatAt <= heartbeatTimeoutMs;
  return Response.json({
    state: presence.revoked ? 'revoked' : isOnline ? 'checking' : 'offline',
    lastHeartbeatAt,
    capabilityStatus: 'unknown',
    activeConnections,
  });
};
