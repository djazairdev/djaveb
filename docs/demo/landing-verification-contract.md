# Landing phone verification contract

The public landing app uses the shared Zod contract exported by `@djaveb/api-client`. Backend code uses the same definitions from `@djaveb/domain/demo-verification`. This handoff defines the request, delivery status, resend, OTP confirmation, and change-number flow for the Call Me modal. A16a owns admission only; A16c owns confirmation, single-use code consumption and gated call enqueue. A16b and M25 deliver SMS dispatch and the managed OPPO gateway.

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

## A16a admission behavior

The API exposes the Turnstile site key and `demo_phone_verification` action at `GET /api/v1/demo-verification-config`. Every create, resend, and invalidate POST requires server-side Siteverify, the exact configured origin, an idempotency key, and the existing D1-backed anonymous IP mutation limit. A failed challenge creates no verification, SMS job, or budget reservation. Status reads require the request-scoped bearer grant and do not expose the destination.

Admission binds the schema-normalized phone, template, language, explicit consent, and consent version. It fails closed unless the server-only `DEMO_SMS_GATEWAY_ORGANIZATION_ID` and `DEMO_SMS_GATEWAY_DEVICE_ID` identify a paired, non-revoked device with a fresh credential-bound Device Coordinator connection and SMS readiness. The normalized destination must be owner-allowlisted for that organization. These selectors are never accepted from the request.

The persisted OTP is represented only by a keyed verifier; the code and destination are encrypted for the private SMS outbox. A successful admission inserts one outbox row in the same D1 batch as the verification and consumes one 500-minor-DZD reservation through the existing SMS budget trigger. The destination ciphertext remains only during the fifteen-minute grant so an authorized resend can recover the number, and is cleared on invalidation or grant expiry by the existing one-minute Worker cleanup. The SMS payload ciphertext is cleared on claim or terminal delivery according to A16b's outbox lifecycle. A16a initializes the five-attempt budget but does not verify or consume codes. A16c atomically decrements attempts on a wrong code, exhausts the budget, and atomically consumes a valid code with call/outbox creation or a no-call handoff.

## A16c confirmation behavior

Confirmation requires the same request-scoped grant, exact configured browser Origin, a fresh `demo_phone_verification` Turnstile result, a UUID idempotency key, and the expected challenge version. Only an SMS job confirmed `sent` is eligible for code confirmation. Pending, claimed, ambiguous, failed, or expired delivery does not consume attempts; the client must refresh delivery status or resend after its server-provided cooldown. A stale challenge, expired grant/code, mismatched grant, already invalidated request, or idempotency-key conflict also does not consume an attempt. For an eligible challenge, a wrong six-digit code atomically decrements the persisted count once per idempotency intent and changes the state to `exhausted` when the final attempt is used. A valid code atomically records `verified`, the verification time, and the persisted `call_unavailable / CALL_DISPATCH_DISABLED` handoff, while clearing the resend destination ciphertext. Repeating the same intent returns the stored handoff; racing valid confirmations can consume the code only once.

Call dispatch remains disabled by A07/A08. A16c confirmation does not create a workflow run, workflow outbox entry, call quota reservation, SMS job, or call. This OTP-only result is not evidence of a completed call and does not authorize public calling. Live call admission remains a separate, explicitly approved implementation and acceptance gate.

Initial limits are a five-minute OTP lifetime, fifteen-minute request grant, sixty-second resend cooldown, five confirmation attempts, three sends per phone per fifteen minutes, and ten sends per phone per twenty-four hours. A create or resend consumes one per-phone send allowance only when its SMS job is atomically admitted. An active request for the same phone prevents a second grant/job. Ambiguous or in-flight delivery cannot be resent until its status is resolved. These are staging defaults and require no new service or dependency.
