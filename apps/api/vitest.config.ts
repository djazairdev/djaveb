import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const apiRoot = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  plugins: [cloudflareTest(async () => ({
    main: resolve(apiRoot, 'src/index.ts'),
    wrangler: { configPath: './wrangler.e2e.jsonc' },
    miniflare: {
      compatibilityDate: '2026-11-26',
      bindings: {
        TEST_MIGRATIONS: await readD1Migrations(resolve(apiRoot, 'migrations')),
      },
    },
  }))],
  test: {
    include: ['test/**/*.worker.test.mjs'],
    setupFiles: ['test/setup-d1.mjs'],
    fileParallelism: false,
  },
});
