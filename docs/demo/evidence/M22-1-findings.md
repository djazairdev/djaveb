# M22.1 findings record — OpenAI Realtime media transport (issue #18)

**Historical snapshot:** This record describes the M22.1 research pass before
the later successful Gateway sessions. The founder's key-provisioning report
and the independently corroborated `gpt-realtime-2.1` verification are recorded
in [M22.2 Gateway verification status](M22-2-gateway-verification.md). Claims
below that the key was absent, no provider request had been sent, or model
compatibility was unknown describe only the earlier research state and are
superseded by that follow-up.

- Date checked: 2026-12-05
- Branch verified: `codex/staging-otp-fail-closed-clean` (never switched)
- Scope: "Immediate M22.1 tasks" only (tasks 1–5). M22.2–M22.5 implementation is BLOCKED and was not attempted.
- Method: read-only research plus documentation. No files outside `docs/` were
  touched, no provider API request was sent (public documentation pages only), no
  credentials were created or handled, no Cloudflare resource was changed, and no
  dependency was added. The findings record and the M22 plan-row correction were
  committed together as `ef35c65` after the research pass.
- Provenance: findings are transcribed from the M22.1 discovery result (prior
  result 1, tasks 1–3 and 5). No additional provider claims were introduced.

## 1. Transport path — documented, current-model compatibility unverified

OpenAI Realtime over the Cloudflare AI Gateway BYOK WebSocket path is documented:

- Cloudflare AI Gateway documents a Realtime WebSockets API with OpenAI as a
  supported provider:
  `wss://gateway.ai.cloudflare.com/v1/<account>/<gateway>/openai?model=...`
  (source: Realtime WebSockets API page, dateModified 2026-04-20; launch
  changelog 2025-03-20). Authentication is via headers or
  `sec-websocket-protocol`. BYOK on this path is explicitly supported:
  "Provider specific API Keys can also be alternatively configured on AI Gateway
  using our BYOK feature. You must still include the cf-aig-authorization header
  in the websocket request."
- BYOK semantics (BYOK page, dateModified 2026-11-04): the gateway substitutes
  the stored key only when the provider Authorization header is absent; always
  still send `cf-aig-authorization`. Keys are stored via Secrets Store.
  BYOK-only is enforced with `byok_only:true` ("Require provider credentials");
  otherwise missing credentials return error 2044.
- Current OpenAI endpoint (voice-websockets guide + API reference, checked
  2026-12-05): `wss://api.openai.com/v1/realtime` with
  `?model=gpt-realtime-2.1` (or `call_id`/`intent` params), Bearer auth, no beta
  header. Model page `gpt-realtime-2.1`: supported ONLY on `v1/realtime`; 128k
  context, 32k max output; audio $32/$64 per 1M input/output tokens, text
  $4/$24; tiered RPM/TPM limits (Build 400/200k, Launch 10k/4M, Grow 20k/15M).
- GAP: Cloudflare's OpenAI example still uses the stale
  `gpt-4o-realtime-preview-2024-12-17` plus `OpenAI-Beta: realtime=v1`.
  Cloudflare docs state no supported-model/version list and do not say the
  gateway transparently proxies GA models. Whether `gpt-realtime-2.1`
  (`session.type` realtime, no beta header) works through the gateway WebSocket
  proxy is UNKNOWN from docs — it must be proven by the gated synthetic request
  (M22.2+, still blocked). Do not infer from HTTP chat-completions support.

## 2. Unified Billing — not documented for WebSocket; disabled on the selected path anyway

- Unified Billing page (dateModified 2026-12-04): "works in two ways: through
  the AI binding or through the HTTP API" (`env.AI.run`, REST `/ai/v1/*`,
  provider-native HTTP endpoints). WebSocket/Realtime appears nowhere on the
  page. Credential precedence is described in HTTP-header terms. UNKNOWN whether
  Unified Billing supports Realtime WebSocket at all, and how WebSocket sessions
  would count against the 200 req/60s/gateway Unified Billing limit.
- The selected gateway is BYOK-only ("Require provider credentials"), which
  blocks Unified Billing fallback entirely. Unified Billing is therefore both
  unverified for WebSocket and out of scope for the selected configuration.
- Cost metrics page (dateModified 2026-09-24): costs are token-based estimations
  only where models return token data + model name; "refer to your provider's
  dashboard for the most accurate cost details"; nothing WebSocket-specific —
  UNKNOWN whether Realtime WebSocket sessions yield AI Gateway cost metrics.

