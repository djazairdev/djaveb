import { env } from 'cloudflare:workers';
import { createApiApp } from '../src/index.ts';
import { describe, expect, it } from 'vitest';

const origin = 'https://localhost:3001';

describe('API readiness on Miniflare D1', () => {
  it('keeps liveness separate from dependency readiness and exposes no readiness details', async () => {
    const app = createApiApp();
    const invalidEnvironment = {
      APP_ORIGIN: 'not an origin',
      BETTER_AUTH_SECRET: 'local-test-secret-long-enough-for-authentication',
      DB: env.DB,
    };
    const live = await app.request(`${origin}/health`, {}, invalidEnvironment);
    expect(live.status).toBe(200);
    expect(await live.json()).toEqual({ status: 'ok' });

    const readiness = await app.request(`${origin}/api/health`, {}, invalidEnvironment);
    expect(readiness.status).toBe(503);
    expect(await readiness.json()).toEqual({ status: 'unavailable' });
  });
});
