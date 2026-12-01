// SPDX-License-Identifier: AGPL-3.0-only
// Adapted from djazairdev/founders.coffee apps/dashboard/src/router.tsx at
// 4b3613c9f86793ef9d5d3cf79715cea2158a6d04 (AGPL-3.0-only).
// License and per-file provenance: licenses/third-party/founders-coffee/NOTICE.md.
import { createRouter as createTanStackRouter } from '@tanstack/react-router';
import { routeTree } from './routeTree.gen';

export const getRouter = () => {
  const router = createTanStackRouter({
    routeTree,
    scrollRestoration: true,
    defaultPreload: 'intent',
    defaultPreloadStaleTime: 0,
  });

  return router;
};

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
