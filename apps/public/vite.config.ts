// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from djazairdev/founders.coffee apps/dashboard/vite.config.ts at
// 4b3613c9f86793ef9d5d3cf79715cea2158a6d04 (AGPL-3.0-only).
// License and per-file provenance: licenses/third-party/founders-coffee/NOTICE.md.
import { defineConfig } from 'vite';

import { nxReadySignal } from '@nx/vite/plugins/nx-ready-signal.plugin';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';

import viteReact from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

const config = defineConfig({
  resolve: { tsconfigPaths: true },
  plugins: [
    nxReadySignal(),
    cloudflare({
      viteEnvironment: { name: 'ssr' },
      persistState: process.env.CLOUDFLARE_PERSIST_STATE
        ? { path: process.env.CLOUDFLARE_PERSIST_STATE }
        : true,
    }),
    tailwindcss(),
    tanstackStart(),
    viteReact(),
  ],
});

export default config;
