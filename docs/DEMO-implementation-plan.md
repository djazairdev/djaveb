# DEMO — implementation plan

**Product:** Algerian AI telephone workflow automation (bring your own authorized business SIM)
**Version:** 1.0 | 2026-11-27 | **Status:** active implementation plan; verified work and blockers are recorded in `docs/demo/progress.md`.
**Primary milestone:** a signed Android APK that a nontechnical business owner can install, configure, and use to complete a real, consented AI demo call; a public acquisition site that can recruit and convert qualified testers when release gates pass.
**Long-term product:** a no-code, n8n-style AI telephone automation platform; the demo is its first vertical slice, not throwaway code.
**Baseline:** `AI-Voice-Platform-PRD.md` (place at `docs/PRD.md` if not already present). This plan changes its product scope and sequencing for the demo only; its security, legal, experimental, and engineering hard gates remain binding.

## 1. Start here — mandatory instructions for Codex

**Begin implementation now. Start with M01, M02 and M03 in order. Do not produce another plan instead of working.** Inspect the repository, preserve existing work, create the smallest runnable Nx Android application, and build toward the real Cloudflare-connected mobile flow. Do not wait for all Cloudflare experiments, a complete PRD rewrite, a dashboard, or legal review to start safe local engineering. The original PRD's restrictions on starting product screens are superseded only to start this production-like app work; local platform tests use Miniflare and synthetic fixtures stay in test/experiment harnesses. Never present synthetic call progress or outcomes as a user-facing demo or relax real-call/release gates.

1. Read this file, the complete baseline PRD, scoped `AGENTS.md`, existing ADRs, and available custom agents. Inspect existing files and test commands before scaffolding; reuse working code. Maintain `docs/demo/progress.md` with each ticket ID, status, evidence and next action.
2. Make the mobile app the first runnable product surface. In the first work session create/reuse the native Android build, launch it on an available emulator or test device, establish analytics instrumentation, and initiate Product Design for the first screen. If an emulator or design approval is missing, continue with non-UI native/domain tasks. No claim of a successful launch without evidence.
3. For **every screen or materially new screen state**, invoke `[$product-design](app://Plugin_fa77aec24fc08191bc6e57f377126d76)` before writing its UI code. Follow §5. Start headless native experiments and design in parallel. Do not create generic UI placeholders to bypass design review.
4. Execute tasks in dependency order; parallelize only isolated tasks with nonoverlapping write ownership. Each ticket is one small behavior or experiment, one reviewable change. If a ticket spans multiple independently verifiable behaviors, split it into numbered subtasks before editing. Prefer thin vertical slices. Do not batch unrelated tasks into a single completion claim.
5. Use the existing `architect`, `implementer`, `benchmark`, `reviewer`, `verifier` custom agents if available. The main agent owns orchestration and final acceptance; use architect for risky decisions, benchmark for experiments, implementer for code, and independent reviewer/verifier for each nontrivial change. If subagents are unavailable, report that explicitly; do not pretend independent review occurred. Keep a fresh-context review gate for high-risk work. Reviewers must not modify production code. No automatic production deployment or live call without owner approval.
6. Inspect current official documentation and pinned dependencies before relying on a new API. Do not invent package versions, configuration fields, call capabilities, benchmarks, permissions or compliance approvals. Do not bypass platform controls, store policies or carrier restrictions. If access is blocked, record exact cause, reproduction and next safe work; continue unrelated tasks. Never substitute mock evidence for live evidence.
7. Never silently remove a requirement, weaken tests, fake a call outcome, conceal an unsupported device, or use an acoustic speaker/microphone workaround as proof of digital call media access. No root/custom ROM as a demo requirement. Every nontrivial task must pass applicable tests, traceability, independent review and design QA (for UI). Fix defects and repeat checks before marking `VERIFIED`.
8. Do not request blanket approval for the whole plan. Ask only for specific required decisions, hardware, cost/credentials, approved visual target, or authorized test/release action. No destructive commands, external charges, signing-key generation on behalf of the owner, or production changes without appropriate authorization.

## 2. Product scope and launch assumptions

### 2.1 The first real experience

A business owner sees an honest video ad, visits the Arabic-first site, checks requirements, obtains a signed APK through an approved distribution route, opens it, follows a short Shizuku setup wizard if that candidate passes, selects an available ready-made template, enters fictional example business details and an explicitly authorized test destination, reviews the action and operator charges, and starts one real AI call only when every device, backend, legal and authorization gate passes. The app shows the actual call result or actual failure. If a real call is unavailable, the call action stays unavailable; there is no simulated call mode or fabricated outcome. Default UI uses Algerian-friendly Arabic with RTL, French and English locale support. Spoken target: Algerian Darija with French code-switching, not generic Arabic only. Do not require a web dashboard, workflow graph knowledge, developer account, provider API key or payment to run the demo.

### 2.2 Scope boundaries

| Included in demo | Explicitly deferred |
|---|---|
| Android gateway, guided setup and compatibility diagnostics; external Shizuku candidate | iOS gateway, rooted phones, bundled Shizuku fork, universal device support |
| Secure server-side call authorization, per-device stop, session controls, five proposed free AI demo attempts | Unattended bulk dialing, cold sales, arbitrary destination access, telecom resale |
| Versioned reusable workflow runtime, 15 bounded node types, ready-to-use template catalog | React Flow visual editor, user-authored executable code, public workflow marketplace, hundreds of integrations |
| Four transactional outbound templates using real API/device state; optional receptionist template only after actual inbound capability and authorization pass | User-facing call simulations, production clinical workflows, live patient data, unrestricted inbound listening or background interception |
| Cloudflare-first backend, selected voice engine, safe trial enrollment, usage limits and event analytics | Full merchant dashboard, CRM, multi-user RBAC product, billing/payment, storefront connectors |
| Landing page, download/onboarding/support/pilot forms, privacy/legal pages, ad attribution | Public launch before verification, fake testimonials, unverified savings or compatibility claims |

The five free calls are a proposed experimental cap, not a promise of free carrier minutes. Make caps configurable server-side; review with owner before launch. In demo, use only consenting test participants and fictional business records. Prefer a dedicated business test handset. The medical template is strictly fictional appointment administration, never diagnosis, clinical advice, prescription or collection of actual health information. No production customer or patient data until separate commercial and legal approval.

**Owner product-flow decision (2026-11-28):** The mobile demo must use the real Cloudflare-connected API and actual device/provider state. Fictional sample business fields may be used through the real API and real authorized test calls; they are not actual customer records. Do not expose offline or synthetic call progress/results to the operator. Synthetic test fixtures and test-only adapters stay in isolated test/experiment harnesses; their outcomes never appear in product UI or count as product completion. If an approved real call route is unavailable, show the call capability as unavailable. Cloudflare behavior is tested with Miniflare or authorized staging, not mocked bindings.


## 3. Cloudflare-first architecture and code boundaries

Prefer the entire backend on Cloudflare if measured performance, security, provider retention, data-transfer rules and economics permit. Do not introduce NestJS, Redis, BullMQ, a VPS, LiveKit Cloud, Twilio or Retell by default. LiveKit self-hosted is a reference/fallback experiment. Versions and service limits must be validated on the actual account and staging environment.

```mermaid
flowchart TD
  Web[TanStack Start landing and forms] --> API[Hono Workers API]
  App[React Native UI] --> API
  App --> Native[Kotlin call and media engine]
  Native <-->|Authenticated control| Device[Device Durable Object]
  Native <-->|Selected real-time media transport| Voice[Selected voice adapter]
  API --> Runtime[Versioned workflow interpreter]
  Runtime --> Device
  Runtime --> Voice
  Runtime --> State[(D1 candidate)]
  Runtime --> Durable[Workflows or durable scheduler]
  Durable --> Queue[Queues for async jobs]
  API --> Events[Redacted analytics ingestion]
  Runtime --> Events
  Device --> Events
  Voice --> Events
  Events --> Metrics[Analytics store and aggregates]
  API --> Assets[Private R2 / approved APK distribution]
```

Audio frames must never pass through D1, Queues, Cloudflare Workflows or the React Native JS bridge. Native Kotlin owns framing/resampling/backpressure and call lifecycle; a server-side adapter owns AI streaming and secrets. Device DO owns active reservation, lease, fencing and stop state; call execution and durable run records own persistent status. Choose authoritative stores and reconciliation via ADR; do not depend on distributed exactly-once delivery. Use durable execution primitives only where their actual runtime semantics pass the spikes. R2 for controlled build assets and redacted artifacts, not default call recording. Use Workers AI or approved provider adapters; AI Gateway optional only after protocol compatibility. Analytics may use Cloudflare-native storage (D1 aggregates and/or Analytics Engine after retention/export validation); no mandatory third-party tracker.


## 4. Reusable workflow model — foundation for future React Flow editor

### 4.1 Domain requirements

- `WorkflowDefinition` is the canonical, runtime-agnostic graph document; UI layout metadata is separate. React Flow later edits this document through a serializer, not a new execution format. Never store React Flow internals as the domain schema.
- Version `schemaVersion`, immutable published `workflowVersion`, template identity, node type/config versions, input/output JSON Schema, execution policy and typed edges. Validate both at publication and runtime. Persist a digest and snapshot reference on every run. Published versions cannot be changed in-place. Migrations must preserve old runs or explicitly reject unsupported versions.
- Initial graph is a bounded DAG: one trigger, typed ports, no arbitrary loops, no dangling references, no unreachable nodes, at least one terminal path, no ambiguous multiple incoming edges or implicit joins. Restrict merges to explicit mutually exclusive branches with tested semantics; parallel execution/fan-out deferred. Retries are bounded engine policy, not graph cycles. Reject graph and resource size violations. Example limits: 32 nodes, 64 edges, 1 AI call per demo run, 180 seconds call duration, 10 minutes run lifetime; owner approves calibrated caps.
- Registry of node types contains config schemas, port schemas, required capabilities, executor, timeout/cancellation rules, retry/idempotency policy, and redaction classification. Execute from an allowlist only. Pure functions for expression evaluation; no eval, JS/Python user scripts, secret interpolation or unrestricted HTTP access. Expressions resolve approved typed variable paths; missing values fail closed.
- Business logic is deterministic. Voice agent extracts explicit structured outcomes and has narrowly scoped tools; no authority to choose destinations, add actions, change quotas, confirm uncertain responses or mutate external records directly. Validate outcomes against schema, recipient verification and explicit assent. Route `uncertain`, `wrong_recipient`, `no_answer`, `opt_out`, `failed`, `cancelled` separately. Terminal states are truthful; telephony connection ≠ successful business outcome.
- Durable runs and steps survive worker restarts and duplicate messages. States: `created`, `validated`, `awaiting_authorization`, `queued`, `running`, `waiting`, `succeeded`, `failed`, `cancelled`, `uncertain`; separate call attempt lifecycle (`reserved`, `dial_requested`, `dialing`, `connected`, `ended`, `unknown`). Enforce explicit transitions. Call retry after ambiguous dial is forbidden until reconciliation; duplicate messages may not create duplicate physical calls. Never resume stale audio. User stop cancels pending jobs and requests active call termination; verify real end or show unknown/manual recovery.
- No automatic real follow-up in public demo. Each outbound call needs a fresh, short-lived, server-authorized explicit local action bound to run, selected device and verified/approved test destination. Test harnesses may exercise trigger/retry logic with synthetic fixtures without dialing, but that mode is inaccessible from the app and never produces user-visible call states or product analytics. Product calls use only the real API/device route; if that route is unavailable, the call action is unavailable.

