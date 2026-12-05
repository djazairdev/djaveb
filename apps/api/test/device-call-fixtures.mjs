import { env } from 'cloudflare:workers';
import { runInDurableObject } from 'cloudflare:test';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';

export const credentialHashFor = (suffix) => `${suffix}`.padEnd(64, '0').slice(0, 64);

export const coordinatorFor = (organizationId, deviceId) =>
  env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, deviceId));

export const callDevice = async (organizationId, deviceId, path, body, credentialHash) => {
  const coordinator = coordinatorFor(organizationId, deviceId);
  const headers = {
    'content-type': 'application/json',
    'x-verified-organization': organizationId,
    'x-verified-device': deviceId,
  };
  if (credentialHash !== undefined) headers['x-verified-device-credential-hash'] = credentialHash;
  return coordinator.fetch(new Request(`https://device-coordinator${path}`, {
    method: path === '/presence' || path === '/sms/availability' || path === '/call/availability' ? 'GET' : 'POST',
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }));
};

export const activateDevice = async (organizationId, deviceId, credentialHash) => {
  await env.DB.batch([
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'M21 Test', `slug-${organizationId}`, Date.now()),
    env.DB.prepare(`INSERT INTO device
      (organization_id,id,credential_hash,display_name,state,capability_status,paired_at,updated_at)
      VALUES (?,?,?,'M21 test device','paired','unknown',?,?)`)
      .bind(organizationId, deviceId, credentialHash, Date.now(), Date.now()),
  ]);
};

export const connectDevice = async (organizationId, deviceId, credentialHash) => {
  const coordinator = coordinatorFor(organizationId, deviceId);
  const connection = await coordinator.fetch(new Request('https://device-coordinator/connect', {
    headers: {
      upgrade: 'websocket',
      'x-verified-organization': organizationId,
      'x-verified-device': deviceId,
      'x-verified-device-credential-hash': credentialHash,
    },
  }));
  return { coordinator, connection };
};

export const acceptSocket = (connection) => {
  const socket = connection.webSocket;
  socket.accept();
  return socket;
};

export const sendAndRead = (socket, body) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Timed out waiting for a device reply.')), 5000);
  socket.addEventListener('message', (event) => {
    clearTimeout(timer);
    resolve(JSON.parse(event.data));
  }, { once: true });
  socket.send(typeof body === 'string' ? body : JSON.stringify(body));
});

export const expectSocketClose = (socket, body) => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('Timed out waiting for the socket to close.')), 5000);
  socket.addEventListener('close', (event) => {
    clearTimeout(timer);
    resolve({ code: event.code, reason: event.reason });
  }, { once: true });
  if (body !== undefined) socket.send(typeof body === 'string' ? body : JSON.stringify(body));
});

export const expectNoMessage = (socket, waitMs = 250) => new Promise((resolve) => {
  const timer = setTimeout(() => {
    socket.removeEventListener('message', onMessage);
    resolve(true);
  }, waitMs);
  const onMessage = () => {
    clearTimeout(timer);
    resolve(false);
  };
  socket.addEventListener('message', onMessage, { once: true });
});

export const callReadinessMessage = (sequence, overrides = {}) => ({
  type: 'call_readiness',
  protocolVersion: 1,
  sequence,
  shizukuReady: true,
  simReady: true,
  cellularService: true,
  idleNoActiveCall: true,
  controllerIdle: true,
  quarantined: false,
  ...overrides,
});

export const seedCallCommand = async (coordinator, command) => {
  await runInDurableObject(coordinator, async (_instance, state) => {
    await state.storage.put(`call-command:${command.commandId}`, {
      state: 'idle',
      lastTransition: null,
      history: [],
      outcome: null,
      observedState: null,
      rejected: false,
      terminal: false,
      unknown: false,
      updatedAt: Date.now(),
      ...command,
    });
  });
};

export const readCallCommand = async (coordinator, commandId) => {
  let stored = null;
  await runInDurableObject(coordinator, async (_instance, state) => {
    stored = await state.storage.get(`call-command:${commandId}`) ?? null;
  });
  return stored;
};

export const cleanupOrganization = async (organizationId) => {
  await env.DB.prepare('DELETE FROM call_attempt_reservation WHERE organization_id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
};

export const resetGlobalBudget = async () => {
  await env.DB.prepare(`UPDATE call_global_budget SET reserved_minor = 0, spent_minor = 0, updated_at = ?
    WHERE id = 'global'`).bind(Date.now()).run();
};
