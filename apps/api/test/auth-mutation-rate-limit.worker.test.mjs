import { env } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { beforeEach, describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';
const userSession = {
  user: { id: 'rate-limited-user', name: 'Test User', email: 'a@example.test' },
  session: { id: 'test-session', activeOrganizationId: 'org-a' },
};

beforeEach(async () => {
  await env.DB.prepare('DELETE FROM auth_rate_limit').run();
});

describe('D1-backed authentication mutation limits', () => {
  it('atomically limits concurrent organization set-active mutations per user', async () => {
    const app = createApiApp(async () => userSession);
    const responses = await Promise.all(Array.from({ length: 12 }, () => app.request(
      `${origin}/api/auth/organization/set-active`,
      {
        method: 'POST',
        headers: { origin, cookie: 'test_session=authenticated', 'content-type': 'application/json' },
        body: JSON.stringify({ organizationId: 'org-a' }),
      },
      env,
    )));
    expect(responses.filter((response) => response.status === 429)).toHaveLength(2);
    expect(responses.filter((response) => response.status !== 429)).toHaveLength(10);
    const limit = await env.DB.prepare('SELECT max(attempts) AS attempts FROM auth_rate_limit').first();
    expect(limit.attempts).toBe(10);
  });

  it('shares the authenticated budget between organization set-active and create', async () => {
    const app = createApiApp(async () => userSession);
    const setActive = () => app.request(`${origin}/api/auth/organization/set-active`, {
      method: 'POST',
      headers: { origin, cookie: 'test_session=authenticated', 'content-type': 'application/json' },
      body: JSON.stringify({ organizationId: 'org-a' }),
    }, env);
    const allowed = await Promise.all(Array.from({ length: 10 }, setActive));
    expect(allowed.every((response) => response.status !== 429)).toBe(true);

    const creation = await app.request(`${origin}/api/auth/organization/create`, {
      method: 'POST',
      headers: { origin, cookie: 'test_session=authenticated', 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Another workspace', slug: 'another-workspace' }),
    }, env);
    expect(creation.status).toBe(429);
    expect((await creation.json()).error.code).toBe('RATE_LIMITED');
  });

  it('rate-limits anonymous OTP verification by Cloudflare client IP', async () => {
    const app = createApiApp();
    const responses = await Promise.all(Array.from({ length: 21 }, () => app.request(
      `${origin}/api/auth/sign-in/email-otp`,
      {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json', 'cf-connecting-ip': '192.0.2.21' },
        body: JSON.stringify({ email: 'a@example.test', otp: '000000' }),
      },
      env,
    )));
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
    expect(responses.filter((response) => response.status !== 429)).toHaveLength(20);
    const limit = await env.DB.prepare('SELECT max(attempts) AS attempts FROM auth_rate_limit').first();
    expect(limit.attempts).toBe(20);
  });

  it('treats the device WebSocket handshake as a D1-backed IP-limited mutation without Turnstile', async () => {
    const app = createApiApp();
    const handshake = () => app.request(`${origin}/api/v1/devices/control`, {
      headers: {
        origin,
        upgrade: 'websocket',
        authorization: 'Bearer device_invalid',
        'cf-connecting-ip': '192.0.2.77',
      },
    }, env);
    const responses = await Promise.all(Array.from({ length: 21 }, handshake));
    expect(responses.filter((response) => response.status === 429)).toHaveLength(1);
    expect(responses.filter((response) => response.status === 401)).toHaveLength(20);
    const limit = await env.DB.prepare('SELECT max(attempts) AS attempts FROM auth_rate_limit').first();
    expect(limit.attempts).toBe(20);
  });
});