### 4.2 Canonical definition example (illustrative; implement and validate schema)

```json
{
  "schemaVersion": 1,
  "workflowId": "order-confirmation",
  "workflowVersion": 1,
  "inputSchema": {"type":"object","required":["orderId","item"],"properties":{"orderId":{"type":"string"},"item":{"type":"string"}},"additionalProperties":false},
  "policy": {"maxCalls":1,"maxCallSeconds":180,"mode":"explicit_demo"},
  "nodes": [
    {"id":"start","type":"trigger.manual","version":1,"config":{}},
    {"id":"call","type":"voice.call","version":1,"config":{"agentVersion":"cod-confirm-v1","direction":"outbound","destinationRef":"authorization.destination","inputRef":"input","outputSchemaRef":"cod-outcome-v1"}},
    {"id":"route","type":"logic.switch","version":1,"config":{"valueRef":"steps.call.output.status","cases":["confirmed","cancelled","no_answer","uncertain","opt_out","wrong_recipient","failed"],"defaultPort":"other"}},
    {"id":"ok","type":"control.end","version":1,"config":{"result":"confirmed"}},
    {"id":"cancel","type":"control.end","version":1,"config":{"result":"cancelled"}},
    {"id":"review","type":"control.end","version":1,"config":{"resultRef":"steps.call.output.status"}}
  ],
  "edges": [
    {"from":"start","port":"next","to":"call"},
    {"from":"call","port":"result","to":"route"},
    {"from":"route","port":"confirmed","to":"ok"},
    {"from":"route","port":"cancelled","to":"cancel"},
    {"from":"route","port":"no_answer","to":"review"},
    {"from":"route","port":"uncertain","to":"review"},
    {"from":"route","port":"opt_out","to":"review"},
    {"from":"route","port":"wrong_recipient","to":"review"},
    {"from":"route","port":"failed","to":"review"},
    {"from":"route","port":"other","to":"review"}
  ]
}
```

The runtime must distinguish technical failure from valid business cancellation and fail closed on malformed output. Destination is not stored in the template or its analytics. Keep destination and authorization as sensitive run context; no phone numbers in graph metadata. Add separate `WorkflowLayout` with positions, viewport and grouping later; changing it cannot change executable graph digest.

### 4.3 Initial node registry (15 types, deliberately bounded)

Build the small real executable core first. Implement the remaining types against demo-safe capabilities or fixture adapters after the first end-to-end call. Expose only enabled, tested capabilities through curated templates; no arbitrary node editor in demo. All 15 have real contract/executor tests; external integrations that are fixture-only must be visibly restricted and cannot be marketed as production-ready.

| # | Type | Contract and demo boundary | Task |
|---|---|---|---|
| 1 | `trigger.manual` | Validated input and user-initiated semantics only. The protected product API must verify and consume fresh run authorization before invoking the engine; this node is not proof of consent or authorization. | W04 |
| 2 | `trigger.schedule` | Durable schedule, time zone, cancellation; test-harness coverage only until a separately authorized product use is approved | W12 |
| 3 | `trigger.webhook` | Auth/signature, replay and schema checks; no autonomous real call | W13 |
| 4 | `voice.call` | Outbound call adapter; structured outcome, timeout, stop; inbound capability gated | W06 |
| 5 | `logic.condition` | Pure boolean expression, true/false | W05 |
| 6 | `logic.switch` | Typed enum routing, mandatory fallback | W05 |
| 7 | `logic.delay` | Persisted wake time; cancellation; no duplicate execution | W12 |
| 8 | `data.transform` | Allowlisted projection/mapping, bounded output | W07 |
| 9 | `data.extract` | Schema-constrained extraction with abstention; no free-form tool authority | W08 |
| 10 | `data.read_record` | Tenant/demo-scoped fictional record access | W09 |
| 11 | `data.update_record` | Idempotent, validated fictional record mutation; no customer-system write | W09 |
| 12 | `integration.http` | Fixed approved fixture/service destination; SSRF protection; no arbitrary URL | W14 |
| 13 | `integration.notify` | In-app demo result notification; no unapproved SMS/email blast | W15 |
| 14 | `voice.human_handoff` | Create human-review request; actual live transfer disabled until proven | W15 |
| 15 | `control.end` | Terminal typed result with safe failure propagation | W04 |

Each node must have success, invalid-config, error, cancellation and retry/replay tests as applicable; test-only fixtures must not return fabricated success to the app. Incoming call event trigger is a future registry extension (`trigger.incoming_call`) after separate inbound proof; it is not silently represented as manual/outbound call. The receptionist template is hidden or unavailable unless an actual inbound route is approved, implemented, and tested. Do not substitute an interactive simulation. A callback is an optional separate outbound template and must be called a callback, not inbound reception.

### 4.4 Template catalog and actual outcomes

All templates share the same engine, node registry, `voice.call`, authorization policies, design primitives and analytics. Each is immutable/versioned, localized, independently schema-validated, and includes a fictional input form, sample values, agent instructions, expected output, test cases, capability availability and disclosure. Provide one-tap sample filling; show simple business descriptions, never graph jargon.

| Template ID | Inputs (fictional only) | Outcome taxonomy and safety |
|---|---|---|
| `order-confirmation` | Order reference, item, amount DZD, quantity, sample delivery area | confirmed / cancelled / correction_requested / uncertain / common failures; never confirm ambiguous assent |
| `appointment-confirmation` | Fictional clinic label, appointment time, synthetic ref; no actual condition | attendance_confirmed / reschedule_requested / cancelled / uncertain; verify recipient, minimize detail; no medical advice or real booking |
| `delivery-coordination` | Parcel ref, proposed window, sample location | available / alternative_window_requested / unavailable / correction_requested / uncertain; no real courier dispatch |
| `customer-satisfaction` | Fictional service label, completed transaction ref | rated / declined / needs_followup / uncertain; bounded 1–5 rating, optional short sanitized reason; no outbound sales |
| `ai-receptionist` | Fictional business name, hours, bounded FAQ; available only with approved real inbound call capability | answered / callback_requested / needs_human / unknown from the actual inbound run; hide or disable until the real inbound route passes; no simulated incoming event or fake transfer |

Common results: `no_answer`, `wrong_recipient`, `opt_out`, `technical_failure`, `stopped`, `uncertain`. Terminal results include `runId`, `attemptId`, `templateId/version`, `status`, `reasonCode`, `durationMs`, `mode`, and template-specific validated fields; separate billable usage. No transcript or recording by default. Do not let the model generate a `verified` claim without business policy validation. More templates later use existing nodes; do not invent a new UI/runtime for each.

## 5. Product Design — mandatory before screen implementation

Use the Product Design plugin in a supported Codex/Work environment for **every** screen listed below, including site pages, forms, dialogs and material error/empty/loading states. This plan is not an approved visual design. If no approved visual target exists, run the plugin's context/brief workflow, then ideate three distinct directions and obtain owner selection before implementation, as required by the plugin. Establish a single approved design system early; subsequent screens reuse that direction, not three competing brands. When a selected target exists, ground the next screen in it and confirm the screen-specific target and states. For an approved reference use the relevant image-to-code/design workflow for visual guidance; implement production React Native or TanStack Start code separately, do not ship a browser phone mockup as the APK. For each screen record:

- `screenId`, purpose, audience, entry/exit, one primary action, locale/layout and actual states, acceptance criteria and design dependencies.
- Plugin invocation and design source (image/Figma/prototype), owner selection or existing approved design-system reference, screenshots with viewport, tokens, accessibility notes and approved copy. Store `docs/demo/design/<screen-id>/brief.md`, `source.*` (or durable authorized link), `states.md`, `approval.md`.
- No UI coding before source visual and relevant approval. If plugin unavailable, record `BLOCKED_DESIGN`; do native/backend/contracts/analytics work while owner resolves it. Do not silently replace the plugin with generic UI generation.
- After coding, capture real native emulator/device screenshots and web rendered screenshots in corresponding states, normalize density/viewport, compare source and implementation side-by-side using design QA, fix actionable P0–P2 visual/usability issues and recapture. A code-only review does not pass visual QA. Save QA result under `docs/demo/design/<screen-id>/qa.md`; preserve plugin-required report too. Test actual interactions, accessibility, focus/TalkBack, font scaling, RTL, keyboard, narrow screens, network/failure states and contrast. If source or screenshot unavailable, mark visual QA blocked.

### 5.1 Simplicity rules

One clear primary CTA per screen; progressive disclosure; no developer terminology such as nodes, transport, tokens, PCM or service permissions unless necessary for setup help. No mandatory account before exploring catalog. No mandatory survey before first call. Ask permissions just in time and explain why. Show which device/SIM is used, costs may apply, whether AI is active, and visible stop. Do not force users to navigate a web dashboard. Use short natural Arabic, French and English; RTL applies to layout, while numbers/IDs retain readable direction. Avoid generic dashboards, excess cards, gradients, dense controls, fake OS status bars or fake progress. 48dp target size on native, readable contrast, screen-reader labels and reduced-motion support. Default first-run locale from system with explicit switch; do not guess language from ethnicity. Test a small-device viewport plus common devices. Operational targets (hypotheses): compatible user can reach first call within 5 minutes excluding external activation/download delays; choose a template and start a new authorized call within 60 seconds after setup. Measure abandonment and actual time; don't hide prerequisites to meet targets.

### 5.2 Screen inventory (every row is a design gate)

