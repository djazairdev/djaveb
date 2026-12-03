import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: 'https://localhost:3011',
    ignoreHTTPSErrors: true,
    browserName: 'chromium',
  },
  webServer: {
    command: 'exec node e2e/local-workers.mjs',
    url: 'http://127.0.0.1:3012/ready',
    reuseExistingServer: false,
    timeout: 120_000,
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    stdout: 'pipe',
    stderr: 'pipe',
  },
});
