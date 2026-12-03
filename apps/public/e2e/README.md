# Local public end-to-end checks

The Playwright suite runs the public app and Hono API locally, applies the checked-in migrations to a disposable Miniflare D1 database, and serves the browser through a local HTTPS proxy. Wrangler runs the API on workerd with local Cloudflare bindings; the public app runs through Vite and the Cloudflare plugin on workerd. The tests use real local D1, Durable Object, and Queue behavior. Turnstile Siteverify and the SMS recipient are isolated test fixtures: the fixture accepts local challenge tokens and a local connected gateway acknowledges queued test SMS. These tests do not send real SMS, make calls, or contact Cloudflare Siteverify.

## Topology

| Piece | Address |
|---|---|
| API Worker (`wrangler dev`, `apps/api/wrangler.e2e.jsonc`) | `http://127.0.0.1:8788` |
| Public Worker (`vite dev`, `apps/public/wrangler.e2e.jsonc`) | `http://127.0.0.1:3010` |
| Browser proxy (HTTPS, self-signed cert) | `https://localhost:3011` |
| Playwright readiness probe | `http://127.0.0.1:3012/ready` |

`e2e/local-workers.mjs` owns the lifecycle: it verifies ports are free, applies D1 migrations into a temporary persist directory, starts both workers, waits for `/health` and `/`, creates a one-day localhost certificate, and starts the proxy. The proxy sends only the demo verification config and create/status/resend/confirm/invalidate endpoints to the API. It also sends `/__e2e/*` test harness routes to the API. All other paths, including unrelated `/api/*` paths, go to the public Worker. The `/__e2e/*` routes and their fixture data exist only in the local E2E Worker; they are not part of the release UI or deployed API.

`playwright.config.ts` starts the harness as its `webServer` and stops it with SIGTERM. Ports are offset from the dashboard harness (8787/3000/3001/3002) so both suites can run on one machine. `e2e/proxy-headers.mjs` rewrites the upstream Host and supplies `cf-connecting-ip` for API traffic while preserving the browser Origin. `test/e2e-harness.test.mjs` checks the proxy headers and local Worker configuration.

## What the suite proves

- `worker-harness.spec.ts`: the local public Worker serves the landing and API-backed verification config; the API health check reaches the real local API Worker; the modal remains read-only until consent and submission; repeated submissions do not send mutations; desktop and mobile layout constraints hold.
- `journey-privacy.spec.ts`: phone digits do not leave the browser in request URLs or bodies; requests stay first-party; no analytics, microphone, camera, or audio playback path is used; release HTML and JavaScript contain no test hooks or fixture secrets.
- `landing.spec.ts`, `verification-modal.spec.ts`, `otp-code.spec.ts`: phone and template validation, explicit consent, keyboard and focus behavior, supported Arabic/French/English direction, mobile layout, no browser-storage persistence, and unavailable-code behavior.
- `real-demo-verification.spec.ts`: a local Miniflare-backed OTP journey creates a verification, delivers a test OTP through the local gateway fixture, confirms it, and asserts that call dispatch remains disabled. It also verifies bounded status polling, invalidation and recreation for a changed number with a fresh Turnstile token and idempotency key, same-key retry after an ambiguous create response, and 404 responses for internal API routes on the public host.
- `turnstile-fixture.ts` installs a browser-side test widget; the isolated API E2E Worker validates its local tokens through a test Siteverify handler. Neither fixture is used by the release app.

## Remaining product gates

The browser verification and OTP flow is connected to the local API, but the production SMS provider and public staging deployment are separate integration checks. Call dispatch remains disabled: successful OTP confirmation displays the `CALL_DISPATCH_DISABLED` handoff and does not queue or place a call. Live call status, cancellation, successful-call feedback, and business qualification submission remain gated on the call backend and are not represented as working by these E2Es. No live feedback is submitted by this suite.

Run the local checks with:

```sh
pnpm --dir apps/public test
pnpm --dir apps/public test:e2e
```