## 3. Zero Data Retention — unavailable on the Cloudflare BYOK path; eligible-but-unapproved on the OpenAI side

- Cloudflare ZDR (Unified Billing page): "ZDR only applies to Unified Billing
  requests that use Cloudflare-managed credentials. It does not apply to BYOK
  or other AI Gateway requests." On the selected BYOK path Cloudflare ZDR is
  definitively NOT available (recorded `zdr:false` is consistent). "ZDR does not
  control AI Gateway logging" — separate control.
- OpenAI ZDR (your-data page, checked 2026-12-05): `/v1/realtime` row =
  training No, abuse-monitoring retention 30 days, application-state None, ZDR
  eligible YES. But ZDR/MAM require prior OpenAI approval + additional
  requirements via sales, then org/project-level configuration. Org approval
  status UNKNOWN (no key provisioned, no org on record). Default without
  approval: customer content in abuse-monitoring logs up to 30 days.

## 4. WebSocket payload logging — connection logging proven to exist; payload contents unknown

- AI Gateway logs are enabled by default; "Each log can include the prompt,
  response, provider, timestamp, status, token usage, cost, duration, and user
  agent" (Logging page, dateModified 2026-11-25). The legacy Logs request-type
  filter explicitly includes "WebSockets" — WebSocket connections produce log
  entries.
- UNKNOWN from docs: what a Realtime WebSocket entry contains (per-message audio
  frames? transcripts? connection-level only?), whether base64 audio payloads
  are captured, whether `cf-aig-collect-log` / `cf-aig-collect-log-payload`
  headers work on the WebSocket handshake. The repo records collection logging
  off on `djaveb-staging`, but no doc states that "off" suppresses WebSocket
  entries. Unified Billing/x402 requests are always logged (metadata, no
  bodies) — not applicable to the BYOK path, but shows logging-off is not
  absolute in general.
- REQUIRED TEST (before any provider request): with collection off, confirm zero
  WebSocket entries; optionally with collection on in an isolated check, inspect
  exactly what a WebSocket entry stores. Docs alone cannot close this gate.

## 5. Retention controls — documented, but which system applies is unknown

- New system (first gateway on/after 2026-09-24): Workers Logs, maximum
  retention 7 days, volume-based pricing, head sampling controls volume, no
  per-gateway TTL control documented; data location follows Customer Metadata
  Boundary if configured, else global core DCs.
- Legacy (gateway before 2026-09-24): "persists stored logs until you delete
  them"; manual dashboard/API delete + Automatic Log Deletion toggle
  (oldest-first at limit); no time-based expiry. The account is Workers Paid
  (staging README, 2026-11-30) so the legacy cap would be 10M logs/gateway — IF
  legacy applies.
- UNKNOWN: the creation date of gateway `djaveb-staging` is not recorded in the
  repo, so Legacy vs Workers Logs applicability is undetermined. OpenAI side:
  30-day abuse-monitoring default; no customer-configurable shorter retention
  short of ZDR/MAM approval.

## 6. Historical go/no-go recommendation at the M22.1 research cutoff

NO-GO for any provider request today (unchanged); CONDITIONAL path forward:

- Transport is documented for OpenAI Realtime WebSocket via Gateway+BYOK, but
  current-model (`gpt-realtime-2.1`) compatibility is docs-unverifiable and must
  be proven by test.
- Privacy posture on BYOK: no Cloudflare ZDR; Gateway logging-off must be
  verified to cover WebSocket; OpenAI default 30-day abuse retention applies
  until/unless org ZDR is approved.
- Recommendation: (a) NO-GO on live participant speech, calls, and any
  non-synthetic traffic — stays blocked; (b) CONDITIONAL-GO on the
  already-approved generated-synthetic-audio experiment ONLY after: the OpenAI
  key is securely provisioned, WebSocket logging behavior is empirically
  verified (section 4 test), spend accounting is reconciled against the 1,000
  DZD cap using provider-side metering (Gateway cost metrics unverified for
  WebSocket), and this M22.1 contract is reviewed by the M19/M20/M21 owners.
  M22.2–M22.5 implementation remains BLOCKED per the issue.

## 7. Proposed narrow provider/session contract (for owner review; no code written)

- Transport: server-side WSS only (API Worker/DO leg), URL
  `wss://gateway.ai.cloudflare.com/v1/{account}/djaveb-staging/openai?model=gpt-realtime-2.1`;
  the handshake sends `cf-aig-authorization` and NO provider Authorization
  (BYOK substitution); never from Android/browser; no long-lived credential on
  device. No `OpenAI-Beta` header unless gateway-compat testing proves it
  needed.