| ID | Screen or state family | Required behavior | Implementation ticket |
|---|---|---|---|
| S01 | Welcome / language | Clear demo value, prerequisites, mode disclosure, continue | M05 |
| S02 | Device setup and readiness checklist | In one scrollable screen show Shizuku installed/running/authorized, active SIM selection, RX/TX audio evidence, and Cloud API reachability; use verified checkmarks or state-specific setup/test actions | M06 |
| S03 | Merged into S02 | Stable traceability ID only; all former setup states belong to S02/M06; do not create a separate route or reuse this ID | M07 (merged) |
| S04 | Merged into S02 | Stable traceability ID only; readiness and SIM selection belong to S02/M06; do not create a separate route or reuse this ID | M08 (merged) |
| S05 | Home / template catalog | Ready-to-use cards/list, availability, free trial balance, stop/access settings | M09 |
| S06 | Template detail + input | Shared schema-driven form, localized samples, fictional data warning | M10 |
| S07 | Review / consent / test destination | Recipient authorization, AI disclosure, number verification, operator charges, explicit call action | M11 |
| S08 | Call in progress | Actual state, duration, AI indicator, stop, connection/unknown outcomes; never fake waveform/connected state | M12 |
| S09 | Result | Truthful outcome, mode, duration, quota, safe retry/new run, feedback | M13 |
| S10 | History | Minimal local/server authorized recent results, no raw transcript by default | M14 |
| S11 | Feedback / pilot | Optional rating, issue category, request pilot; minimal data and consent | M15 |
| S12 | Settings / privacy / help | Language, device disconnect, pause, data rights, troubleshooting, support, terms | M16 |
| S13 | Quota / recovery dialogs | Exhausted quota, denied permission, unsupported hardware, interrupted network, app update/reboot; no auto-dial | M17 |
| L01 | Landing homepage | Demo proof, templates, compatibility, transparent CTA | L03 |
| L02 | Download and setup | Version, requirements, official signed APK, checksums, instructions, recovery | L04 |
| L03 | Early access / pilot form | Qualified voluntary lead, validation, consent and success | L05 |
| L04 | Feedback/support | Minimal actionable issue, no sensitive attachments by default | L06 |
| L05 | Legal pages | Privacy, terms, data rights, acceptable use, third-party disclosures | L07 |
| L06 | Confirmation/error/404 | Clear next action, accessible form states and safe fallback | L08 |
| L07 | Four-step Call Me modal | Landing overlay for phone confirmation, OTP, real call status, and optional feedback and pilot qualification. Reuse the existing landing identity and document all loading, error and recovery states in §9.2. | L12 |

A screen family can share one approved design across variants, but QA must cover each material state. Do not require user to approve an invented design after code is written.

## 6. Analytics from day one — measurable funnel, not surveillance

Implement event contracts and local instrumentation in M02–M03 before the first UI feature. The debug sink is local developer instrumentation, not an operator demo or product success signal. Use common SDK in mobile and landing; backend emits authoritative events for server-controlled facts. Synthetic modes are reserved for isolated test/experiment harnesses and are excluded from production product analytics. Separate product analytics from redacted diagnostic traces, metering, audit logs, and business records. Do not infer installs from downloads, or technical completion from provider connection. No advertising pixel or third-party cookie by default; apply approved consent rules before any external marketing tracking.

### 6.1 Event contract

`eventId` UUID (dedup key), `eventName`, `schemaVersion`, `occurredAt` UTC, `receivedAt` UTC server-side, `source` (`web|mobile|api|device|voice|workflow`), `environment`, `mode` (`simulation|live_test|not_applicable`), random first-party `anonymousId`/`installationId` where permitted, `sessionId`, optional scoped `runId`, `attemptId`, `templateId/version`, `appVersion`, `locale`, coarse `deviceModel`/OS family only when justified, `campaignId` (allowlisted), bounded `properties` by event schema. `simulation` is reserved for non-product test/experiment harness events; reject or exclude those events from production app usage and conversion metrics. Never send full phone numbers, raw destination, IMEI, contacts, SMS, OTPs, names, email, real patient/order details, raw audio, transcripts, prompts, exact location, arbitrary exception messages or free-form feedback through analytics. No cross-app fingerprinting. Keep PII in restricted lead/support storage separate from events. Document deletion, retention (proposed 90 days raw event metadata; approve before use), lawful basis and consent; pseudonymous IDs are still potentially personal data.

Offline mobile queue bounded and deduplicated, encrypted or private app storage as required, with exponential backoff and expiry. Ingestion validates schema, source, size, auth and rate; rejects unknown fields, drops sensitive payloads, prevents replay inflation. Server timestamps and unique event IDs; never trust client events for billing, call authorization or quotas. Link landing attribution to install only through an explicit short-lived first-party opt-in code/link; do not assume sideload referrer is available. Record unknown attribution as unknown.

### 6.2 Event catalog (required)

| Event | Authoritative source | Meaning / permitted properties |
|---|---|---|
| `landing_viewed`, `demo_cta_clicked` | web | campaign code, locale, CTA location, consent state |
| `apk_download_requested`, `apk_download_served` | web/server | release ID, response status; served is not confirmed installation |
| `app_first_opened`, `app_session_started` | mobile | random install ID, app version, locale; first-open dedup |
| `onboarding_started`, `onboarding_step_completed` | mobile | step enum, elapsed bucket |
| `compatibility_checked` | mobile/device | supported/unknown/unsupported, reason code, OS/device family if approved |
| `shizuku_setup_started`, `shizuku_setup_completed` | mobile | state/elapsed, no credentials |
| `permission_prompted`, `permission_granted`, `permission_denied` | mobile | approved capability enum |
| `device_ready`, `device_unavailable` | device/server | reason code, state transition |
| `template_viewed`, `template_selected` | mobile | ID/version, capability/mode |
| `demo_input_validated`, `demo_authorization_requested` | mobile/server | valid/invalid reason, no field values |
| `demo_authorization_granted`, `demo_authorization_denied` | server | reason, authorized run ID |
| `call_attempt_started`, `call_connected`, `call_attempt_ended` | device/server | attempt ID, duration bucket, failure reason |
| `workflow_run_completed`, `workflow_run_failed` | runtime | template, terminal result enum, technical status, mode |
| `first_live_call_completed`, `repeat_live_call_completed` | server aggregate | dedup by trial ID, actual live technical completion |
| `demo_outcome_verified` | runtime | verified policy outcome only, never model guess |
| `call_stopped`, `opt_out_registered` | server/device | safe enum, no destination |
| `quota_exhausted` | server | remaining allowance, no raw number |
| `feedback_submitted`, `pilot_request_submitted` | server | category/rating bucket and success, no content |
| `support_request_submitted`, `data_deletion_requested` | server | category, success only |

### 6.3 Acquisition and quality reporting

