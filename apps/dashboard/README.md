# Merchant dashboard

The TanStack Start dashboard signs in with email codes, manages the authenticated user's single workspace, and creates/lists fabricated COD orders through the same-origin Hono API. Device, outcome, and review panels report that no enrollment or call data exists yet.

The UI sends requests to `/api/auth/*` and `/api/v1/*` with same-origin cookies. The staging ingress must route `/api/*` to the API Worker and the remaining dashboard paths to this Worker; no hostname or route is approved by this scaffold. The app displays a safe error if the API or email gateway is unavailable, and it contains no local code or mock response that can authenticate a user.

Before staging deployment, an approved exact HTTPS `APP_ORIGIN`, auth secret, D1 binding/migration, internal email gateway, access-control policy, resource IDs, and written D-03 approval are still required. This README and local builds do not record staging acceptance.

Run `nx run dashboard:typecheck`, `nx run dashboard:test`, and `nx run dashboard:build` from the repository root after installing the frozen workspace dependencies.
