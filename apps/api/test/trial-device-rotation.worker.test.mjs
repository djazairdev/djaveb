import { env } from 'cloudflare:workers';
import { deviceCoordinatorName } from '../src/durable-objects/device-coordinator.ts';
import { createApiApp } from '../src/index.ts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';
const organizationId = 'rotation-route-org';
const ownerId = 'rotation-route-owner';
const timestamp = 1_730_000_000_000;
const ownerSession = {
  user: { id: ownerId, name: 'Rotation Owner', email: 'rotation-owner@example.test' },
  session: { id: 'rotation-route-session', activeOrganizationId: organizationId },
};

const requestFor = () => {
  const app = createApiApp(async (_environment, headers) =>
    headers.get('cookie') === 'test_session=owner' ? ownerSession : null);
  return (path, authenticated, init = {}) => {
    const headers = new Headers(init.headers);
    if (init.body !== undefined) headers.set('content-type', 'application/json');
    if (authenticated) headers.set('cookie', 'test_session=owner');
    headers.set('cf-connecting-ip', '192.0.2.93');
    if (init.method && !['GET', 'HEAD'].includes(init.method)) headers.set('origin', origin);
    return app.request(`${origin}${path}`, { ...init, headers }, env);
  };
};

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM auth_rate_limit').run();
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId).run();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO user (id,name,email,created_at,updated_at) VALUES (?,?,?,?,?)')
      .bind(ownerId, 'Rotation Owner', 'rotation-owner@example.test', timestamp, timestamp),
    env.DB.prepare('INSERT INTO organization (id,name,slug,created_at) VALUES (?,?,?,?)')
      .bind(organizationId, 'Rotation Workspace', 'rotation-route-workspace', timestamp),
    env.DB.prepare('INSERT INTO member (id,organization_id,user_id,role,created_at) VALUES (?,?,?,?,?)')
      .bind('rotation-route-membership', organizationId, ownerId, 'owner', timestamp),
  ]);
});

afterEach(async () => {
  await env.DB.prepare('DELETE FROM organization WHERE id = ?').bind(organizationId).run();
  await env.DB.prepare('DELETE FROM user WHERE id = ?').bind(ownerId).run();
});

describe('A04 credential rotation through API and A05 Durable Object', () => {
  it('invalidates an open control socket and rejects its credential after owner rotation', async () => {
    const request = requestFor();
    const issued = await request('/api/v1/devices/pairing-tokens', true, { method: 'POST', body: '{}' });
    const pairingToken = (await issued.json()).pairingToken;
    const enrolledResponse = await request('/api/v1/devices/enroll', true, {
      method: 'POST', body: JSON.stringify({ pairingToken, displayName: 'Rotation test device',
        model: 'Test model', osBuild: 'Test build', appVersion: '0.1.0' }),
    });
    const enrolled = await enrolledResponse.json();
    const control = await request('/api/v1/devices/control', false, {
      headers: { upgrade: 'websocket', authorization: `Bearer ${enrolled.deviceToken}` },
    });
    expect(control.status).toBe(101);
    control.webSocket.accept();

    const rotation = await request(`/api/v1/devices/${enrolled.device.id}/rotate-credential`, true, {
      method: 'POST', body: '{}',
    });
    const rotated = await rotation.json();
    expect(rotation.status).toBe(200);
    expect(rotated).not.toHaveProperty('credentialHash');
    expect(rotated.deviceToken).not.toBe(enrolled.deviceToken);

    const coordinator = env.DEVICE_COORDINATOR.getByName(deviceCoordinatorName(organizationId, enrolled.device.id));
    const presence = await coordinator.fetch(new Request('https://device-coordinator/presence', {
      headers: { 'x-verified-organization': organizationId, 'x-verified-device': enrolled.device.id },
    }));
    expect(await presence.json()).toMatchObject({ state: 'offline', activeConnections: 0 });
    const staleControl = await request('/api/v1/devices/control', false, {
      headers: { upgrade: 'websocket', authorization: `Bearer ${enrolled.deviceToken}` },
    });
    expect(staleControl.status).toBe(401);
    control.webSocket.close();
  });
});
