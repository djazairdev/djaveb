import { markCommandsUnknownOnSessionEnd } from './device-coordinator-call-reports.ts';
import type { DevicePresence } from './device-coordinator.ts';

export const revokeDeviceSession = async (storage: DurableObjectStorage, sockets: WebSocket[]): Promise<Response> => {
  await storage.transaction(async (transaction) => {
    const presence = await transaction.get<DevicePresence>('presence') ?? {
      lastHeartbeatAt: null, lastSequence: -1, revoked: false,
    };
    const generation = (await transaction.get<number>('fence-generation') ?? 0) + 1;
    const socketGeneration = (await transaction.get<number>('socket-generation') ?? 0) + 1;
    await transaction.put({
      presence: { ...presence, revoked: true },
      'fence-generation': generation,
      'socket-generation': socketGeneration,
    });
    await transaction.delete('lease');
    await transaction.delete('call-readiness');
    await markCommandsUnknownOnSessionEnd(transaction, Date.now());
  });
  for (const socket of sockets) socket.close(1008, 'Device is revoked.');
  return Response.json({ status: 'revoked' });
};

export const invalidateDeviceSession = async (storage: DurableObjectStorage, sockets: WebSocket[]): Promise<Response> => {
  await storage.transaction(async (transaction) => {
    const generation = (await transaction.get<number>('fence-generation') ?? 0) + 1;
    const socketGeneration = (await transaction.get<number>('socket-generation') ?? 0) + 1;
    const presence: DevicePresence = { lastHeartbeatAt: null, lastSequence: -1, revoked: false };
    await transaction.put({ presence, 'fence-generation': generation, 'socket-generation': socketGeneration });
    await transaction.delete('lease');
    await transaction.delete('call-readiness');
    await markCommandsUnknownOnSessionEnd(transaction, Date.now());
  });
  for (const socket of sockets) socket.close(1012, 'Device credentials rotated.');
  return Response.json({ status: 'invalidated' });
};