- Audio: PCM16 mono 24 kHz both directions
  (`session.audio.input.format` / `session.audio.output.format` =
  `{"type":"audio/pcm","rate":24000}`; OpenAI reference: "Only a 24kHz sample
  rate is supported"). G.711 pcmu/pcma rejected for the POC (cellular-side
  format TBD by M19; resample natively). Base64 JSON events: input via
  `input_audio_buffer.append` (chunks far below the 15 MB cap; small fixed
  frames), output via `response.output_audio.delta`.
- Session: `session.update` (`type` realtime, instructions, voice,
  `turn_detection`); VAD default on; barge-in deferred so propose
  `interrupt_response=false` (turn-taking) pending owner decision; session max
  is 60 min (OpenAI) but the POC bound is the 120 s call cap — shorter wins;
  close on call end; never resume stale audio.
- Cancellation: local stop authoritative → `response.cancel` +
  `output_audio_buffer.clear` +
  `conversation.item.truncate(audio_end_ms=played)` + input halt; observe
  `response.done` `status=cancelled` asynchronously; never block teardown on it.
- Backpressure: bounded byte+duration queues, drop expired audio, generation
  counter for stale-turn discard, observe `rate_limits.updated`, fail closed on
  429/error; no provider-path retries (gateway already no-retries).
- Cleanup: explicit WebSocket close, session teardown, confirmed cleanup or
  quarantine-on-uncertainty; persist no audio/transcripts; redacted metadata
  only (session/run IDs, timings, error codes, billed units).
- Responsibility split: M19 media (native capture/injection, 24 kHz resample,
  framing, jitter/playout buffers, independent RX/TX proof with acoustic
  exclusion; owns handset↔server media leg); M20 call identity/cancellation
  (Telecom lifecycle, owned-call correlation, ledgers, 30/120 s watchdogs,
  local stop; provider session bound to attempt ID, teardown on call end); M21
  device command/lease (control channel, fenced lease acquire/renew/release
  across the call, command ack, quarantine; provider session must not outlive a
  valid lease); M22 provider transport (server WebSocket, session config, event
  validation/bounds, usage capture, error redaction, cancellation propagation,
  cleanup confirmation; owns secrets server-side).

## 8. Missing-provider-abstraction finding and decision

FINDING (as of the M22.1 research cutoff; runtime remains unimplemented):
`apps/voice-agent` exports only `moduleId` (`src/index.ts`); README gates runtime
on G2; PRD V6/E17 transport unselected; D-03/D-06/W06 recorded no adapter, key,
or provider request. The follow-up confirms the key and Gateway test have since
been completed; no provider adapter or G2 runtime was added.

DECISION: no production adapter until this contract is reviewed by the
M19/M20/M21 owners and G2 selects the runtime. No stub was created in
production code.

## 9. Exact unknowns (no inference made)

- U1: `gpt-realtime-2.1` compatibility through the gateway WebSocket proxy.
- U2: Unified Billing support for Realtime WebSocket.
- U3: WebSocket cost-metric availability.
- U4: WebSocket log entry contents + whether logging-off suppresses them +
  per-request WebSocket logging headers.
- U5: Legacy vs Workers Logs applicability for `djaveb-staging`.
- U6: OpenAI org ZDR approval status.
- U7: Gateway WebSocket idle/connection limits and Cloudflare-side rate limiting
  for WebSocket.

All require credential-gated empirical checks (M22.2+), not more doc reading.

## 10. M22.1 task traceability

- Task 1 (verify endpoint/version, Unified Billing, ZDR, payload logging,
  retention from primary docs): sections 1–5.
- Task 2 (record sources, date, unknowns, go/no-go; no request/credential/
  resource change): this whole record; sections 6 and 9.
- Task 3 (propose provider/session contract and M19/M20/M21/M22 split): section 7.
- Task 4 (reconcile the stale M22 row in `docs/DEMO-implementation-plan.md`
  with D-03): companion edit to the M22 row in that plan; generated synthetic
  audio approved only after its gates, live participant speech disabled.
- Task 5 (record the missing-provider-abstraction finding and decision; no
  production adapter): section 8.

## 11. Status

M22.1 documentation complete at its research cutoff. M22.2–M22.5 status was
BLOCKED at that time; see [the M22.2 follow-up](M22-2-gateway-verification.md)
for current key, model-route, and payload-collection evidence and remaining
gates.
