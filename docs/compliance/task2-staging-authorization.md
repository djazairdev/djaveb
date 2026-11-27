# Task 2 staging authorization

- **Decision owner:** Yagoub Amine, product founder
- **Decision date:** 2026-11-27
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
- At most 3 staging deployment attempts are authorized under this decision.
- Cloudflare Workers AI requests, call placement, audio capture/processing,
  real customer data, and production deployment are not authorized by this
  record. Their D-03 statuses remain unchanged.

## External setup still required

This decision is not evidence of legal, Cloudflare, domain-owner, or third-party
approval. Cloudflare Email Sending is enabled and its required DNS records were
verified on 2026-11-27; do not repeat onboarding or change mail DNS. A
founder-restricted Cloudflare Access application was created and its exact
hostname, One-time PIN identity provider, founder allow policy, and scoped
smoke-token policy were read-verified on 2026-11-27. The staging hostname has
no DNS record yet; the Dashboard Worker Custom Domain will create its DNS
record and certificate during deployment. No Worker deployment, D1 migration,
or email send has been performed.

Before deployment, populate the protected GitHub `staging` environment with
the required Cloudflare, Better Auth, founder Access, and smoke-token values;
keep the founder identity and token secret out of the repository. The staging
workflow performs a fresh read-only Access policy verification before applying
migrations or deploying.

The Cloudflare account ID, zone ID, and D1 ID are environment/configuration
identifiers, not credentials. The Cloudflare API token must remain in the
ignored local `.dev.vars` file or a protected GitHub secret and must never be
copied into generated Wrangler configuration or logs.
