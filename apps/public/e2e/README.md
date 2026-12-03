# Local public end-to-end checks

The Playwright flow runs the public site and the Hono API in local Workers, applies the checked-in migrations to a disposable Miniflare D1 database, and serves the browser through a local HTTPS proxy. Nothing is mocked: the API boots with `wrangler dev` against real local bindings, and the public app renders through `vite dev` with the Cloudflare plugin on workerd.

## Topology

| Piece | Address |
|---|---|
| API Worker (`wrangler dev`, `apps/api/wrangler.e2e.jsonc`) | `http://127.0.0.1:8788` |
| Public Worker (`vite dev`, `apps/public/wrangler.e2e.jsonc`) | `http://127.0.0.1:3010` |
| Browser proxy (HTTPS, self-signed cert) | `https://localhost:3011` |
| Playwright readiness probe | `http://127.0.0.1:3012/ready` |

`e2e/local-workers.mjs` owns the lifecycle: it asserts the ports are free, applies D1 migrations to a temporary persist directory, starts both workers, waits for `/health` and `/`, mints a one-day localhost certificate, then proxies `/api/*` and `/__e2e/*` to the API Worker and everything else to the public Worker. Playwright (`playwright.config.ts`) starts it as its `webServer` and stops it with SIGTERM. Ports are offset from the dashboard harness (8787/3000/3001/3002) so both suites can run on one machine.

`e2e/proxy-headers.mjs` rewrites the upstream Host and supplies `cf-connecting-ip` for API traffic while preserving the browser Origin. `test/e2e-harness.test.mjs` pins that behavior and the `wrangler.e2e.jsonc` origins.

## What the suite proves

- `worker-harness.spec.ts`: the proxy serves the landing while `/api/health` answers `{status: "ok"}` (the API runs `SELECT 1` against the real local D1 binding); the unavailable journey renders honest notices with send disabled and fires no mutating or `demo-verifications` request; repeated and replayed submissions emit zero POSTs; the confirmation step centers on desktop and fills a 390px viewport with safe-area-aware insets and no overflow.
- `journey-privacy.spec.ts`: no phone digits (raw, normalized, or Arabic-Indic) appear in any request URL or body across Arabic and French journeys; every request is first-party with no analytics or Turnstile challenge traffic; `getUserMedia`/`getDisplayMedia` are never called, no audio/video elements render, and microphone permission is never granted; served HTML and JavaScript contain no `__e2e` hooks or e2e fixture secrets.
- `landing.spec.ts`, `verification-modal.spec.ts`, `otp-code.spec.ts`: phone/template validation, the confirmation modal with explicit consent and carrier charges, the unavailable Turnstile state, focus trap and keyboard support, ar/fr/en localization with RTL/LTR direction, reduced-motion and mobile layout, no browser-storage persistence, and the code step staying hidden with no code actions firing.

## Blocked acceptance slices (issue #8)

These slices cannot execute until the named dependency lands. They are documented here rather than faked.

- Turnstile loaded/verified/expired/error widget states: the UI passes `turnstileSiteKey={null}` (`CallMeForm.tsx`) and never fetches the backend config route, so only `unavailable` is reachable.
- Server-side rejection display: the UI has no live submission path (`demoVerificationServiceStatus()` returns `unavailable`), so no rejection can be rendered.
- OTP success/invalid/expired/resend/cooldown/attempt-limit: the code step requires an attached verification, which needs a live create; the backend tree has no confirm route yet, and its e2e Siteverify fixture only accepts the email action.
- Real status responses, server-derived duration, Pulse Orb live states, cancellation acknowledgement, unanswered/failed/complete outcomes, and server-side reconnect: no verified `call_queued` handoff is reachable and the call-status reader is `null`.
- Optional feedback and business qualification submission: the feedback writer is `null`; the feedback UI is covered only by `test/feedback.test.mjs` units.
- Outbox assertions (unallowlisted destinations cannot enqueue; one valid request yields at most one outbox item) and the isolated synthetic provider: both need backend-owned routes plus a test-only inspection hook in `apps/api`, which is outside the landing scope and must not be reachable from release UI.
- Steps 2-4 on mobile/desktop across locales: blocked behind the slices above; step 1 is covered on both viewports in ar, fr, and en.
