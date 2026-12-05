# M22.2 Gateway verification status — 2026-12-05

## Scope and provenance

This follow-up reconciles the M22.1 discovery snapshot with the founder's
2026-12-05 confirmation and a read-only Cloudflare configuration check. No
provider request, secret read, or Cloudflare resource change was performed to
collect the Gateway evidence below. A separate no-call OPPO instrumentation
check completed later is recorded in its own section.

The founder confirms that the OpenAI key is provisioned and that
`gpt-realtime-2.1` was successfully verified through the `djaveb-staging`
Cloudflare AI Gateway. A read-only Cloudflare Gateway log metadata query
independently corroborated two successful `ws` records for
`openai/gpt-realtime-2.1`, each HTTP 200:

| Gateway time (UTC) | Gateway estimated cost (USD) | Payload collection |
|---|---:|---|
| 2026-12-02 13:04:28 | 0.000792 | `collect_log_payload=false` |
| 2026-12-02 13:06:15 | 0.001692 | `collect_log_payload=false` |

The two records have an estimated total USD 0.002484. Their request/response
bodies and log IDs were not accessed. These Gateway estimates do not replace
provider billing reconciliation. Cloudflare documentation defines
`collect_log_payload=false` as excluding request/response bodies from
collection; Gateway metadata (including model, status, time, and cost) remains
available in these records. This verifies the model's Gateway WebSocket route
and body-exclusion setting for these two sessions, but not the complete
conversation, audio quality, other logging paths, or provider-side retention.

The Cloudflare API independently confirmed the `djaveb-staging` Gateway has
`byok_only=true`, `collect_logs=false`, `cache_ttl=0`, one request per 60
seconds, and zero configured retries. It also returned one OpenAI provider
configuration with a secret preview and a `last_used_at` date of 2026-12-02.
The secret itself was not accessed. Those provider-configuration metadata alone
do not prove which model was used or whether a request succeeded; the two
separate Gateway log records above provide that route evidence.

## Gate status

| Gate | Status | Evidence and limit |
|---|---|---|
| OpenAI provider credential | **VERIFIED** | The founder confirms provisioning; Cloudflare metadata independently shows one OpenAI provider configuration. Secret contents were not read. |
| `gpt-realtime-2.1` through Gateway | **VERIFIED** | Founder confirmation is independently corroborated by two successful WebSocket log records (HTTP 200) for `openai/gpt-realtime-2.1`. This proves route compatibility for those sessions, not a complete conversation or handset integration. |
| Gateway collection-logging configuration | **VERIFIED** | Cloudflare API reports `collect_logs=false`. This verifies the configuration value only; it does not imply metadata logs are absent. |
| Realtime WebSocket payload collection | **VERIFIED FOR TWO RECORDED SESSIONS** | Both records had `collect_log_payload=false`, so request/response bodies were excluded from Gateway payload collection. Metadata remained. Other application/platform logging paths have not been audited. |
| Gateway metadata-log retention | **PARTIALLY VERIFIED; ACTUAL MODE UNCONFIRMED** | The account currently lists only `djaveb-staging`, created 2026-12-02, but prior deleted Gateways and which Gateway was first-ever are unverified. Cloudflare chooses the logging mode from first-Gateway history. Cloudflare documents a seven-day default retention for the current AI Gateway dataset through Workers Logs; see [Cloudflare dataset retention](https://developers.cloudflare.com/observability/logs/datasets/) and [AI Gateway logging](https://developers.cloudflare.com/ai-gateway/observability/logging/). Because first-Gateway history is unknown, the actual Gateway metadata retention mode is not confirmed. This does not establish OpenAI provider-side retention. |
| OpenAI/provider retention | **UNKNOWN** | Cloudflare BYOK does not provide Cloudflare ZDR. OpenAI organization approval/configuration has not been evidenced; live participant speech remains disabled. |
| OpenAI Zero Data Retention | **UNKNOWN** | BYOK does not provide Cloudflare ZDR. OpenAI organization approval/configuration has not been evidenced. Live participant speech remains disabled. |
| M19 cellular media RX/TX | **BLOCKED** | No independent digital RX/TX evidence excluding speaker/microphone acoustic coupling is recorded. This blocks handset media integration, not provider-only synthetic testing. |
| M21 mobile device lease/fencing | **NOT IMPLEMENTED** | No mobile acquire/renew/release integration with fenced lease generations is evidenced. |
| M22 provider session adapter | **NOT IMPLEMENTED** | `apps/voice-agent` remains gated on G2; no production adapter/session lifecycle, event validation, cancellation, backpressure, cleanup, or usage capture is evidenced. |
| G2 voice/runtime decision | **NOT COMPLETE** | A single model/Gateway verification does not satisfy the comparative voice/runtime benchmark or approved G2 ADR. |
| Cost ceiling | **NOT VERIFIED** | The two Gateway records show an estimated total USD 0.002484; this is not authoritative provider billing. The 1 request/minute limit is configured, but provider billing reconciliation and end-to-end enforcement against the 1,000 DZD total ceiling are not evidenced. |

## Separate no-call OPPO instrumentation check — 2026-12-05

The targeted command
`./gradlew :djaveb-bridge:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=dev.djaveb.bridge.ShizukuAppTelecomPreflightInstrumentationTest`
passed 1/1 on the OPPO CPH2203 running API 33. It exercised only the static
`ShizukuAppTelecomPreflight.accountListsMatch` function with fabricated
`PhoneAccountHandle` lists: exact set matching is order-independent and rejects
missing or duplicate handles. It did not inspect real phone accounts or SIM
state, contact Shizuku, place a call, capture or inject audio, send SMS, or
contact an AI provider/Gateway. The broader instrumentation suite stalled and
was stopped; it remains incomplete. This narrow unit-like device test changes
none of the M19–M22 gate statuses above.

## Current boundary

OpenAI Realtime through Cloudflare AI Gateway BYOK remains approved for
generated synthetic audio only. Do not send live participant speech, connect a
physical call to the provider, or enable visitor/public call dispatch under
this evidence. Do not persist audio or transcripts. A future synthetic request
must remain within the approved 1,000 DZD total-spend cap and configured
Gateway rate limit of one request per 60 seconds, and must wait for the
applicable logging and cost controls to be verified.

The M22.1 findings in [the original report](M22-1-findings.md) are a historical
snapshot of its read-only research pass. Its statements that the key was absent
and Gateway model compatibility was unknown describe that earlier state; this
follow-up supersedes those two current-status claims and the Gateway body-log
unknown for the two recorded sessions only. It does not close the remaining
gates in the table above.
