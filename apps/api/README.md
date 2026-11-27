# API and authentication boundary

This Hono Worker owns Better Auth, tenant membership checks, and synthetic order persistence. The current implementation intentionally contains no device enrollment, call scheduling, voice provider, or customer-data behavior.

## Configuration contract

- `DB`: D1 binding for this application's own database. The migration in `migrations/0001_auth_and_synthetic_orders.sql` is source only and has not been applied to any database.
- `BETTER_AUTH_SECRET`: secret of at least 32 characters, supplied through the approved runtime secret manager.
- `APP_ORIGIN`: one exact canonical HTTPS origin. Requests that mutate auth or `/api/v1/*` state must include this exact `Origin`.
- `EMAIL`: Cloudflare native Email Sending binding. The generated staging Wrangler config restricts this binding to exactly one founder-controlled mailbox and one approved sender. Email OTP requests fail closed if any binding or allowlist setting is missing or delivery fails; there is no development sender fallback.
- `AUTH_EMAIL_FROM`, `AUTH_EMAIL_ALLOWED_RECIPIENTS`, and `AUTH_EMAIL_DAILY_LIMIT`: generated from the Task 2 staging decision. The founder explicitly chose `*` (all recipients); keep the exact sender restriction, per-email/IP throttles, and the 10-message daily cap.
- `AUTH_EMAIL_DAILY_LIMIT`: numeric approved daily budget enforced atomically in D1 in addition to email/IP rate limits.

The dashboard assumes the deployment ingress sends `/api/*` to this Worker and serves other paths from the dashboard Worker at the same origin. Deployment requires the protected staging hostname, explicit route zone ID and resource IDs, Access service token, D-03 approval, and final deployment review. The checked-in Wrangler config deliberately has no IDs or routes; the protected workflow renders an ignored configuration only after those gates pass.

## Boundaries

The authenticated session supplies the active organization. Every data route verifies that the user is still a member of that organization, and every order query is scoped to that verified membership. Order writes accept only fabricated references, product names, quantities, and DZD minor-unit totals; they do not accept tenant IDs or customer contact fields. Organization owners/admins can create orders; members are read-only.

Devices, outcomes, and reviews return explicit empty states until those product capabilities are implemented. They do not report synthetic online devices or call results.

## Local checks

From the repository root, with the pinned workspace dependencies installed:

```sh
nx run api:typecheck
nx run api:test
nx run api:build
```

These are code, migration, and local build checks. They do not prove live email delivery, Cloudflare D1 behavior, deployed origin routing, or staging acceptance. The D-03 matrix remains authoritative for those activities.

The API route tests run Hono requests against the checked-in migration using Node's in-memory SQLite and an injected session provider. That verifies tenant queries, role checks, and route behavior without contacting Better Auth, an email sender, or Cloudflare. It does not replace deployed Better Auth/D1/email integration checks.