Produce a restricted internal report (CLI/CSV or protected minimal web report, not a full dashboard) with unique eligible visitors, download served, actual app first opens, setup start/completion, compatibility denominators (include unknown), permission denial, time to readiness/first real call, template popularity, live technical completion, verified outcomes, repeat calls, quota exhaustion, pilot requests and paid pilot conversions (manual verified records later). Include the [Call Me funnel](#92-four-step-call-me-modal) with step abandonment, satisfaction, business qualification, pricing interest, pilot requests and verified paid conversions. Segment actual product usage by device family, locale, campaign and template; keep experiment/test-harness metrics in a separate report and never count them as product conversion. Never expose small cohorts with identifiable data. Report event gaps, sample sizes, cost per acquisition and cost per verified outcome; no fake investor traction. Define cohort windows and dedup rules before launching. Report raw counts and denominators, not vanity metrics. Proposed first milestone from product discussion: 200 downloads, 100 first opens, 60 configured compatible devices, 40 completing first live call, 25 completing multiple live calls, 10 pilot requests and 5 paying pilots. These are hypotheses, not promises or release requirements. Investigate failure/rejection reasons and compare actual observed conversion.


## 9. Landing page and conversion requirements

Build landing after mobile first slice begins; the public acquisition CTA must match actual release state. No signup-only campaign as substitute for the demo. The site should be fast, mobile-first, Arabic RTL primary, French/English available. TanStack Start + Tailwind/shadcn, approved Product Design visuals; choose supported Cloudflare deployment after spike. Design and code the following:

| Section / page | Required content / behavior |
|---|---|
| Hero | Existing authorized business number, AI phone workflow value, clear supported-device/availability qualifier, primary "Try the demo" CTA only when released; prelaunch "Request demo access" otherwise |
| Real demo proof | Consent-cleared real video/audio showing an actual phone call; caption/accessible transcript; no fabricated call or auto-play audio. Omit call footage until actual proof is available; do not substitute synthetic call concepts. |
| How it works | Download → compatible phone/setup → choose template → consented test call → result, explain external Shizuku requirement only if selected |
| Templates | Four outbound templates with per-template availability. Show the receptionist only after the real inbound route passes its approval and acceptance gates; otherwise omit or show unavailable, never simulation. |
| Trust & control | Dedicated business device recommendation, limited permissions, explicit authorization, stop control, no recording default if verified, approved data flow/retention; AI disclosure and recipient consent |
| Compatibility | Published exact tested models/OS/carrier conditions; unknown is unknown, not a compatibility guarantee; requirements and reboot/activation limits |
| Trial terms | Five proposed AI demo attempts once approved, no subscription, normal carrier charges may apply, safety rules, eligibility and limits |
| FAQ | What is AI calling? Which phones? Why Shizuku? Is it rooted? Existing SIM? Data access? Costs? Reboot? Stop? Unsupported phones? Medical limitations? How to join pilot? Answer based on evidence, not promises |
| Download / setup page | Current signed APK, package/version/build date, min OS, hash and published signing certificate fingerprint, official HTTPS URL, install/update guidance and support; no instructions to disable device security; no APK for blocked release |
| Early access/pilot form | Qualified voluntary lead; requested business task, sector, approximate daily call volume, dedicated device preference, contact and consent |
| Feedback and support form | Issue category, app version/device model optional, description without PII, reply email optional/required only for response, no uploads by default |
| Privacy / terms / acceptable use / data rights | Reviewed real operator and provider processing disclosures, limitations, retention, legal contact, opt-out, access/deletion, terms for trial, business use, safety and support |
| Footer | Product identity/contact, languages, legal pages, support, release status; no fake endorsements/logos |

Forms must validate client and server, be accessible, prevent spam/rate abuse (Turnstile or equivalent validated), handle retry idempotently, protect against CSRF/injection, show success only when durable write succeeded, never leak data in URLs or analytics, and offer optional marketing consent separate from responding to the request. Do not gate the demo behind a qualification survey. Recommended form schemas:

- `pilot_request`: business sector enum + other, desired workflow enum + other, daily calls range (0–10/11–50/51–200/200+), dedicated-phone willingness yes/no/unsure, contact method and email or phone when appropriate, optional business name, purpose notice, separate marketing opt-in. Do not collect sensitive medical/business records.
- `early_access`: email, business sector optional, template interest optional, permission to notify about availability; clear withdrawal route. Use only if download not released/invite access.
- `feedback`: rating 1–5 optional, category, template/version and app version if authorized, optional short text, optional reply email; warn no customer/private data, restrict access to raw message.
- `support`: issue category, device model/OS optional, app version, short sanitized description, reply email, consent to respond; avoid IMEI, logs with numbers or unrestricted attachments.
- `privacy_request`: type access/delete/withdraw, contact/identity verification through approved process, minimum required data; do not expose other users' records.

Landing events in §6; campaign-specific UTMs allowlisted, no raw URL query retention, referrer privacy, meaningful consent and optional attribution. Add OG metadata, localized title/description, canonical/hreflang, sitemap/robots, status-aware indexing, accessible semantic HTML, keyboard navigation, validation labels, no layout shift. Test low-bandwidth/mobile. Proposed web targets LCP ≤2.5s, INP ≤200ms and CLS ≤0.1 at field p75 when measurable; lab evidence is not field data. Instrument lab on representative mobile throttling before launch, record actual results. Separate preview environments and production; no secrets in client bundle.

### 9.1 Visitor phone verification in staging

Use **Djaveb Android SMS delivery** for the allowlisted staging visitor POC. The founder-managed OPPO CPH2203 sends through Djezzy in SIM slot 1 using `SmsManager` in Djaveb's normal Android process. The [D-06 OTP plan](benchmark/d06-implementation-plan.md#visitor-otp-delivery) records the one-shot debug SMS evidence, full request lifecycle, and staging activation gates. For M20 call control, the founder superseded the earlier Shizuku-only decision: use public TelecomManager with user-granted ROLE_DIALER/InCallService. Shizuku remains a diagnostics and separately gated media-access candidate; it does not place or end calls.

Use the [shared landing verification contract](demo/landing-verification-contract.md) for requests, delivery status, resend, code confirmation and invalidation. A16a owns Turnstile validation, consent and destination binding, OTP generation, the persisted five-attempt budget, quotas, and SMS accounting within the **1,000 DZD** combined cap. A16c owns code verification and single-use consumption: wrong attempts decrement atomically and exhaust the budget, while valid-code consumption is atomic with authorized call/outbox creation or a no-call handoff. The web agent owns [landing tracker #5](https://github.com/djazairdev/djaveb/issues/5) and its existing child tasks. Backend and mobile implement A16a–A16c and M25. The web agent can use the schemas while the backend implements the routes and Android gateway. The landing page exposes only API-reported states such as pending, sent, expired, or failed.

Enable the OTP integration first in the approved allowlisted staging scope after the Djezzy SMS tariff, gateway provisioning, SMS history handling, and dispatch controls are verified. Call dispatch and public calling each require the existing approval and acceptance gates. See [D-03](compliance/d03-test-authorization.md#founder-poc-decisions-and-privacy-boundary-2026-12-02) and [W06](compliance/w06-real-call-readiness.md#founder-poc-decision-update-2026-12-02).

### 9.2 Four-step Call Me modal

Open a focused modal from the existing `CallMeForm` and keep the landing page layout. Ground the L07 design in the approved landing identity, existing components and `--djaveb-*` tokens. Use a restrained surface treatment with refined typography, subtle gradients and soft shadows. Keep one primary action per step and show a labelled, animated four-step indicator. The visual goal is a short, trustworthy product demo that makes conversation quality and pilot interest easy to evaluate.

#### Step 1 — Phone confirmation and security

- Show the selected template, call language and editable phone number. Validate the number and display the normalized destination before dispatching a verification request.
- Ask for explicit consent to receive the AI demo call, with clear disclosure and any applicable carrier charges. Render Cloudflare Turnstile and use **Send verification code** as the primary action.
- Wait for the API to validate consent and Turnstile and check the staging allowlist, gateway availability, quotas and spend cap. Advance on an accepted verification session and distinguish pending SMS from an API-confirmed send. Surface actionable server rejections.

#### Step 2 — OTP verification

- Use one accessible six-digit input with a polished segmented appearance, autofocus, paste support and platform one-time-code hints. Keep the digit order readable in Arabic RTL. Submit automatically when all six valid digits are present, with a keyboard-accessible verification action and a single request in flight.
- Show the destination, server-derived resend countdown, and distinct loading, invalid, expired, exhausted and delivery-failure states. Resend requires an explicit action. **Change number** returns to Step 1 and invalidates the previous challenge and consent binding before a new send. Resolve any outstanding verification response before allowing a new request.
- The backend consumes a valid code and queues exactly one authorized call atomically. Advance automatically to Step 3 when the response provides its call ID. Reconcile uncertain confirmations by status and reuse the same idempotency key for the same action. During OTP-only staging acceptance, show the actual verification and call-availability result.

#### Step 3 — Live call status

- Render queued, dialing, ringing, connected, completed and failed states from authoritative backend events or status responses. Handle cancellation, timeout, ambiguity and connection loss as distinct states when reported. Keep the localized status text visible and announce meaningful changes to screen readers.
- Use Voice Orbs' **Pulse Orb** as the decorative status visual, styled with existing `--djaveb-*` tokens. Show quiet rings while queued, a soft pulse while dialing or ringing, a steady glow on confirmed connection, and a static indicator on terminal outcomes. Drive the orb from the same backend state as the status text. Hide the decorative orb from assistive technology and omit microphone access, audio inputs and `levelRef`. [Pulse Orb](https://voiceorbs.vercel.app/orbs/pulse-orb)
- Bundle the MIT-licensed React and CSS source locally without a new runtime package. Pin the adapted source to an upstream commit, retain its required provenance notices, and record the license and attribution under `licenses/third-party/`. [Voice Orbs license](https://github.com/amunozdev/voiceorbs/blob/main/LICENSE)
- Derive live duration from the server's connected timestamp and reconcile on reconnect. Provide **Cancel call** when the backend allows it. Display cancellation as pending until the server confirms the result.
- Automatically move to Step 4 on confirmed successful completion. Show a clear terminal outcome and available recovery on failure. Reconnect status reads without replaying OTP confirmation, SMS sends, or call creation.

#### Step 4 — Optional feedback and business qualification

- Offer optional ratings for overall experience, Darija comprehension, voice naturalness and response speed. Provide a clear skip or close action, and allow a visitor to continue to qualification without ratings.
- Ask whether the visitor owns a business or is testing the technology. Progressively reveal business type, daily call volume and current calling process for business visitors. Use short, localized choices and keep the qualification criteria explicit and owner-approved.
- Present approved pricing and a **Request a paid pilot** action to qualified prospects. Use the approved pilot intake path and keep pilot interest and confirmed payment distinct. Pricing, qualification criteria and the paid pilot offer require owner approval before activation. Checkout and billing have their own commercial scope.

#### Responsive behavior and recovery

- Use Framer Motion (Motion for React) for short, smooth step and status transitions. Stabilize the dialog shell and scroll region to avoid layout jumps with validation copy, translations or progress updates. Respect the user's reduced-motion preference and use a static Pulse Orb and progress indicator in that mode. [Motion reduced-motion configuration](https://motion.dev/docs/react-motion-config#reducedmotion)
- Center the modal on desktop and use a full-screen experience on mobile with safe-area padding, keyboard-aware scrolling and a reachable CTA. Support native Arabic RTL and French/English LTR via shared i18n. Use an accessible dialog title, focus trap and return focus, labelled controls, keyboard navigation and screen-reader announcements for meaningful changes.
- Preserve the active step and recoverable request context in memory through temporary connection failures. Reconcile status from the API on reconnect, show loading, timeout and recovery explicitly, and use stable idempotency keys to prevent duplicate submissions. Keep phone numbers, OTPs, Turnstile tokens and credentials out of persistent browser storage. Closing an active call modal must give the visitor a clear way to return to status or request cancellation.

#### First-party funnel instrumentation

Use the shared §6 event contract and A11 ingestion. Correlate events with an opaque, scoped funnel ID. Use allowlisted locale, template, step, status and reason codes. The web can report presentation and intent. The server owns verified, completed, persisted or paid milestones. Apply the existing analytics consent, retention, redaction and environment isolation rules.

| Funnel stage | Measurements and authority |
|---|---|
| Entry and progress | Web records modal opened and each step displayed or explicitly dismissed. Report step abandonment once per step and session, separating explicit dismissal from inactivity after a defined window. A temporary disconnect alone does not count as abandonment. |
| Verification and call | API records OTP requested, confirmed sent or failed, verified or expired, and real call outcome. Deduplicate outcomes on replay and reuse the existing authoritative call events. |
| Satisfaction and qualification | API records saved feedback and rating buckets and the approved qualification outcome. Use bounded categories, and group small cohorts in reports. |
| Pricing and paid pilot | Web records pricing viewed and paid pilot CTA clicked. API records a durable pilot request. Count paid pilot conversion once from confirmed payment or an owner-verified paid record. |

Never send phone numbers, OTPs, conversation content, transcripts, audio, Turnstile tokens or free-form answers to analytics. Keep analytics failures independent of the demo flow. Verify actual emitted payloads and consent behavior before collecting funnel metrics.

## 10. Executable backlog — small focused tickets

**Execution order:** first M01–M04, then M18, then the E02 Shizuku API/source/permission/license audit and A01 API health/origin readiness, then M06, then M05. M18 establishes the native capability/routing boundary without call permissions. M06 owns one combined S02 setup/readiness checklist, including former M07/M08 requirements; owner approval, E02, A01, a configured mobile API origin, and READ_PHONE_STATE authorization gate the relevant checks. M09 now provides S02's localized Browse templates action after both initial checks resolve or time out, even when setup remains incomplete. M06 remains partially verified while physical-device lifecycle/SIM and live staging health evidence remain outstanding. M07 and M08 remain stable merged IDs with no separate routes or implementations. Work on M09–M17 in parallel with experiment lane E01–E19 and workflow/API lanes when dependencies permit. Tasks that require unavailable devices, selected designs or approvals may be blocked individually; keep moving on independent work. The 2026-12-05 founder decision supersedes Shizuku-only call control with public TelecomManager plus user-granted ROLE_DIALER/InCallService in M20. Shizuku remains the selected diagnostics integration and an independently gated media/RX/TX candidate; it does not control calls. E07's alternate call-control route study is superseded, while media-route questions remain limited to their separately approved scope. If the approved call-control or D-06 media gate fails, block only dependent work. E17 must evaluate its voice-provider candidates independently of the Android route. A dependency on a synthetic adapter never implies permission for real calls. IDs below are stable; maintain traceability and progress. Every task has a concrete exit test; add relevant negative cases and preserve review evidence. Do not execute release tasks without actual gate approval.

### 10.1 Mobile first — build the app, not a slide deck

| ID | Focused task / deliverable | Dependencies | Acceptance and evidence |
|---|---|---|---|
| M01 | Inspect workspace; initialize/reuse Nx + pnpm and minimal RN Android target with Kotlin module capability; pin toolchain | — | Clean install, native debug build, Nx commands recorded; no empty unrelated apps. Record emulator/device launch evidence or exact blocker. |
| M02 | Shared analytics event schema, redaction and mobile local sink | M01 | Unit tests reject phone/email/audio/transcript and unknown fields, dedup first-open; debug events inspectable without external tracking. |
| M03 | Mobile shell entry point, headless route state and startup instrumentation | M01,M02 | Native debug build runs on emulator if available (stock framework boot screen only, no undesigned product UI); first-open emitted once, session event on start, no unapproved UI screen coding. |
| M04 | Product Design context, visual directions and approved design system for S01–S13 and landing continuity | M03 | Invoke plugin, show/select required options; save approved tokens, visual target and state inventory; no implementation before approval. |
| M18 | Native telephony adapter facade and fake vs authorized routing | M03 | Kotlin interface with test adapter and capability flag; no real permissions by default; tests prohibit synthetic path creating live call. |
| M06 | S02 one-screen device setup and readiness checklist | M04,M18,E02,A01 | M06 provides the real, single scrollable S02 checklist reached from S01 Continue. It reports Shizuku installed/service/permission, active SIM(s) and selected authorized SIM, RX/TX audio evidence, and Cloud API reachability. Only observed, current states receive semantic success-teal checks; each non-passing row opens its real setup, permission, retry, troubleshooting, or test-instructions action. Initial checks have bounded deadlines and timeouts become retryable errors. Recheck cannot overlap an active check. M09 adds the localized Browse templates action after both initial checks resolve or time out, even when setup is incomplete. M06 remains PARTIALLY_VERIFIED pending physical-device and staging evidence. Never offer an offline synthetic call or fabricated call outcome; live-call actions remain gated. If Android does not report `FEATURE_TELEPHONY`, show unsupported with an explanation; app setup cannot change this result. Request `READ_PHONE_STATE` only after owner approval and user explanation; do not collect phone number/ICCID. RX/TX stay untested until a separate approved route and explicit physical G1 test; M06 creates no call/media path. Health response means API reachable only, not device enrolled or call-ready. No fake production state or claim of call support from Android version, telephony feature, or Shizuku status. |
| M05 | S01 welcome/language + RN navigation and localized copy | M04,M06 | Design artifact, rendered QA, locale/RTL, continue to real S02 and restore saved locale; first onboarding event; no forced registration. |
| M07 | Former S03 external Shizuku setup — merged into M06; stable ID retained | M06 (traceability only) | No separate screen or implementation. M06 owns and verifies former M07 requirements; do not use synthetic lifecycle states as production behavior. |
| M08 | Former S04 device readiness and SIM selection — merged into M06; stable ID retained | M06 (traceability only) | No separate screen or implementation. M06 owns active SIM detection/selection and stale/offline/revoked recovery; retain the ID for traceability and do not reuse it. |
| M09 | S05 template catalog + capability availability and quota UI | M05,M06,W03 | Data-driven catalog, no hardcoded separate app flows; four outbound templates localized; expose a real inbound receptionist only after its approval/acceptance gate passes. Integrate S02's Continue to this real catalog after checks resolve or time out, even when setup remains incomplete; keep the action localized and accessible. Do not list a simulated receptionist. |
| M10 | S06 schema-driven template input form with sample-fill | M09,W10a | Render first order template using reusable renderer; verify additional schemas in W16–W20 as they land; invalid/missing inputs fail; no actual patient/order data requested; RTL and keyboard tested. |
| M11 | S07 pre-call review, explicit consent and destination entry | M10,W06 | Accept a destination and offer a call only when a real route and server authorization are available; otherwise show unavailable with no simulated mode. Warnings, consent, masked destination, deny/replay tested. |
| M12 | S08 call progress UI with stop and actual state subscription | M11,W06 | Display only state from the actual authorized device/provider run; no simulated progress in the app. If no real run exists, show unavailable/empty state; stop must end the real call or show unknown. |
| M13 | S09 result UI using shared outcome schema | M12,W10b | Display only actual server/device outcomes with confirmed vs cancelled vs technical failure/unknown handled correctly. No simulated outcome toggle; retry requires new explicit intent. |
| M14 | S10 minimal call history | M13,W11 | Scoped recent results; empty/loading/error; no default raw transcript; local data clear behavior tested. |
| M15 | S11 feedback and pilot request UI | M13,A12 | Optional, validation, offline retry and success/failure; no lead PII in analytics; no fake submission success. |
| M16 | S12 settings/privacy/help and device disconnect | M06,A04 | Language, local pause/stop, disconnect/revoke, support and privacy request; local stop works offline; actual status reconciles. |
| M17 | S13 recovery/quota dialogs and accessible onboarding polish | M06–M16 | Approved state designs, deny/reboot/network/unsupported/quota path tests; screen reader, larger fonts, RTL; no auto-dial. |
| M19 | Native digital media session engine using selected adapter | M18,D-06,E17 | Implements the D-06 POC 02/03 prerequisites: independently prove Shizuku digital RX and TX on the exact approved handset/build/SIM with acoustic exclusion before integrating AI. POC media readiness is distinct from Shizuku/device readiness. POC G1 duplex remains a later mandatory gate. Block if Shizuku fails or D-03 activity scope is not approved. |
| M20 | Native call control/service lifecycle and local safety | M18,D-06 | Founder-approved 2026-12-05 architecture supersedes the earlier Shizuku-only restriction for call control: public `TelecomManager.placeCall` with user-granted `ROLE_DIALER`/`InCallService` and correlated per-`Call` disconnect. Includes ordinary default-dialer surface and a debug-only one-shot POC path with durable persist-before-dispatch ledger, selected Djezzy slot-1 account, and 30-second unanswered/120-second total deadline monitoring. Same-call recovery remains bounded to the owned call; no new dispatch/retry. Three one-shot tests were separately approved and consumed. The third test confirmed total-deadline termination at +119,243 ms and `ended_confirmed` at +119,264 ms; Telecom recorded 118.850 s from dialing to disconnect. The 120-second limit is verified only on this OPPO/build; unanswered timeout and process-death recovery remain unverified. Two SQLite connection-pool leak warnings need follow-up before repeated-run reliability. No hidden/global hangup, `ACTION_CALL` fallback, or public API dispatch. M20 does not implement M19 media or M21 lease/fencing. See [M20 runtime evidence](demo/evidence/M20-call-control-2026-12-05.md). |
| M21 | Mobile control channel enrollment/heartbeat and fencing | M18,A04,A05,D-06 | Implements D-06 safety foundation: fresh readiness, existing fenced lease (currently capped at 60s), command acknowledgement, expiry and live status updates. API quota reservation and device lease must both be confirmed before dialing; renew the lease through a 120s call, reject stale generations, and make duplicate commands a no-op. Do not assume D1 and Durable Object reservations are cross-atomically committed. If readiness/lease renewal is lost, block dialing or terminate locally and quarantine if cleanup is uncertain. |
| M22 | Mobile media transport integration | M19,A09,E17,D-06 | Implements POC 04 after POC 02/03 pass: selected, separately approved provider/transport, session isolation, backpressure, cancellation, latency measurement from end-of-user-turn to first AI audio at a frozen endpoint, and cleanup. Per D-03, the OpenAI key is configured and two successful `gpt-realtime-2.1` Gateway WebSocket records verify the route. Both show payload collection disabled while metadata remained; see [M22.2 evidence](demo/evidence/M22-2-gateway-verification.md). Broader logging/retention and enforceable accounting against the 1,000 DZD total cap remain gates before further synthetic audio. Live participant speech remains disabled. |
| M23 | Connect mobile screens to authorized real run API | M11–M17,M19–M22,A07,A08,D-06 | After POC 01–03 prove safe dialing, independent RX/TX, and cleanup, and after D-03 approves the exact call/provider/media activity, connect the visitor flow to authorized run creation and execute POC 04 multi-turn AI conversation, POC 05 fictional workflow, and POC 06 failure recovery. POC 07's 30-call target remains separately gated by quota/reset and spend reconciliation. Use only an access-controlled staging ingress; its exact auth path must be decided before implementation. Plan approval is not call authorization. No automatic retry, hidden dialing, public API exposure, or simulation fallback. |
| M24 | Signed APK packaging, version/update/rollback pipeline | M23,R02 | Reproducible reviewed build, hash, signing validation, update and uninstall tested; credentials owner-managed; no public distribution. |
| M25 | Managed Android gateway for staging OTP SMS | M06,A04,A16b | Use the normal app process and bind `SmsManager` to verified Djezzy slot 1 (Android slot index 0). Reserve 500 minor DZD per SMS in the shared 1,000 DZD budget. Provision the necessary SMS permission on an approved managed build. Persist each job ID before send, validate expiry and device scope, report success only from the sent callback and never resend an uncertain job. Android stores sent messages in SMS history; this permission model cannot disable that behavior. Verify provisioning, offline/reboot behavior, duplicate delivery, permission revocation and SMS history handling on the OPPO; these physical checks remain incomplete. |

### 10.2 Shared workflow engine — implement once, use everywhere

| ID | Focused task / deliverable | Dependencies | Acceptance and evidence |
|---|---|---|---|
| W01 | Define `WorkflowDefinition`, node, port, version and layout-separated JSON Schema | M01 | Valid and invalid fixtures roundtrip; schema migration/version rejection tests; no React Flow dependency. |
| W02 | Graph validator and pure path expression resolver | W01 | Reject cycles, missing/dangling refs, unreachable nodes, ambiguous joins, unsupported versions and limits; typed paths fail closed. |
| W03 | Template catalog metadata + immutable publication/digest contract | W01,W02 | Four outbound metadata entries initially and immutable version lookup; no published invalid graph; capability flags distinguish available/unavailable; the inbound template is absent until its real route passes. |
| W04 | Minimal interpreter and manual trigger/end executors | W02 | Deterministic run, state transition and step record; invalid input/stop/failure propagation tested. |
| W05 | Condition and switch executors | W04 | Typed boolean/enum selection, required fallback, mutually exclusive branch paths; no accidental parallel execution. |
| W06 | `voice.call` normalized result contract and gated adapter boundary | W04,G2,E17,A07,A08 | Outcome/reason contract rejects inconsistent pairs and transcript/audio fields. A real executor is added only after provider selection, live authorization, and protected API gates; no app-visible or production call executor before those gates. |
| W07 | Transform executor | W04 | Allowlisted typed projection; invalid path, oversized output and prohibited expression rejected. |
| W08 | Structured extraction node contract and safe normalizer | W04,G2,E17 | Bounded source/schema config and typed input path; async registry validates extracted/abstained outputs. Ambiguity, provider unavailability, malformed output, and invalid values abstain. No default executor; real provider remains gated on approved model/provider selection and no fixture result reaches product UI. |
| W09 | Read/update fictional records executors | W04 | Hono internal service uses tenant-scoped D1 repository and async domain runner; only `synthetic_order.state` may move `NEW → CONFIRMED|CANCELLED`. Idempotency, optimistic version check, tenant isolation, and failure atomicity use Miniflare D1. A completed mutation is recorded before a later stop; interrupted side-effect outcome is `uncertain` and requires reconciliation, never an assumed rollback. No public route or external order-system write. |
| W10a | Order confirmation canonical workflow and versioned API run-state contract | W03,W05,W06 | Canonical JSON uses fictional order inputs and explicit outcome routing. Define the versioned product run snapshot, distinct call-attempt statuses, and allowed lifecycle transitions separately from the local executor record. W11 owns internal durable run/step persistence; A08 owns public API mapping, orchestration, and authorization. No route, product renderer, or synthetic run response is added here. The call workflow remains unexecutable without W06's gated real executor. |
| W10b | Order confirmation run-state renderer | A08,W10a | Render only actual capability and run-state API responses. Product Design gate applies before UI implementation; no fixture-only operator call/result. Real end-to-end call acceptance remains M23. |
| W11 | Internal run persistence port, D1 schema/repository, and state/reconciliation tests | W04,W06 | Tenant-scoped snapshots and step records, optimistic versions, event/step idempotency, atomic writes, interrupted side effects become uncertain and are never replayed; Miniflare D1 restart/crash tests. Shared contracts enforce payload bounds. Before any event reaches this low-level repository, the caller must apply the domain `validateWorkflowPersistenceEvent` privacy boundary, which reuses W06's strict normalized voice-call schema; A08 must enforce and test this before writes. W11 owns only run/step/event persistence and its migration; A02 owns other product tables and migrations. No public run API or authorization/orchestration. |
| W12a | Durable delay executor | W11,A06 | Controlled clock and actual staging wake/restart; cancel prevents execution, no duplicate. |
| W12 | Scheduled trigger executor | W12a | Time zone/DST/expiry tests; no user-facing autonomous call scheduling in this release. Test harnesses may exercise timer behavior; real dialing always requires fresh explicit authorization. |
| W13 | Webhook trigger executor | W11,A03 | Signature/auth replay/idempotency, invalid payload; live calls cannot be triggered remotely without local authorization. |
| W14 | Restricted HTTP executor | W04,A03 | Approved fixture endpoint only; deny arbitrary hosts, redirects to private IPs, oversized/slow responses; SSRF negative tests. |
| W15a | Notification executor | W04 | In-app demo notification idempotent, no unapproved external delivery. |
| W15 | Human-handoff executor | W04,W15a | Scoped review request persists, no fake live transfer; unknown/opt-out path safe. |
| W16 | Medical appointment template | W10a | Fictional-only schema, no health data/advice, correct explicit consent/recipient/attendance outcomes; reusable form. |
| W17 | Delivery coordination template | W10a | Availability/window/correction outcomes; no dispatch, no fake update; reusable form. |
| W18 | Customer satisfaction template | W10a,W08 | Bounded rating/decline/follow-up, no marketing; uncertain result does not invent rating. |
| W19 | Inbound receptionist template contract | W10a,W15 | Bounded FAQ and callback/handoff contract for actual inbound sessions only; the app catalog hides the template until W21 passes. No simulated inbound scenario in product UI. |
| W20 | Validate all 15 registry executors and catalog coverage | W07–W09,W10b,W12–W19,M10 | Contract fixtures and per-node integration tests as applicable; render four outbound schemas via the shared mobile form and verify capability labels; include inbound only after its real gate passes. Roundtrip JSON serialization independent of UI layout; registry report distinguishes restricted capabilities. |
| W21 | Optional real inbound receptionist extension | E08,M22,A09,W19 | Separate owner/legal approval, add versioned incoming trigger and actual call lifecycle, ringing/answer/stop tests; if blocked mark the feature unavailable and keep the outbound demo independent. |

### 10.3 Technical experiments — run early, select only after evidence

| ID | Focused task / deliverable | Dependencies | Acceptance and evidence |
|---|---|---|---|
| E01 | Baseline source/legal/operator/distribution audit and approved test scope | M01 | Source register with pinned links, LEG checklist, exact scope, owner permissions and budget; no actual calls before authorization. |
| E02 | Audit Shizuku SDK, reference code, permissions and licenses; stock Android negative control | M01,E01 | Reproducible test showing supported public-API limits or documented blocker; source/commit/license review; no privilege bypass. |
| E03 | T0 digital downlink RX test | E02 | Authorized physical known signal from remote endpoint; exclude acoustic capture, raw test artifact privately or blocker. |
| E04 | T0 digital uplink TX test | E03 | Remote endpoint verifies injected signal independently; not local playback; documented device/build/permissions. |
| E05 | T0 full-duplex audio and lifecycle | E04 | Simultaneous known signals, echo/dropout/stop/revoke/reboot tested; no stale readiness. |
| E06 | T0 model matrix, 100-call repeatability and soak | E05 | Baseline exact per-SKU metrics and 7-day soak evidence or remaining duration explicitly blocked; no compatibility extrapolation. |
| E07 | T1 alternate call-control route study — superseded by M20; media route remains separately gated | M20,D-06 | M20 selects public TelecomManager plus user-granted ROLE_DIALER/InCallService for call control. Do not add SIP/PBX/gateway/accessory call-control fallbacks without a new founder decision. This does not select an audio/media route; Shizuku media capability remains unverified and separately gated by D-06. |
| E08 | Inbound call capability experiment | E02; D-06 Shizuku T0; explicit inbound scope | Test only if inbound functionality is separately in scope and approved; verify answer/ringing, consent, cancel and no unintended pickup. Mark blocked if unsupported; no alternate route. |
| E09 | Freeze voice corpus, workload, metrics and budget | E01,W06 | Versioned fixtures, expected outcomes, holdout and measurement scripts, comparable candidate settings. |
| E10 | V0 native/local loopback baseline | E09 | Known-signal timings, reproducible commands, cleanup and measurement floor. |
| E11 | V1 Cloudflare Agents direct WebSocket | E10 | Deployed equivalent authenticated conversation, raw measurements, cancellation and tool validation. |
| E12 | V2 custom direct WSS pipeline | E10 | Equivalent deployed voice pipeline, backpressure, timing and usage artifacts. |
| E13 | V3 Cloudflare Agents + Realtime SFU | E10 | Real bidirectional media and return path, negotiated formats, authorization, latency/reconnect evidence. |
| E14 | V4 Pipecat + Cloudflare Python Workers | E10 | Real deployed equivalent or precise runtime/dependency blocker; no unsupported package assumptions. |
| E15 | V5 self-hosted LiveKit reference | E10 | Equivalent runnable benchmark, transport/agent/infra cost evidence or genuine resource blocker. |
| E16 | V6 realtime provider and conditional V7 follow-up | E10 | Comparable tests where approved; explain not-run and bundled model differences; no client API key. |
| E17 | Finalist Darija/latency/recovery/load/cost tests and C ADR | E11–E16 | Baseline screening/finalist gates, raw metrics, independent review, approved architecture and fallback. No winner from docs alone. |
| E18 | Cloudflare deployment, data, auth and scheduling spikes | M01,E01,W11 | Small separate subspikes for Next/static, D1/Drizzle, DO eviction/fencing, Queues/Workflows replay, identity and retention; actual staged proof; split into E18.1–E18.6. |
| E19 | D architecture and privacy/runtime ADR | E17,E18 | Approved service map, quotas, data flow/contracts, costs, rollback, fallback and eligible test scope; full Cloudflare preference conditional. |

### 10.4 Backend — small platform slices

| ID | Focused task / deliverable | Dependencies | Acceptance and evidence |
|---|---|---|---|
| A01 | Minimal Hono API Worker and env/binding validation | M01,E18 (runtime subspike) | Local and approved staging health endpoint, schema errors, no production credentials. |
| A02 | Selected DB migrations for trial/device and other non-run tables | A01,E18 (data subspike),W11 | Add only `trial_enrollment`, `device_pairing_token`, `device`, and shared redacted `audit_event` here. W03 owns immutable template metadata; A08 owns template/run API mapping; A11 owns analytics event ingestion/storage; A12 owns lead/form records; A06 owns outbox receipts; A07 owns quota ledger. W11 separately owns durable workflow run/step/event tables, repository, and migration. Incremental schema, ownership indexes, migration and rollback/restore smoke; no real data. |
| A03 | API validation, error envelope, auth/rate/size policy middleware | A01 | Invalid payload, unauthorized access and throttling tests; no leaked details or permissive wildcard CORS. WebSocket upgrade handshakes count as D1-backed IP-limited state changes without Turnstile. |
| A04 | Trial enrollment and scoped device identity/revoke | A02,A03,E18 (auth subspike) | Token expiry/rotation/revocation, isolated trials and replay tests; no forced dashboard signup. |
| A05 | Device DO coordinator, control WS, lease/fencing/heartbeat | A04,E18 (DO subspike) | API Worker owns the SQLite-backed DO and binds the same D1 for current credential/revocation checks; each socket and lease is credential bound, rotation invalidates socket generation/presence/lease and closes existing sockets, control messages are device scoped, stale sessions/sequences fail, leases require recent presence and use monotonic fencing. Local Miniflare proves scope, offline denial, rotation credential rejection, revocation, and handshake. WS heartbeat delivery, cross-store ordering, eviction/reconnect races, competing live leases, and deployed tests remain E18/physical staging evidence; no device capability/live dispatch is inferred. |
| A06 | Durable scheduler/Queue/outbox/reconciliation | A02,A05,W11,E18 (scheduling subspike) | API Worker owns the D1 outbox, Queue consumer and DLQ consumer; no separate `apps/call-jobs` deployment. Business/run creation and outbox intent use one D1 batch; publish occurs after commit; bounded send attempts transition to dead-lettered; receipt ledger deduplicates at-least-once deliveries. Local Miniflare verifies rollback, repeat safety, bounded exhaustion, worker-batch duplicate ack, and default-deny outcome. Remote Worker restart, Queue retry/DLQ delivery and reconciliation timing remain E18 evidence. Queue delivery never authorizes a call. |
| A07a | Destination eligibility and single-use authorization policy | A04,W06,E01 | The pure call policy and authenticated create-path denial are implemented. A07 adds an owner-editable, tenant-scoped destination list; additions remain `pending_review` and cannot become eligible through this API. Consent evidence, destination verification, and fresh single-use authorization remain unapproved/unimplemented; calls stay denied before run/outbox writes. |
| A07 | Atomic quota reservation, spend/rate cap and authorization endpoint | A07a,A05 | D1 ledger atomically enforces one attempt per organization per reset epoch, one globally active/reserved/unknown attempt, and reservations against a global 100,000-minor-unit DZD ceiling. Owner APIs expose policy and tenant-scoped usage, edit the pending-review allowlist, reconcile outcomes, and manually reset only reconciled organization attempts. Invoice overruns are persisted in full and marked `overrun`; when actual plus reserved spend reaches or exceeds the ceiling, new reservations remain blocked and tenant reset cannot replenish the global budget. Tenant APIs do not reveal aggregate global spend. The selected limits are one attempt, 120-second duration limit (not yet runtime-enforced), concurrency 1, cumulative DZD 1,000, manual reset, owner-editable destinations, 07:00–18:00 Africa/Algiers. This is accounting/authorization groundwork only: tariff/maximum-cost evidence is absent, carrier cost cannot be observed automatically, no eligible destination/consent credential exists, and no reservation is wired to dispatch. Dispatched unknown outcomes cannot be released as not-dispatched; calls remain denied. |
| A08 | Template/run APIs and selected runtime integration | A06,A07,W10a,W11 | Shared Zod contracts and typed API-client methods cover create, tenant history/detail and versioned cancellation. Owner-only create validates W10a input, then A07a denies before D1/outbox writes. Map only actual W11 statuses; every event append passes `validateWorkflowPersistenceEvent`; unsafe stored snapshots and steps fail closed in detail and history. Local Miniflare covers tenant isolation, validation, history, cancellation replay, and privacy rejection. Durable create/idempotency after authorization, selected call runtime and staging acceptance remain blocked by A07/E18; no test fixture or denial is represented as a real call/run result. |
| A09 | Selected voice adapter and session-scoped media endpoint | A05,A07,E17,E19 | Deployed streaming/tool/format test; bounded resources, secret handling, session isolation, no public unauthenticated sample endpoints. |
| A10 | Outcome validation, audit and usage reconciliation | A08,A09,W06 | Wrong recipient/uncertain/opt-out/malformed cases safe; ledger actual vs estimated, no false confirmation. |
| A11 | Analytics ingestion and durable dedup | A02,A03,M02 | Reject PII/unknown schema and replay, offline batch tests; consent and test-harness event separation; staging integration excludes synthetic test events from product analytics. |
| A12 | Feedback/pilot/early access/support APIs | A02,A03,A11 | Each form separate schema/consent, durable dedup, no PII in analytics, abuse and error tests; split A12.1–A12.4. |
| A13 | Privacy access/deletion/withdrawal and retention job | A02,A04,A11,A12 | Scoped verified requests, deletion/expiry across stores, backup/provider limitations documented; no leaking another user. |
| A14 | Internal funnel and quality report | A10,A11,A12 | Reproduce fixture cohort denominators and report them separately from product events; product funnel counts actual install/call/outcome evidence only; cost/quality report preserves unknowns. |
| A15 | Operator controls, kill switch, alerting and redacted incident logs | A05,A07,A09,A10 | Fault injection demonstrates stop/revoke/global cap, provider failure and alert; no personal audio or phone numbers in logs. |
| A16a | Demo verification request contract and admission | A03,A05,A07a | Define shared request, delivery status, resend, confirmation contract, and invalidation. Verify Turnstile and exact browser Origin, bind explicit consent and normalized destination to the request, verify allowlist and gateway availability, and reserve SMS spend atomically. Enforce rate limits and resend cooldown in D1; persist code expiry and initialize a five-attempt budget. Do not implement confirmation or consume attempts here. Publish the typed contract for #5 before the transport is ready. |
| A16b | Private OTP SMS delivery job and status | A16a,A05,A06 | Use an SMS-specific D1 outbox with atomic reservation in the existing shared call budget; preserve the workflow outbox FK and `run.dispatch` check. Reuse the Queue with an explicit discriminated message carrying only an opaque job ID and the current credential-bound Device Coordinator session. Encrypt transient destination/code at rest; clear SMS outbox payload ciphertext on claim or terminal state. Keep verification destination ciphertext only during the 15-minute grant for authorized resend, clearing it on invalidation or grant expiry. Reserve 500 minor DZD per send under the confirmed 5 DZD/SMS tariff and shared 1,000 DZD cap. Only a proven unclaimed expiry releases reservation; claimed/ambiguous sends retain it until authenticated late receipt or reconciliation. No public SMS send endpoint or call admission route is introduced. |
| A16c | Single-use verification and authorized call enqueue | A16a,A06,A07,A08 | Check the server-keyed OTP verifier and request binding. Atomically decrement the persisted five-attempt budget only for an eligible, delivered challenge; exhaust it at zero. Atomically consume a valid code with a persisted handoff. A07/A08 still deny call dispatch, so the implemented handoff is `CALL_DISPATCH_DISABLED` and creates no workflow run, call outbox, quota reservation, or call. Exercise competing confirmations, replay, changed grant/challenge, unresolved delivery, expired code, and call denial. OTP-only verification remains separate from live-call acceptance. |

### 10.5 Landing page — build a conversion path, not a waitlist-only site

Each L UI ticket requires its relevant L01–L07 visual target per §5. Screen IDs and task IDs are different namespaces (`screen L01`, `task L01`). Before actual proof exists, public pages may use fictional business examples and static non-call concept artwork only; they must not depict a call, call progress, connection, or result. Do not show preview product states as evidence. Owner/legal approval governs public form collection.

| ID | Focused task / deliverable | Dependencies | Acceptance and evidence |
|---|---|---|---|
| L01 | Initialize minimal TanStack Start site and verify Cloudflare deployment | M03,E18 (web subspike) | Build and preview deployment, env separation, responsive shell; no unapproved UI implementation. |
| L02 | Product Design landing context, homepage and flow targets, approved direction | M04,L01 | Plugin invoked, selected mobile/desktop visual target and form states, shared tokens; no generic template substitution. |
| L03a | Homepage hero and truthful mode-aware CTA | L02 | Approved L01 screen target, CTA switches by server release gate, no promise of untested devices. |
| L03b | Proof/how-it-works/templates sections | L03a,W03 | Actual call evidence only; before it exists omit call media. Static concept artwork may not depict a call, call progress, connection, or outcome. Localized catalog/capability labels, accessible media; no fake success. |
| L03c | Trust, compatibility, trial terms and FAQ sections | L03a | Content matches actual state; update with E02 and D-06 Shizuku evidence, unknown/unsupported distinctions, approved facts; no unsupported privacy claims or fallback implication. |
| L03 | Homepage footer, SEO and responsive/design QA | L03b,L03c | Metadata, languages, legal links, keyboard, RTL, small devices, visual QA and performance report. |
| L04 | L02 download/setup page with artifact manifest and gated CTA | L02 | Implement preview/no-release state immediately; validate actual signing/hash/version and setup instructions once M24 lands; public download closed until F; blocked cases tested. |
| L05 | L03 early-access and pilot forms | L02,A12 | Accessible client/server validation, consent separation, anti-spam, durable success, failure/retry, no analytics PII. |
| L06 | L04 feedback/support forms | L02,A12 | Minimal data, warning, errors and retry, secure persistence, no upload by default, approved visual QA. |
| L07 | L05 legal, privacy, acceptable-use and rights pages | L02,A13,E19 | Actual reviewed policies and contacts; draft preview marked nonpublic; linked rights request, multilingual accessibility; no invented legal approval. |
| L08 | L06 confirmation/error/404 and release-unavailable states | L04–L07 | Approved designs, form success only after persistence, accessible recovery, no stale public CTA. |
| L09 | First-party attribution/analytics SDK integration | L03,A11 | Events from first page and CTA, consent, unknown attribution preserved, download-served distinct from install; no unauthorized trackers. |
| L10 | Mobile/desktop journey E2E, performance, security and QA | L03–L09 | Rendered screenshot evidence, real forms in staging, CSRF/XSS/spam/redirect tests, Lighthouse/representative network results, no secret client bundle. |
| L11 | Create ad creative and acquisition measurement plan | L03,M23,R01 | Actual consent-cleared real demo footage after proof, Arabic/French copy, audience variants, approved claims/CTA and UTM IDs; no ad spend or publishing without owner approval. |
| L12 | Four-step Call Me modal | L03a,A16a | [Tracker #5](https://github.com/djazairdev/djaveb/issues/5) coordinates §9.2 and L12a–L12f. Reuse the existing landing design and typed A16a contracts. Final staging integration requires A16b, A16c and M25. |
| L12a | Modal shell and phone confirmation | L03a,A16a | [#7](https://github.com/djazairdev/djaveb/issues/7). L07 visual target, shared styles, animated progress, editable phone, consent, Turnstile and server-gated code request. |
| L12b | OTP input and verified call handoff | L12a,A16a,A16c | [#6](https://github.com/djazairdev/djaveb/issues/6). Autofocus, paste and single auto-submit, resend countdown, change number, OTP errors and automatic transition only with an authorized call ID. |
| L12c | Real call states and cancel | L12b,A08 | [#9](https://github.com/djazairdev/djaveb/issues/9). Backend-driven status, duration and decorative Pulse Orb, cancel acknowledgement, reconnect recovery and automatic successful completion handoff. |
| L12d | Optional feedback and pilot qualification | L12c,A12 | [#10](https://github.com/djazairdev/djaveb/issues/10). Four ratings, skip action, progressive business questions, approved pricing and paid pilot CTA for qualified prospects. |
| L12e | First-party modal funnel measurement | A11,L12a–L12d | Track step abandonment, satisfaction, qualification, pricing interest, pilot requests and verified paid conversions. Verify consent, redaction, deduplication and event authority. |
| L12f | Modal browser and visual acceptance | L12a–L12e | [#8](https://github.com/djazairdev/djaveb/issues/8). Cover OTP resend and replay, dropped connection, backend status and cancellation, optional feedback, pilot eligibility, mobile safe area, keyboard, RTL/LTR, reduced motion and analytics payload checks. Use approved staging for real SMS and call evidence. |

### 10.6 Integrated verification and release

| ID | Focused task / deliverable | Dependencies | Acceptance and evidence |
|---|---|---|---|
| R01 | Restricted staging live end-to-end acceptance suite | M23,W20,A10,A15 | B/C/D pass; real authorized calls for four outbound templates, independent recipient confirms audio; structured outcomes checked. Inbound receptionist is excluded unless its real route independently passes; no simulation. |
| R02 | Security, licensing and distribution readiness review | E01,D-06,E19,A13,A15,M20 | Applicable LEG-01–08 evidence, Shizuku permission and dependency review, APK signing procedure, threat model, scoped privacy; exact release blockers. |
| R03 | Android failure/abuse regression and independent audit | R01,M24 | Repeat/stop/reboot/revoke/busy/network/unknown/replay/unauthorized destination and quota tests; no high/critical unresolved defects. |
| R04 | UX usability study and design QA | M17,M23,L10 | 5–10 consenting nontechnical testers proposed, observe time/setup/drop-off without coaching, compare actual evidence to targets, fix critical issues; no fabricated interviews. |
| R05 | Private beta release and feedback operations | R01–R04 | E approved by owner; invite allowlist, signed artifact, monitoring, support/kill/rollback drill; restricted testing only. |
| R06 | Public release evidence checklist | R05,L10,L11,A14 | Actual private results and legal scope, compatibility list, security/incident and cost controls, verified claims; owner sign-off on F required. |
| R07 | Public landing/APK release and ad launch | R06 | F approved; official artifact serves correct hash, live CTA and forms verified; ad activation only with approved budget; first-party funnel measured. |
| R08 | Evaluate commercial evidence and pilot readiness | R07,A14 | Actual cohort counts, cost per result, failure analysis, feedback, real pilot intent; propose pricing and G gate decision; no claims of PMF from waitlist. |
| R09 | Commercial foundation handoff and React Flow compatibility | W20,R05 | ADR/documented schema-to-editor mapping and versioned node metadata; test definition/layout roundtrip without building editor; record deferred product work. |

## 11. Quality gates, test matrix and independent review

Before each implementation ticket: read original requirements, inspect affected execution paths, identify failures/security/consumers, record baseline, implement a minimal complete change. Run relevant actual repo commands (e.g. configured Nx affected lint/typecheck/test/build, Gradle/JUnit/instrumentation, Workers runtime tests, Playwright, Python tests). Custom targets must be implemented, not invented. Do not use cached result as proof of external/physical tests. On nontrivial tasks, independent reviewer checks specification vs diff and verifier executes acceptance tests; for critical tests intentionally break protected behavior in isolated worktree and verify tests fail. Fix valid findings and repeat. Store structured traceability:

```text
requirement / task | implementation file:symbol | test file:symbol |
command actually run | result + environment | evidence path |
review status | limitation | final status
```

Minimum cross-cutting acceptance scenarios (add test IDs and links to baseline PRD):

| Test | Must prove |
|---|---|
| Q01 | Fresh install: real build runs, welcome → readiness → catalog without mandatory email; RTL/FR/EN states correct. |
| Q02 | Missing/stopped Shizuku, unsupported model, unknown OS, permission denied/revoked: clear recovery, no actual dial, no stale ready. |
| Q03 | Stock unprivileged APK cannot claim digital capture/injection; supported SKU RX/TX proof excludes acoustic pickup. |
| Q04 | Device restart/network/foreground/service death and concurrent manual call: fail closed, no stale audio or duplicate dial. |
| Q05 | Test-only fixtures/adapters cannot be reached from the release UI or create product outcomes; changing app client/config cannot bypass the server call gate. Cloudflare bindings run in Miniflare or approved staging, never mocks. |
| Q06 | Wrong/replayed/expired/forged authorization or device lease; different trial/run/destination; no dial and no data leak. |
| Q07 | Emergency/premium/international/restricted numbers, quiet hours, unauthorized recipient and opt-out blocked; no retries without fresh intent. |
| Q08 | Quota race and budget failure, no-answer, ambiguous dial, provider disconnect, release before confirmed no-dial; no overspend beyond defined bound. |
| Q09 | Four outbound templates use the same schema/runtime and real authorized calls only after approval; inbound template is unavailable until its real capability gate passes; no simulated call UX. |
| Q10 | Invalid graph, missing port, cycles, incompatible node version, injection, unsafe HTTP redirect, excessive payload rejected. |
| Q11 | Darija/French confirmation, correction, ambiguity, interruption, wrong recipient, opt-out and malicious input; no false confirmation. |
| Q12 | Local and remote stop during ringing/connected/network outage; report pending/unknown when not verified; no auto-resume. |
| Q13 | Structured output validated and deterministic policy enforced, no external mutation, no medical advice or actual patient data. |
| Q14 | Analytics first-open and dedup, offline replay, redaction, missing consent, app/website attribution unknown; test-harness events excluded from product KPIs. |
| Q15 | Feedback/pilot/support/privacy forms durable, no duplicate, anti-spam, accessibility, no contact info in analytics or URL. |
| Q16 | APK hash/signature/version/update valid, wrong signature rejected, no public URL or download while F blocked; CTA truthful. |
| Q17 | Tenant/trial isolation, token revocation, secret scans, dependency licenses, privacy deletion/retention and provider settings. |
| Q18 | Full visual QA across S01–S13, L01–L07, empty/loading/failure/success states, mobile/desktop and RTL; no P0–P2 actionable issues. |
| Q19 | Benchmarks raw data and reproducibility, real deployment and physical evidence distinguished; all ADRs approved. |
| Q20 | Internal report actual counts, denominators, usage reconciliation, unknowns, alert/rollback/kill drill; investor proof only consented real data. |
| Q21 | Call Me modal reuses the landing design. Verify the four steps on mobile and desktop in Arabic RTL and French/English LTR, with keyboard and reduced motion. Backend events drive status, duration and the decorative Pulse Orb. Verify the orb uses no audio or microphone access, stays static in reduced-motion mode and keeps status readable. A connection failure preserves progress without duplicate SMS, confirmation or call. Successful completion opens optional feedback, and qualified visitors see approved pilot pricing and CTA. |
| Q22 | Modal funnel events record step abandonment, ratings, qualification, pricing interest and pilot requests. Verify that a confirmed paid record emits one conversion event and a CTA click emits none. Check consent denial, repeated events and temporary disconnects, and inspect emitted payloads for absence of phone numbers, OTPs, conversation content and other sensitive values. |

Create CI gates for affected tests, builds, schema consistency, localization keys, redaction, security/license scans and traceability. Reviewers must reject partial behavior that existing tests miss. Branch protection requires passing checks and required human review for high-risk native/security/telecom/release changes. CI cannot prove carrier authorization or physical behavior; those have explicit signed evidence gates.

## 12. Release readiness and decision rules

**Private beta minimum:** B/C/D approved for exact test scope; R01–R04 pass; four real outbound workflows tested on supported SKU(s), secure limited APK, no high/critical defects, compatibility diagnostics accurate, local/remote stop verified, approved operator/recipient/privacy terms, product analytics and support available. Real inbound is not a prerequisite; if its gate has not passed, omit or mark the feature unavailable. If B fails, do not demonstrate a simulated call or launch a call-focused beta; keep calls unavailable and report the pivot. No live patients or real merchants' customers under demo approval alone.

**Public acquisition minimum:** F signed; controlled invite beta demonstrates safety and reliability, reviewed legal/operator/distribution path, real approved claims, audited signed APK, documented checksum, supported devices/limits, download and update/rollback tested, staging and production separated, quota/abuse/kill alerts working, privacy/retention/deletion support, landing forms and analytics audited. Owner approves ad copy, spend and recipient footage separately. Public distribution through official site if lawful and approved; do not instruct users to disable Play Protect or evade warnings. If approval missing, keep public download closed and offer an honest approved early-access request if permitted.

**Commercial decision:** after real usage, analyze conversion funnel and interviews, actual costs, retained repeat users and five paid pilot target; report hypothesis vs observed. Ask whether users would trust a dedicated phone, what they struggled with and what they would pay. Do not treat download counts as customer traction. Only start visual editor, merchant dashboard, real integration connectors, billing and unrestricted workflow creation after owner approves a commercial implementation plan informed by evidence. Demo architecture should make those features incremental. Preserve graph schema, template versions, node registry, device/voice adapter interfaces, analytics and security policy; do not fork one app per industry.

### 12.1 ADRs required

- `ADR-DEMO-01`: RN native build toolchain, Shizuku diagnostics and separately gated media access, M20 TelecomManager/ROLE_DIALER call control, licensing and distribution boundaries. No call-control fallback is approved.
- `ADR-DEMO-02`: voice transport selection with V0–V7 evidence.
- `ADR-DEMO-03`: orchestration/provider choice, actual Darija and cost metrics.
- `ADR-DEMO-04`: Cloudflare hosting/data/auth/scheduler, retention and deployment viability.
- `ADR-DEMO-05`: workflow definition, registry, graph validation and future React Flow mapping.
- `ADR-DEMO-06`: trial authorization, destination policy, device lease, quotas and abuse model.
- `ADR-DEMO-07`: first-party analytics, privacy and retention; approved data paths.
- `ADR-DEMO-08`: whether actual inbound receptionist capability passes its technical/authorization gates; if not, keep the template unavailable; distribution decision.

### 12.2 Immediate next command for the coding agent

> Read `docs/DEMO-implementation-plan.md`, `docs/PRD.md` and `AGENTS.md` in full. Do not return a new roadmap. Inspect the repo and execute M01 now, then M02 and M03. Build/run the Android app as soon as a local/emulator target is available and instrument analytics immediately. Invoke Product Design for the first screen before UI code and save the approved visual reference; continue safe native/domain work if visual approval is pending. Start the T0 and voice experiments in parallel under approved test scope. Implement the shared workflow schema and real Cloudflare-connected product slices; use synthetic inputs only in isolated tests/experiments, never a user-facing simulated call or outcome. Test Cloudflare bindings with Miniflare and use authorized staging/physical evidence for integration and call claims. Treat live calls, external deployments, provider charges and public APK distribution as separately gated actions. Use the architect/implementer/benchmark/reviewer/verifier agents as applicable. At the end of each ticket record actual commands, evidence, defects fixed, remaining limitations and status. Continue with the next unblocked ticket, never skip a hard gate, and do not ask for approval to proceed with already-authorized local implementation. If physical testing, plugin access, design selection, credentials or legal approval is missing, mark only the affected task blocked and keep working on independent tasks. Your objective is a verified working mobile demo, not another design document or merely compiling code.

---

**Source and assumptions:** Based on the existing `AI-Voice-Platform-PRD.md`, especially §§3–5, 9–15, 17–20 and the conversation's revised demo-first/no-code product direction. Product Design usage follows its context, ideation, selected visual target and design QA workflows; actual plugin execution is a future coding-agent requirement, not a completed design deliverable. All technology selections and metrics above are proposed until experiments/owner approvals establish them. No physical devices, carrier authorization, Cloudflare runtime benchmarks, live calls, ads, design mockups or deployed application were tested or produced by this plan.
