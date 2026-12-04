# Task 2 staging authorization

- **Decision owner:** Yagoub Amine, product founder
- **Initial decision date:** 2026-11-27
- **Public ingress decision:** 2026-12-04
- **Scope:** Task 2 staging environment only

The founder directs the engineering team to proceed with the Task 2 staging
implementation and staging deployment preparation despite the pending D-03
approval matrix. This is a scoped product-owner decision. It is not represented
as legal review, Cloudflare/domain-owner approval, third-party authorization,
or approval for production or other D-03 activities.

## Authorized Task 2 scope

- Dashboard and API Workers on `staging.ksarjs.com`, in the existing
  `ksarjs.com` Cloudflare zone.
- The existing Cloudflare D1 database `djaveb-staging` and synthetic demo
  records only.
- Cloudflare Email Sending for sign-in OTP delivery. Cloudflare Email Sending
  is enabled for `ksarjs.com`; the required sending MX, SPF, DKIM, and DMARC
  records were present when verified on 2026-11-27. The founder chose **allow all** for
  recipient addresses, so the runtime will not impose a founder-mailbox
  allowlist. The configured sender remains exactly `no-reply@ksarjs.com`.
- OTP delivery remains protected by the existing per-email and per-IP
  throttles and by a hard staging daily message limit of 10.
- The founder approves permanent public internet ingress on `staging.ksarjs.com`.
  Cloudflare Access must not gate the hostname or its dashboard/API Workers.
  Product authorization remains
  enforced by the application: Better Auth sessions and roles, owner-issued
  single-use device enrollment credentials, endpoint validation, and rate
  limits remain required. Public anonymous mutations retain their applicable
  Turnstile and rate-limit checks; enrollment is limited by its short-lived,
  single-use owner-issued pairing credential and the API's rate limit.
- A deployable staging OTP API requires both nonsecret demo SMS gateway selector
  variables. Deployment preflight and config rendering fail closed if either is
  absent or invalid. This requirement follows the confirmed deployment failure:
  the OTP endpoint returned `VERIFICATION_UNAVAILABLE` when the deployed API
  lacked these selectors. Their values identify the already authorized gateway
  organization and device; no SMS or call is authorized by this configuration
  correction.
- Cloudflare Workers AI requests, call placement, audio capture/processing,
  real customer data, and production deployment are not authorized by this
  record. Their D-03 statuses remain unchanged.

This scope retains the limit of 10 OTP emails per UTC day and zero provider
requests. The separate W06 run-API staging authorization remains limited to
three deployment starts and 25 synthetic API requests.

## External setup still required

This decision is not evidence of legal, Cloudflare, domain-owner, or third-party
approval. Cloudflare Email Sending is enabled and its required DNS records were
verified on 2026-11-27; do not repeat onboarding or change mail DNS. A
Cloudflare Access protection was initially configured and read-verified on
2026-11-27. On 2026-12-04 the founder superseded that decision and approved
public ingress for the complete `staging.ksarjs.com` hostname. The deployment
workflow now checks that no Access application, including wildcard or path
overlays, covers that hostname. The two Access applications covering staging
were removed and verified absent on 2026-12-04, and the temporary staging
service token was revoked. The hostname DNS and certificate are managed by the
Dashboard Worker Custom Domain.

Before deployment, populate the protected GitHub `staging` environment with
the required Cloudflare, Better Auth, Turnstile, and demo SMS encryption
values. Access identity and service-token values are no longer deployment
inputs. The staging workflow performs a fresh read-only check that no Cloudflare
Access application covers the staging hostname before applying migrations or
deploying. It then makes credential-free public smoke requests to verify public
ingress and application-level session authorization.

The Cloudflare account ID, zone ID, and D1 ID are environment/configuration
identifiers, not credentials. The Cloudflare API token must remain in the
ignored local `.dev.vars` file or a protected GitHub secret and must never be
copied into generated Wrangler configuration or logs.
