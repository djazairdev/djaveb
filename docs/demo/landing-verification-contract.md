# Landing phone verification contract

The public landing app uses the shared Zod contract exported by `@djaveb/api-client`. Backend code uses the same definitions from `@djaveb/domain/demo-verification`. This handoff defines the request, delivery status, resend, OTP confirmation, and change-number flow for the Call Me modal. A16a still owns server-side admission. A16b, A16c, and M25 deliver SMS dispatch, single-use confirmation and gated call enqueue, and the managed OPPO gateway.

## Operations

| Method and path | Request | Successful response |
|---|---|---|
| `POST /api/v1/demo-verifications` | Selected `callType`, `callLanguage`, `phone`, and explicit `consent: true`. The shared schema normalizes Algerian mobile numbers. | `{ grant, snapshot }` |
| `GET /api/v1/demo-verifications/{verificationId}` | Request-scoped grant | `{ snapshot }` |
| `POST /api/v1/demo-verifications/{verificationId}/resend` | Request-scoped grant and `{ expectedChallengeVersion }` | `{ snapshot }` |
| `POST /api/v1/demo-verifications/{verificationId}/confirm` | Request-scoped grant and `{ expectedChallengeVersion, code }`. The six-digit code is a string so leading zeros survive. | `{ snapshot }`, with a handoff after successful verification |
| `POST /api/v1/demo-verifications/{verificationId}/invalidate` | Request-scoped grant and empty JSON object | `{ snapshot }` for the old verification |

Use `DemoVerificationOperations` for shared method and path metadata plus header, body, and response schemas. `DemoVerificationSnapshotSchema` defines the UI state. Each snapshot includes `verificationId`, `serverNowMs` and `grantExpiresAtMs`. When a challenge is present, it includes `challengeVersion`, `deliveryStatus`, `codeExpiresAtMs`, `resendAvailableAtMs`, `canResend`, and `attemptsRemaining`. All timestamps use UTC epoch milliseconds. `resendAvailableAtMs: null` indicates there is no scheduled resend availability.

Verification status is `pending_delivery`, `awaiting_code`, `verified`, `expired`, `exhausted` or `invalidated`. `expired` means the code expired while the grant still authorizes status reads. After the grant expires, the API returns `VERIFICATION_GRANT_EXPIRED` for a recognized expired grant without returning a snapshot. A verified snapshot includes `callHandoff`, with `status: 'call_unavailable'` and a reason code, or `status: 'call_queued'` and a `callId`.

## Access and retries

- Each POST requires a fresh Cloudflare Turnstile response and a stable, randomly generated `idempotency-key` for that intent. The shared contract uses the `cf-turnstile-response` header. On a network retry, use a fresh challenge response with the original key and payload. The backend binds the key to its original action and canonical request, replays the original authorized result, and rejects conflicting reuse. Failed challenge validation must consume neither OTP attempts nor spend.
- Creation returns an opaque verification grant. Send it in `Authorization: Bearer` on follow-up requests. Keep it and the active verification ID in memory, scope it to that verification, and exclude it from URLs, telemetry, caches, and logs. Verification and later call access require server-side grant and ownership checks. The verification ID or call ID alone does not grant access.
- After an ambiguous resend, confirmation, or invalidation, read the current snapshot first. A confirmed handoff stays visible on an authorized read after a lost confirmation response. Explicit resend starts a new intent, advances the challenge version and invalidates the old code when accepted. The backend rejects stale confirm and resend requests without counting them against the new challenge. Change number invalidates the old verification before starting a new one. Backend responses own all cooldown, expiry, attempt and delivery decisions.
- The server must bind normalized phone, template, language and consent to the original verification, preserve the allowlist and consent-approved roster, and atomically enforce quota and spend before reserving a send. Mark delivery as `sent` only after the managed Android callback confirms it. Treat uncertain delivery as its own state. Return private, non-cacheable responses and keep phone numbers, OTPs, grants and challenge tokens out of logs and analytics.

## Working in parallel

Use the shared schemas for the web UI and tests while the backend routes are built. Add callable methods to `createApiClient` when the corresponding Hono routes are available and connect the UI through its hooks. The release UI shows the real unavailable state in the meantime. Step 3 begins only when the API returns an authorized `callId`. OTP-only staging verification can complete without queuing a call. Live call status and cancel, feedback submission, and pilot intake retain their own API contracts and acceptance checks.

Staging OTP acceptance requires the automated OPPO flow, the Djezzy SMS tariff, managed permissions, SMS history and retention review, and scoped approval for an allowlisted test. Public call authorization and live speech approval are independent gates.
