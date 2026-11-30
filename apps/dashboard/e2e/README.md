# Local dashboard end-to-end checks

The Playwright flow runs the dashboard and Hono API in local Workers, applies the checked-in migrations to a disposable Miniflare D1 database, and calls Wrangler's real local Email binding. The E2E-only Worker captures the OTP in memory, awaits the local binding send, and exposes the code through a test-only `/__e2e/otp` route. No message is sent externally, and no simulator files or OTPs are written to test logs.

The Turnstile widget and Siteverify provider boundary are deterministic local fixtures. The browser fixture supplies a test token, and `apps/api/test/e2e/worker.ts` returns a fresh Siteverify success for a non-empty token and configured test secret, using the local app host and `email_sign_in` action. This keeps the full OTP, API, D1, and workspace/order flow executable without Cloudflare credentials.

These E2E checks do not verify the live Cloudflare Turnstile widget, Siteverify service, or deployed Email routing. `apps/api/test/api.worker.test.mjs` separately verifies invalid tokens, provider failures, host/action/expiry checks, replay protection, and that OTP budgets and verification records remain untouched on rejected challenges. A staging smoke check with the configured Cloudflare services is still required before claiming those external integrations are live.
