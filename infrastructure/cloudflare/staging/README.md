# Cloudflare staging preparation

This runbook describes Task 2 staging under the scoped [founder authorization](../../../docs/compliance/task2-staging-authorization.md). The D-03 activity matrix remains accurate for legal reviews, calls, customer data, AI requests, and production. The founder decision covers only Task 2 staging with synthetic data and bounded OTP delivery; it is not legal, Cloudflare, or third-party approval. Cloudflare Email Sending and its required sending DNS records were reported read-verified on 2026-11-27; do not repeat Email Sending onboarding or change mail DNS. The staging hostname currently has no DNS record. A later read-only confirmation attempt could not reach Cloudflare's API because DNS resolution failed (`ENOTFOUND`), so those earlier checks are historical and the current state is unconfirmed. The protected deployment workflow repeats the Access policy check before migration/deployment. The staging hostname's DNS record and certificate are provisioned by the Dashboard Worker Custom Domain during deployment; DNS does not need to exist before preflight. Request-level Access challenges remain to be tested after deployment.

## Intended staging path

- One Cloudflare Access protected HTTPS hostname serves the dashboard through a Worker Custom Domain and the API through a more-specific `/api/*` Worker route. Cloudflare creates the Custom Domain DNS record and certificate; no placeholder DNS record is required.
- Dashboard server code calls the API Worker through the `API` service binding. It forwards only the browser cookie to the API session endpoint; anonymous dashboard routes redirect to `/login`.
- The API owns the Better Auth session, tenant membership, and synthetic-order D1 data. Device enrollment, calls, outcomes, review records, and provider integrations are outside this staging slice.
- The API uses Cloudflare's native `EMAIL.send()` binding for sign-in codes. The founder chose to allow all recipient addresses while restricting the binding to exactly `no-reply@ksarjs.com`. A D1 atomic budget of 10 messages per UTC day plus per-email/IP rate limits bound OTP issuance. No workflow step sends a sign-in email.
- Public sign-in-code requests require a Turnstile challenge. The API calls Siteverify, checks the configured hostname, `email_sign_in` action, five-minute age and D1-backed single use before consuming email quota. The browser site key is a protected staging variable; the Siteverify secret is a protected GitHub secret and Worker secret. Neither key is printed or written into generated Wrangler config.
- D1 migrations are applied before API deployment. The API deploys before the dashboard service binding is used. Teardown requires separate written approval.

## Inputs required before deploy readiness

The protected GitHub `staging` environment must have branch restrictions and a required reviewer. The manifest records the previously read-verified `ksarjs.com` zone and existing `djaveb-staging` database. Cloudflare Email Sending and its MX, SPF, DKIM, and DMARC records were reported present in the earlier 2026-11-27 check; the later confirmation attempt failed before a response, so do not interpret this runbook as live confirmation. The hostname has no DNS record yet; the Dashboard Custom Domain deployment provisions the DNS record and certificate after the Access application is configured. Local rendering may read the Cloudflare account ID, Better Auth secret, and Turnstile keys from ignored `apps/dashboard/.dev.vars`; it never copies the API token or Turnstile secret into generated configs. CI uses protected GitHub vars/secrets.

The Access application covers both the dashboard and `/api/*` on the same hostname, uses One-time PIN, and limits its allow policy to the founder identity held in a protected local/GitHub secret. That identity is separate from the Better Auth OTP recipient policy, which allows all recipients. The app's Service Auth policy permits the single staging smoke token; it does not replace the founder's interactive Access identity.

**Environment variables:**

- `CLOUDFLARE_ACCOUNT_ID`: Cloudflare account identifier.
- `STAGING_HOSTNAME`: `staging.ksarjs.com`.
- `STAGING_ACCESS_SERVICE_TOKEN_ID`: ID of the single service token permitted by the app-specific Service Auth policy.
- `TURNSTILE_SITE_KEY`: public widget site key allowed for `staging.ksarjs.com`.

**Environment secrets:**

- `CLOUDFLARE_API_TOKEN`: narrowly scoped token for the approved account/services.
- `BETTER_AUTH_SECRET`: random secret of at least 32 characters.
- `TURNSTILE_SECRET_KEY`: Siteverify secret for the staging widget; never place it in vars or generated Wrangler files.
- `STAGING_ACCESS_ALLOWED_EMAIL`: founder identity used by the Access allow policy. Keep it only as a protected environment secret; the verifier reads it at runtime and never prints or writes it.
- `STAGING_ACCESS_CLIENT_ID` and `STAGING_ACCESS_CLIENT_SECRET`: Access service token used by post-deploy smoke checks.

The hostname is `staging.ksarjs.com`, the sender is `no-reply@ksarjs.com`, and the recipient policy is allow-all. Current caps are three staging deployment attempts and ten OTP emails per UTC day. Do not add a recipient allowlist. Keep credentials out of Git and logs. Deploy-ready validation requires the founder-restricted Access application to be configured and read-verified. It does not require the staging DNS record ahead of deployment: Wrangler's Dashboard Custom Domain step provisions the hostname record and certificate.

## Local readiness workflow

`node infrastructure/cloudflare/scripts/validate-staging-manifest.mjs` validates checked-in structure without network access. The protected manual workflow renders ignored Wrangler configs and repeats preflight, then runs `verify-staging-access.mjs` before migrations or deployment. That read-only check fetches the Access app, its policies and identity providers; it requires the exact self-hosted hostname, One-time PIN as the sole allowed IdP, one allow policy for the protected founder email, and one Service Auth policy for the configured smoke token. It rejects Everyone and bypass policies and prints no identity or token values. The Cloudflare API token must have `Access: Apps and Policies Read` and `Access: Identity Providers Read` permissions for these GET requests. Generated configs include explicit D1 IDs, a sender-only Email Sending binding, all-recipient OTP policy, a dashboard Custom Domain, and a zone-scoped `/api/*` Worker route; this prevents Wrangler from auto-provisioning omitted D1 or Queue resources. The workflow first deploys the API without ingress, then the dashboard Custom Domain, then attaches the API route. The validator checks this no-route bootstrap config and the final route configuration. Access must be configured before deployment; Cloudflare provisions the hostname DNS and certificate when Wrangler deploys the Custom Domain.

The manual workflow is limited to protected `main` and the GitHub `staging` environment. Its read-only Access preflight verifies the live app and policies before applying the Task 2 D1 migration. It deploys the API without a route using the Better Auth runtime secret from a mode-0600 temporary JSON secrets file, deploys the dashboard Custom Domain, attaches the API route with the secret supplied again, and runs unauthenticated Access-challenge checks plus an Access-service-token smoke check. Each temporary secret file is removed on success or failure. The workflow does not request an OTP or send an email. No staging deployment or email send has been performed.

## Teardown

Teardown is separately approval-gated. Stop ingress and producers, revoke tokens and secrets, retain only approved redacted evidence, then delete each named resource after retention obligations are settled. Never automatically delete resources on a failed deployment. Keep a redacted teardown record; do not store credentials, personal data, raw audio or transcripts here.

## References and licensing

- [Cloudflare Email Sending Workers API](https://developers.cloudflare.com/email-service/api/send-emails/workers-api/)
- [Cloudflare Email Sending binding restrictions](https://developers.cloudflare.com/email-service/configuration/send-bindings/)
- [TanStack Start on Cloudflare Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/)
- [Wrangler configuration](https://developers.cloudflare.com/workers/wrangler/configuration/)
- [D1 Wrangler commands](https://developers.cloudflare.com/d1/wrangler-commands/)

Founders Coffee was inspected at source commit `4b3613c9f86793ef9d5d3cf79715cea2158a6d04`. Its AGPL-3.0-only dashboard scaffold provenance is recorded in [`licenses/third-party/founders-coffee/NOTICE.md`](../../../licenses/third-party/founders-coffee/NOTICE.md); LEG-08 remains open.
