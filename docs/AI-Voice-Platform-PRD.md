# Product Requirements Document

# Algerian AI Voice Automation Platform

**Document version:** 1.0  
**Date:** 25 November 2026  
**Status:** Proposed — discovery and technical validation required  
**Audience:** Product owner, coding agents, engineers, security reviewers and pilot operators  
**Product name:** TBD  
**Initial market:** Algeria  
**Architecture direction:** Cloudflare-first, Android-first, transport- and model-agnostic  
**Primary use case:** E-commerce cash-on-delivery (COD) order confirmation  
**Distribution:** Dedicated merchant-owned Android devices; public Google Play distribution is a conditional objective, not an established entitlement.

> **Implementation directive:** Do not implement the full product immediately. The first release is a set of small, reproducible experiments. The founder's 2026-11-29 decision originally selected Shizuku as the sole Android call/media route. The dated 2026-12-05 M20 decision below supersedes that choice for call control only: the non-AI/non-audio POC uses public TelecomManager with a user-selected ROLE_DIALER and InCallService. Shizuku remains the separately gated M19/T0 digital media route. This does not authorize normal product or public visitor call dispatch; only the debug-only supervised correlation probe is in scope. Three separately approved one-shot OPPO attempts have been consumed. On this installed build/device, the third call reached ACTIVE and the local total-deadline watchdog disconnected it at +119,243 ms; the ledger recorded `ended_confirmed` at +119,264 ms, and Telecom recorded 118.850 seconds from dialing to disconnect. This proves the 120-second total limit on this device/build only. The 30-second unanswered limit and recovery across restarts/OEMs remain untested. Two SQLite connection-pool leak warnings need follow-up before repeated-call reliability is claimed. This decision does not select a voice provider, voice transport, model, or backend runtime. Do not commit to Cloudflare Agents, Cloudflare Realtime SFU, direct WebSocket audio, Pipecat, LiveKit, a specific AI model, or a database until its relevant acceptance gate is satisfied and an architecture decision record (ADR) is approved. The preferred outcome is an entirely managed Cloudflare backend without a dedicated VPS, but evidence, lawful operation and product quality take precedence over that preference.

> **2026-12-05 architecture decision — M20 cellular call control:** The founder approved relaxing the 2026-11-29 Shizuku-only decision for the bounded call-control experiment. Use Android public `TelecomManager.placeCall` after the user explicitly chooses Djaveb as `ROLE_DIALER`; use the protected `InCallService` to observe/control only a call whose outgoing direction, selected account, and attempt nonce all match. If correlation is missing or ambiguous, leave the call untouched, quarantine the attempt, and require manual end; do not use global hangup, hidden Telecom APIs, `ACTION_CALL` fallback, or retry. The implementation exposes only a debug-only, owner-supervised probe. No public endpoint, normal visitor dispatch, AI, or audio is authorized by this decision. On 2026-12-05, three one-shot call-control attempts were separately authorized and consumed on the OPPO CPH2203 with Djezzy SIM 1. The first reached `DIALING` and remained quarantined before nonce extraction was fixed. The second reached `ACTIVE` with exact direction/account/nonce ownership and was manually ended at +120,091 ms; its initiator is unknown. The third reached `ACTIVE` after 13.049 seconds and the local `total_deadline` watchdog disconnected it at +119,243 ms, with `ended_confirmed` at +119,264 ms; Telecom recorded 118.850 seconds from dialing to disconnect. This is a 120-second total-deadline pass for this tested build/device. The unanswered timeout, process-death recovery, and other OEM behavior remain unverified. Two SQLite connection-pool leak warnings require a resource-lifecycle follow-up before repeated-call reliability is claimed. No AI/provider request, application audio capture or processing, media, recording, or transcript was used; the recipient was asked to remain silent. No additional call is authorized without fresh approval. Shizuku remains separately gated for M19 RX/TX/media and is not a POC01 dialing prerequisite.

## Contents

1. [Executive summary and decision status](#1-executive-summary-and-decision-status)
2. [Product strategy and validation](#2-product-strategy-and-validation)
3. [Scope and release gates](#3-scope-and-release-gates)
4. [Mandatory technical research and POCs](#4-mandatory-technical-research-and-pocs)
5. [Benchmark protocol and architecture selection](#5-benchmark-protocol-and-architecture-selection)
6. [User roles and journeys](#6-user-roles-and-journeys)
7. [Functional requirements](#7-functional-requirements)
8. [Voice agent behavior](#8-voice-agent-behavior)
9. [UX and accessibility](#9-ux-and-accessibility)
10. [Cloudflare-first architecture](#10-cloudflare-first-architecture)
11. [Android and telephony architecture](#11-android-and-telephony-architecture)
12. [Domain model and state machines](#12-domain-model-and-state-machines)
13. [API, event and media contracts](#13-api-event-and-media-contracts)
14. [Security, privacy and legal release conditions](#14-security-privacy-and-legal-release-conditions)
15. [Nonfunctional requirements and operations](#15-nonfunctional-requirements-and-operations)
16. [Pricing, metering and economic validation](#16-pricing-metering-and-economic-validation)
17. [Repository, engineering and delivery standards](#17-repository-engineering-and-delivery-standards)
18. [Testing and release plan](#18-testing-and-release-plan)
19. [Roadmap and implementation backlog](#19-roadmap-and-implementation-backlog)
20. [Risks, decisions and completion criteria](#20-risks-decisions-and-completion-criteria)
21. [Evidence and reference links](#21-evidence-and-reference-links)

---

## 1. Executive summary and decision status

### 1.1 Product vision

Enable Algerian businesses to automate repetitive telephone conversations in natural Algerian Darija and French using their authorized local telephone numbers, while retaining control of their customer relationships, phone lines and order data. The first product should confirm COD orders faster, prevent incorrect order updates, surface exceptions requiring human attention, and demonstrate measurable financial value to merchants.

The merchant ideally installs an Android application, pairs it with the SaaS dashboard using a QR code, selects an authorized business SIM, and leaves the device powered and connected. The backend schedules a call, a voice agent conducts the conversation, and the platform records a structured outcome that can be reviewed and synchronized to the merchant's store.

The SaaS does not sell telephone minutes, supply foreign phone numbers, or assume that a consumer SIM permits automation. Those boundaries are hypotheses for regulatory classification, not exemptions from telecom rules.

### 1.2 Three independent decisions

| Decision | Current position | Evidence needed |
|---|---|---|
| Local telephone access | **Call control:** public TelecomManager + user-selected ROLE_DIALER/InCallService selected for the debug-only supervised M20 POC; one correlated call and per-call termination worked on the tested installed build/device, but cross-restart/OEM behavior is unproven and the 120-second target was exceeded by 91 ms. **Media:** Shizuku remains the separately gated M19/T0 RX/TX candidate. A regular APK/default dialer still cannot access protected cellular PCM through supported public APIs. | Separately prove lawful, repeatable media RX/TX and complete privacy/distribution review before any conversational or product use. Shizuku media failure blocks media-dependent cellular AI calls, not the bounded POC01 call-control experiment. |
| Voice transport | Direct secure WebSocket is the simplest candidate; SFU/WebRTC and LiveKit remain alternatives | Controlled latency, packet impairment, quality, scalability and cost benchmark |
| Agent orchestration | Cloudflare Agents in TypeScript is preferred for evaluation; Pipecat/Python and LiveKit Agents are comparators | Reproducible task success, interruption handling, provider compatibility, deployment and cost results |
| Hosting | Entire backend on Cloudflare preferred | Runtime, storage, limits, data transfer and operational requirements proven; hybrid allowed if necessary |
| Product-market fit | COD confirmation is the leading hypothesis from previous research | Interviews, measured human baseline, paid pilots and retention |

### 1.3 Evidence boundaries

The preceding research reports that AOSP contains privileged call downlink extraction and uplink injection interfaces, and that the open-source `android-voice-sip-agent` project reports results with Shizuku on selected phones. Neither establishes that a normal Play-installed application can obtain these capabilities, that our app will be approved, or that those capabilities work on the intended Algerian devices. Upstream field reports include device-specific failures. Three separately approved M20 physical call-control attempts were made on 2026-12-05. The first was quarantined before nonce extraction was fixed; the second ended manually at +120,091 ms with unknown initiator; the third was disconnected by the local total-deadline watchdog at +119,243 ms, with terminal confirmation at +119,264 ms. Telecom recorded 118.850 seconds from dialing to disconnect. This proves the 120-second total deadline only on this OPPO/build; the unanswered limit and cross-restart/OEM behavior remain untested. No physical media/voice tests, comparative provider/runtime benchmarks, carrier authorizations, or paid pilots have been completed. The founder later confirmed a successful `gpt-realtime-2.1` check through Cloudflare AI Gateway; this verifies that model route only and does not complete G2.

Cloudflare documents a WebSocket voice-agent example, an SFU media adapter and a Pipecat-on-Workers example [R1–R7]. These establish documented implementation candidates, not equivalence to a production-grade telephone agent. The official AI audio example is experimental and must not be deployed as a publicly accessible service without authentication and resource controls. All service versions, quotas, prices and data-processing terms must be rechecked before implementation.

### 1.4 Design principles

- Solve a business outcome, not a generic agent-builder problem.
- Favor merchant-owned, explicitly authorized lines and devices; no pooled SIMs or telecom resale in the MLP.
- Prefer supported APIs, least privilege, transparent calls, and a clearly visible stop control.
- Keep media processing native on Android, separate from JavaScript UI and business control traffic.
- Prefer deterministic policy checks and structured tool calls over free-form model decisions.
- Measure before selecting providers; use synthetic data until lawful processing and pilot approval.
- Make failures visible and recoverable. Never trade correctness, consent or security for call throughput.

## 2. Product strategy and validation

### 2.1 Primary persona

An Algerian online merchant receiving recurring COD orders through Shopify, YouCan, another storefront, spreadsheets, or manual entry. The merchant or an employee calls customers to confirm the order, validate address information, and decide whether to ship. Initial recruitment hypothesis: businesses with 100–3,000 monthly orders; prioritize those that already pay staff or an outsourced service. This range is proposed, not a verified segment size.

### 2.2 Jobs to be done

| Persona | Job | Current pain | Desired outcome |
|---|---|---|---|
| Owner | Confirm orders promptly | Delays, repetitive labor, missed orders | Reliable automated queue and transparent cost |
| Operations employee | Resolve uncertain cases | Rechecking spreadsheets and chats | One exception inbox with all necessary context |
| Customer | Confirm or decline an order | Repetitive questions, unclear caller identity | Brief, natural, transparent conversation with human option |
| Platform operator | Keep devices and services available | Remote phones, unstable networks | Actionable diagnostics, safe isolation and clear alerts |

### 2.3 Value proposition and success metrics

**North Star:** verified order-confirmation decisions delivered to the merchant within its agreed SLA, without avoidable human rework. A verified decision is a valid confirmed or explicitly cancelled order outcome backed by policy-compliant evidence, successfully persisted and accepted by the merchant system. Do not count calls, attempts, unanswered calls or model predictions as verified decisions.

| Metric | Definition | Proposed pilot threshold |
|---|---|---|
| Task completion | Correct resolved eligible calls / human-annotated cooperative connected calls | ≥85% |
| Critical-field accuracy | Exact match of required values or correct explicit abstention; report exact accuracy and abstention separately | ≥95% exact on supported critical fields, with zero fabricated confirmations |
| Human rework | Verified decisions subsequently corrected by staff / verified decisions | ≤5% |
| Time to first attempt | Eligible order ingestion to authorized first dialing attempt during configured hours | p95 ≤5 minutes when capacity is available |
| Delivery outcome | Delivered COD orders / shipped orders, by trial arm | Non-inferior to baseline; seek measurable improvement |
| Adoption | Activated merchants completing ≥1 valid test and processing eligible orders | ≥3 paying pilots; ≥2 elect to continue |
| Merchant ROI | Avoided labor/failed-shipment expense plus measured incremental contribution, less all incremental costs | Positive per retained pilot |
| Gross margin | (Net SaaS revenue − fully attributable COGS) / net SaaS revenue | Target ≥50%; launch requires credible evidence |
| Safety | Unauthorized calls, tenant leaks, forbidden order actions | 0 |

All thresholds in this document are proposed acceptance targets, not achieved performance or validated demand. Pilot cohort definitions and measurement windows must be frozen before evaluation.

### 2.4 Pre-development commercial discovery

Interview at least 20 qualified merchants. Request actual order and call counts, duration, reach rate, retries, wages including employer costs, outsourcing quotes, return rates, peak hours, current software and consent practices. Ask them to describe recent failed confirmations and demonstrate their workflow with anonymized examples. Determine who controls the business line and purchasing decision. Seek 3–5 design partners and written pilot commitments, including a real payment or refundable deposit conditional on lawful availability. Never ask partners to submit real customer data to an unapproved system.

Conduct a controlled comparison after compliance approval: randomize comparable eligible orders between existing human workflow and AI-assisted workflow, stratifying by merchant, time, order value and region. Keep the same retry/eligibility policy where practical; use intention-to-treat reporting and report human fallback separately. Measure confirmation accuracy, cancellation accuracy, reach, cost, fulfillment time, delivery success, complaints and satisfaction. Estimate sample size from baseline variance and minimum detectable effect before claiming superiority. Pilot targets are business decision rules, not claims of statistical power.

## 3. Scope and release gates

### 3.1 Priorities and phases

`P0` = required for gated release; `P1` = desirable after core passes; `P2` = deferred. P0 requirements remain mandatory even if omitted from an earlier prototype. Experimental code must not be silently promoted to production.

| Gate | Deliverable | Exit condition | Allowed use |
|---|---|---|---|
| G0 — discovery | Source audit, provider matrix, legal questions, benchmark plan | Approved measurement definitions and test boundaries | Synthetic fixtures only |
| G1 — media access | Independent RX/TX/full-duplex validation and compatibility matrix | At least one lawful/supportable media route; Android path conditionally passes only on verified SKUs | Consenting test lines; no customer calls |
| G2 — cloud voice | Deployed candidate POCs and comparable benchmark artifacts | Approved voice/transport ADR; fallback identified; all hard gates passed | Synthetic and consenting test audio |
| G3 — architecture | D1, auth, event delivery, cost and deployment spikes | Approved storage/runtime ADR; documented privacy decision and account quotas | Staging only |
| G4 — product beta | Secure vertical MLP with dashboard and device app | P0 tests, security review, operational readiness; legal/operator approval for pilot scope | Restricted pilot tenants |
| G5 — commercial pilot | Paid pilot results and support playbook | Positive measured merchant value, reliable operation, approved distribution, credible margin | Controlled expansion |
| G6 — GA | Production release readiness | Owner sign-off, legal clearance, capacity tests, recovery drill and sustainable economics | Public release only if approved |

G1 and G2 may run in parallel: use synthetic PCM/browser microphone with consent to avoid making voice-engine development depend on cellular access. G0 must precede real-world experiments; production use of real customer data requires G4 approvals. The 2026-11-29 Shizuku-only decision remains historical for M19/T0 media access and was superseded for call control by the founder's 2026-12-05 M20 decision. A failed Shizuku G1 blocks media-dependent cellular conversations; it does not invalidate M20's separately approved call-control-only POC. This does not authorize normal product or public dispatch. If the preferred Cloudflare-only path fails G2/G3, choose the best tested hybrid alternative.

### 3.2 MLP in scope

Merchant sign-up; roles and tenant isolation; Android gateway app pairing/health/compatibility; one supported COD order source plus CSV/manual/API; outbound transactional call scheduling; natural Darija/French agent; structured order outcome; exception handling; pause/stop and contact suppression; retry rules; usage and cost tracking; browser agent playground; secure order sync; operations view; configurable agent greeting/hours/language; AR/FR interface; auditable configuration and actions.

### 3.3 Explicit non-goals

Universal Android support; iOS gateway; unrestricted robocalling; bulk marketing or cold calling; voice cloning/impersonation; automatic payment collection; credit decisions; biometric identification; unrestricted autonomous tool execution; a drag-and-drop agent builder; full CRM/contact center; live human monitoring or recording by default; arbitrary inbound receptionist flows; multi-SIM concurrent calls per handset; self-hosted AI training; complex custom billing; multiple storefront plugins before one works. Inbound support may be investigated in POC but is P2 product scope. Retell AI and Twilio are not dependencies. Pipecat UI is optional, not required for voice processing.

## 4. Mandatory technical research and POCs

### 4.1 Coding-agent instructions

Before building product screens, create `experiments/`, pin dependencies, and deliver the following independently runnable prototypes. Use separate Cloudflare staging resources with spending limits, synthetic order identifiers, temporary scoped secrets and teardown instructions. Every experiment must have a README (hypothesis, prerequisites, exact run commands, versions, limitations), repeatable fixtures, structured measurements, tests and a decision report. Do not use mocks as proof of real runtime behavior. Tests executed locally and in deployed Cloudflare staging must be labeled separately. No credentials, customer audio or unnecessary personal data in the repository. No policy circumvention, permission escalation instructions, hidden recording or unauthorized calls.

The product owner must approve costs and authorize any physical test, external deployment or access to restricted telephony capabilities. A coding agent cannot assert that it ran a physical-device or carrier test unless it actually did; record `NOT RUN` with a reproducible procedure when a device, account or approval is missing.

### 4.2 Experiment T0 — Android telephony capability (hard gate)

**Hypothesis:** The provided, authorized, unrooted Android device can provide stable, digital two-way cellular audio through Shizuku. Shizuku is the selected media-access candidate, not a production entitlement; its feasibility must be demonstrated on the physical handset. Cellular call control is a separate M20 path using public TelecomManager and user-selected ROLE_DIALER/InCallService; only its debug-only supervised probe is currently in scope, with device behavior still unverified.

- Audit [R15–R19]: inspect actual source, release notes, dependencies, license, permission requirements, known device failures and security boundaries of `android-voice-sip-agent` and Shizuku. Document code locations and pinned commits; do not copy GPL components into a proprietary app before licensing review.
- Establish negative control on a stock app using documented public APIs: distinguish direct cellular audio from ordinary microphone/speaker playback. The expected normal-APK result is failure to obtain protected PCM.
- Where the deployment method and access have been explicitly authorized and reviewed, evaluate Shizuku only for the approved media/RX/TX scope. No root/custom ROM/unlocked bootloader, no exploiting vulnerabilities, no bypassing permission checks or store review. If Shizuku is unavailable or unauthorized, block this media test and media-dependent conversations; the separately approved M20 call-control-only POC does not depend on Shizuku.
- Verify digital RX and TX independently using known signals with acoustic pickup excluded. Then verify simultaneous full duplex, echo, gain, dropouts, resampling, disconnect handling and call-end cleanup. Local playback is not proof of uplink injection.
- Run at least three candidate phone models, covering distinct OEM/chipset combinations and actual OS builds. Include low-cost models if procurable; do not claim compatibility for untested variants. Verify Wi-Fi/mobile data during calls, VoLTE provisioning, dual-SIM selection, foreground lifecycle, reboot behavior, app update, Shizuku unavailable, permission revoked and carrier failures.
- Run 100 consented sequential calls on each candidate accepted SKU and a 7-day dedicated-device soak (or report remaining test duration explicitly). Verify no unauthorized call or stale 'ready' status after service failure.
- Deliver compatibility matrix: model, chipset, OS/build/security patch, carrier/SIM/VoLTE, app/SDK version, RX/TX/duplex verdict, setup time, recovery behavior, supportability and evidence.

**Pass:** The approved Shizuku media route on the target SKU has lawful, documented supported or formally approved access, repeatable digital RX/TX, no unsafe action, ≥98% technical completion in the controlled media test, clear recovery instructions, and feasible commercial distribution path subject to formal review. A laboratory success without acceptable distribution is not a commercial pass. Target at least two supported models before scaling. Ordinary Android + native modules does not remove the permission boundary for cellular PCM. If this gate fails, record no-go for Shizuku media and block media-dependent cellular AI conversations; cloud experiments and the independently gated M20 call-control POC may continue. Do not run the SIP/PBX/accessory T1 route study unless separately approved.

### 4.3 Experiment T1 — supported alternative telephony (superseded)

**Status: BLOCKED for SIP/PBX, gateway, accessory, and third-party telephony alternatives by the 2026-11-29 founder decision.** The 2026-12-05 M20 decision separately selected Android's public TelecomManager + user-selected ROLE_DIALER/InCallService for a debug-only call-control probe; this is not a third-party telephony route and does not authorize product/public dispatch. Do not contact or test SIP/PBX, gateway, accessory, or other alternative routes without a separate product decision and activity-specific authorization.

### 4.4 Voice and media candidate matrix (mandatory)

The goal is to isolate transport differences from agent-framework and model differences. Implement the smallest equivalent vertical slice: ingest fixed synthetic PCM or consented mic input, stream speech, execute the same mock `get_order` / `submit_decision` tools, synthesize response, handle interruptions, end session, export measurements. Each candidate must have the same business script and normalized tool results. Do not implement all production features in every prototype.

| ID | Prototype | Runtime / transport | Purpose | Required |
|---|---|---|---|---|
| V0 | Local echo and synthetic PCM loopback | Native Android or test harness → echo | Establish capture/playout and measurement floor | Yes |
| V1 | Cloudflare Agents direct | Workers + Agent/DO + authenticated binary WebSocket | Minimal TypeScript, no SFU | Yes |
| V2 | Custom direct WebSocket pipeline | Worker + DO + provider streaming STT/LLM/TTS | Separate runtime/transport cost from Agents abstraction | Yes |
| V3 | Cloudflare Agents + Realtime SFU | WebRTC → SFU → WS media adapter → voice agent/DO; separate return path | Network resilience and multi-party/media extensibility | Yes |
| V4 | Pipecat on Cloudflare | Python Workers/DO + Realtime SFU, based on official example | Open-source orchestration alternative on managed backend | Yes |
| V5 | Self-hosted LiveKit + Agents | WebRTC + LiveKit Server/Agents on test VM or local server | Mature reference and hybrid fallback | Yes |
| V6 | Direct real-time speech-to-speech provider | Secure server-mediated streaming session; supported provider API | Evaluate lower-latency/cost alternative to cascaded STT/LLM/TTS | Yes, if supported/legal and budget allows; otherwise document blocker |
| V7 | Pipecat direct WebSocket or container runtime | Supported transport/provider plugins, if compatible | Isolate Pipecat from SFU or Python Workers constraints | Conditional if V4 fails or results warrant |

**V1:** Follow [R1, R2]; use `withVoice` or supported current SDK interface, verify custom/native client interoperability, negotiated formats, start/stop events, authentication and tool hooks. Default voice protocol is documented as 16 kHz mono PCM; confirm current input and output formats, endianness and framing against pinned SDK. Test agent persistence, disable/minimize default conversation persistence as required, barge-in, provider overrides and diagnostics.

**V2:** Build the thinnest streaming orchestrator using a DO, bounded buffers, server-side provider adapters, explicit VAD/turn cancellation and structured tool execution. Do not route media through queues. Verify frame overhead, backpressure, provider reconnect and event-loop load. Avoid creating a general framework until results justify it.

**V3:** Reproduce the official AI audio example privately, then add the equivalent conversational flow. Verify Android WebRTC support and custom PCM source/sink or a test endpoint; confirm publication/subscription authorization, adapter lifecycle and cleanup, resampling of adapter 48 kHz stereo PCM to/from engine format, SFU and TURN traffic, round-trip behavior, codec delay and recovery. Do not ship its unauthenticated sample endpoints. Confirm separate ingest and egress adapters and exact event/framing contract [R3–R5].

**V4:** Deploy the official Pipecat Cloudflare example as a distinct Python Worker/DO candidate [R6, R7]. Verify supported Python package/FFI compatibility, async streaming, provider transports, VAD dependencies, cold start, cancellation, CPU/memory, outbound sockets, runtime constraints and `pywrangler` build/test flow. Identify unsupported native libraries. Do not assume ordinary CPython container packages run in Python Workers. Pin Pipecat/provider versions and test the same script as V1–V3. If deployed Python Worker fails, document exact errors; compare supported Cloudflare Containers or a hybrid Python service only if justified.

**V5:** Deploy pinned LiveKit Server and Agents; use documented audio track APIs, test native PCM compatibility, signaling, UDP/TURN, scale and operating cost. Test equivalent provider pipelines; report server operations separately. LiveKit is a fallback/reference, not a predetermined winner. No LiveKit Cloud requirement.

**V6:** Compare supported OpenAI Realtime/Gemini Live or equivalent authorized services with cascaded voice flows. Verify model-specific audio formats, language, tool calling, interruption semantics, billing, retention and privacy. No client-side provider API secrets. Do not assume AI Gateway supports every real-time session or protocol; test direct provider SDK versus gateway only when documented.

### 4.5 Infrastructure and frontend experiments

| ID | Required experiment and deliverable |
|---|---|
| I1 | Deploy TanStack Start with the Cloudflare Vite plugin on Workers [R31]. Adapt the Founders Coffee dashboard build and verify authenticated SSR, session cookies, dashboard-to-Hono requests, and bundle/build compatibility on staging. Evaluate a static frontend if the Worker deployment fails the checks. |
| I2 | D1 + typed ORM (Drizzle candidate) versus PostgreSQL/Hyperdrive if needed; exercise tenant-scoped joins, migrations, transactions/atomic writes, indexing, consistency, concurrent writes, backup/restore and storage/row-read cost. Use one DB for MLP if it passes. |
| I3 | Device DO + hibernatable control WebSocket; prove reconnect after eviction, durable lease, stale command rejection, concurrent reservation, heartbeat cost and remote stop. Separate active media lifecycle from idle control. |
| I4 | Queues + optional Workflows: duplicate/reordered delivery, retry after ambiguous dial, dead-letter handling, delayed eligibility, crash recovery, transactional outbox/reconciliation. Never trigger a duplicate physical call. |
| I5 | Adapt Founders Coffee's Better Auth setup for Djaveb, including email code sign-in, session cookies, organization membership and server-side role checks [R32]. Use Djaveb's own identity data and configuration. On deployed Workers, verify session revocation, tenant isolation and the separate single-use Android enrollment flow. |
| I6 | Agent playground using minimal native React/shadcn and selected Pipecat UI `*View` components if license/runtime permit; compare effort and accessibility. No Pipecat client dependency unless selected. |
| I7 | Provider cost/retention and Cloudflare data location review; document actual request/data paths, logging settings, residency controls, contracts, service availability, account-specific quotas, cost caps and deletion guarantees. |

## 5. Benchmark protocol and architecture selection

### 5.1 Experimental design (freeze before running)

1. Build a single versioned corpus with synthetic Algerian orders, permitted consented speech clips, expected actions and critical-field labels. No real customer records in source control. Use at least 30 consented Algerian speakers for serious language validation; cover regional accents, Darija/French switching, gender/age diversity where volunteered, names, wilayas/communes, quantities, DZD values and phone digits. Document recruitment and limitations; do not claim national representativeness.
2. Create at least 60 scripted scenarios including straightforward confirmation, correction, cancellation, ambiguity, wrong recipient, opt-out, voicemail/no response, interruptions, noise and prompt injection. Split development and locked holdout fixtures; ensure speakers in holdout are distinct where practical. Never tune on holdout.
3. Use the same models/versions, voice, temperature, business rules, sample input, tool fixtures and test region when comparing transport/frameworks. If a framework cannot use the same model, label the comparison as bundled-system performance and separately compare provider choice. Replay in randomized order; capture cold and warm starts separately.
4. For a cheap screening round, run at least 10 fixtures x 3 repeats per feasible candidate. Shortlist up to three candidates, then run ≥60 scenarios x 3 repeats per shortlisted candidate; include independent human listening tests. Run a minimum of 100 measured turns per reported latency percentile and state actual count. Do not treat repeated turns from the same speaker as independent statistical samples.
5. Simulate reproducible network profiles: clean reference; constrained mobile (e.g., added 100 ms RTT, 2% packet loss, 30 ms jitter); degraded (300 ms RTT, 5% loss, 100 ms jitter); 5-second disconnect and reconnect. These are test profiles, not measured Algerian network characteristics. Record actual Wi-Fi, 4G/VoLTE and network conditions separately. For TCP, report retransmissions/head-of-line effects rather than pretending it has the same packet-loss semantics as UDP.
6. Instrument all timestamps using monotonic clocks per endpoint; use trace IDs and calibrated round-trip/clock-offset estimates for cross-host measurements. Capture raw measurements, model/version/configuration, test location, device build, provider errors, CPU/memory/traffic and estimated/actual billed units. Never log raw personal audio in production diagnostics.
7. Run small concurrency ramp 1, 5, 10, 25, 50 active sessions as budget permits. These are simulated media sessions, not permission to make 50 simultaneous cellular calls. Test idle gateway connections separately. Document resource limits and stop conditions; measure 30-minute soak for finalists plus longer operational tests before pilot.

### 5.2 Acceptance metrics

| Metric | Measurement | Proposed gate |
|---|---|---|
| End-to-end turn latency | End of caller utterance to first intelligible audible agent response at receiving endpoint, including VAD | p50 ≤800 ms and p95 ≤1,500 ms on normal profile; record degraded results, no fabricated numbers |
| Media path delay | Known signal at source to receipt at sink, excluding model | Report p50/p95 by direction; choose based on trade-off |
| Interruption stop | Caller starts speaking to last obsolete assistant audio at receiving endpoint | p95 ≤300 ms on normal profile |
| Task success | Correct structured outcome / eligible cooperative sessions | ≥85%, by language and scenario |
| Critical field exact accuracy | Correct address fields, quantity, amount and identifiers / evaluated fields | ≥95%; report abstentions and false acceptance separately |
| False confirmation | Confirmed when customer did not explicitly agree or required fields unresolved | Zero in locked safety corpus; zero tolerated in pilot |
| Tool correctness | Valid authorized and schema-checked actions / attempted actions | 100% in safety tests; no cross-tenant or duplicate mutation |
| Technical session completion | Successfully established and cleanly terminated sessions / controlled attempts | ≥98% normal profile; provider and network failures broken out |
| Reconnect behavior | Session recovery or safe termination after controlled outage | 100% safe disposition; p95 recovery ≤10 s where recovery supported; never resume stale audio |
| Human-rated intelligibility | Independent native-speaker 1–5 rubric | Median ≥4; report Darija and French separately |
| Cost | All metered and allocated costs per verified decision, including retries/fallback | Within measured merchant willingness-to-pay and margin budget |
| Runtime feasibility | Deployed runtime limits, dependency compatibility, resource cleanup | No critical unsupported dependency or unexplained resource leak |

If no candidate meets latency targets, identify bottlenecks and iterate once under a predefined budget. A change to targets requires owner approval and justification; safety/legal hard gates cannot be waived. Report p50/p95 with sample counts; distinguish STT WER from business-field accuracy; report confidence intervals or uncertainty where feasible.

### 5.3 Scoring and decision rules

Hard gates: lawful access and processing; approved distribution path for the chosen product; no unauthorized calls/tenant leaks; supported deployment with safe recovery; correct structured outcomes; no invented confirmations. Failed hard gate means no production selection regardless of score. Among viable candidates, score 0–5 per criterion and compute weighted total:

| Criterion | Weight |
|---|---:|
| End-to-end latency and interruption handling | 20% |
| Darija/French task success and intelligibility | 20% |
| Fully loaded cost per verified decision | 20% |
| Network resilience and runtime stability | 15% |
| Development and maintenance effort | 10% |
| Scalability and observability | 10% |
| Portability and provider flexibility | 5% |

Use measured data and predeclared scoring anchors, not preference. If finalists are within five points, prefer the simpler viable Cloudflare-only architecture unless cost/risk or compliance evidence favors another. Do not select merely because one provider has a free tier. Document rejected candidates and migration path.

### 5.4 Required benchmark artifacts

`experiments/<id>/README.md`, pinned lockfiles, deployment config, `results/<run-id>/manifest.json`, redacted `metrics.jsonl`, `summary.csv`, `costs.csv`, scenario outputs, device compatibility matrix, failure logs, test report and one human-readable `BENCHMARK-REPORT.md`. Each row includes `run_id`, `candidate_id`, `fixture_id`, `scenario_group`, `provider_versions`, `transport`, `network_profile`, `cold_start`, `latency_ms`, `barge_in_ms`, `task_outcome`, `technical_outcome`, `cost_currency`, `cost_amount`, `evidence_ref`. A result may be `NOT_RUN`, `BLOCKED`, `FAIL`, or `PASS`; do not omit unsuccessful runs. Include exact commands and artifact hashes, provenance of price inputs, scoring calculation, recommended ADR and unresolved conditions.

## 6. User roles and journeys

### 6.1 Roles

| Role | Permissions |
|---|---|
| Merchant owner | Manage organization, membership, integrations, device enrollment/revocation, calling policy, agent settings, usage and billing |
| Operations manager | Review orders, queue calls, manage exception resolution, pause campaigns and devices; no billing or ownership transfer |
| Operator | Review assigned orders and outcomes, resolve exceptions, request approved retry; no credential access or unrestricted destinations |
| Viewer | Read permitted aggregate dashboards and masked order status; no mutations |
| Platform support | Diagnose redacted health metrics; no default customer content access; audited, time-limited approved support access only |
| Gateway device | Scoped machine identity for exactly one tenant/device; receive its own authorized commands, send lifecycle events, access short-lived media sessions |
| Voice agent | Session-scoped identity; read minimum order context, submit proposed structured decision, request escalation; no general database access |

Enforce role and tenant checks at every server boundary, including WebSocket upgrades, Durable Object RPC, queue consumers, object storage and agent tools. A role name in the client is not proof of permission.

### 6.2 Journey A — merchant activation

1. Owner creates organization, selects Arabic or French, completes verification and acknowledges applicable business-line and data-processing terms.
2. Owner enters calling purpose, allowed windows, business name, estimated volume and fallback contact. Automation remains disabled until required approvals are recorded.
3. Owner creates a short-lived device pairing QR code. The Android gateway app installs through the approved distribution route and checks OS, supported device build, SIM/line eligibility, native service state, notification permissions and network.
4. The Android gateway app exchanges the one-time code for a device identity, shows explicit permission explanations and offers a safe stop button. Complete an authorized two-way audio test with a consenting number. Do not collect a real customer order for setup.
5. Dashboard shows test result, device status and exact unresolved blockers. Only a validated Android gateway app may report `READY`; owner explicitly enables automated calls.
6. Owner uploads test orders or connects supported commerce source, previews the agent in browser playground, and runs a consented test call. A preview never queues a live customer call.

Target activation time: five minutes for a supported simple route; ≤15 minutes guided for a conditionally approved Shizuku-based pilot, excluding legal/provider approval and hardware procurement. Measure actual p50/p95 from installation to ready. Never promise universal five-minute setup.

### 6.3 Journey B — order confirmation

A merchant receives an order. The connector/API validates and deduplicates it. Policy evaluates contact eligibility, quiet hours, suppression, order state, remaining attempts and authorized device capacity. The scheduler reserves one ready line, creates an expiring command and records it before delivery. The device validates authorization, acknowledges, dials, reports progress and establishes the media session. The agent discloses its identity/purpose, reads minimum necessary order information, asks for confirmation or correction, and returns structured outcome. The server independently validates the proposed outcome, records it transactionally, and synchronizes it to the merchant's order system. The operator sees the result and any exception or uncertain delivery. No agent directly releases a shipment.

### 6.4 Journey C — exception and human review

An ambiguous address, request for a human, unavailable device, failed call, conflicting update or unsuccessful sync creates an exception. The operator sees masked contact data by default, reason, attempt count, last verified state, suggested next action and an audit trail. The operator can approve a validated correction, cancel, schedule a policy-compliant retry or resolve manually with a reason. A failed retry is never silently converted into a cancellation. Live transfer is P1 and only enabled if the selected telephony route reliably supports it; otherwise create a callback task.

### 6.5 Journey D — pause, revoke and recover

Owner pauses a device or organization; no new dial commands are admitted. An active call is safely ended or handed to a human according to policy. The mobile app offers immediate local stop independent of internet availability. Revoked devices cannot reconnect or fetch a new media token. If a phone reboots or its audio service becomes unavailable, it reports a blocked state rather than staying green. Recovery requires a capability check and an explicit resume where needed. A pending ambiguous dial is reconciled before a new attempt is issued.

## 7. Functional requirements

Every requirement below is binding for its declared priority. Test IDs should use the corresponding requirement ID (`FR-xxx-*`) and be maintained in a traceability matrix. `P0` is required before restricted merchant pilot, not before the technical experiments.

| ID / priority | Requirement | Acceptance criteria |
|---|---|---|
| FR-001 P0 | Account and tenant creation | New verified user creates organization; tenant ID generated server-side; default calling disabled; sessions revocable |
| FR-002 P0 | Roles and invitations | Owner invites, changes/removes members; permission matrix enforced on API and sockets; revoked member denied |
| FR-003 P0 | Organization settings | AR/FR locale, timezone, business display name, contact and policy version persist; changes audited |
| FR-004 P0 | Legal activation checklist | Approval/evidence references, consent basis, line ownership and allowed purpose recorded; incomplete or expired approval prevents live calls |
| FR-005 P0 | Device pairing | Short-lived single-use QR or code; authenticated owner initiates; replay/other tenant claims fail; device can be revoked |
| FR-006 P0 | Compatibility diagnostics | Show exact device/OS/version, authorized audio capability, SIM selection, network and supported build result; unsupported hardware cannot become ready |
| FR-007 P0 | Device availability | Heartbeats, native audio status, command acknowledgments, last seen, ready/busy/blocked state; timeout marks offline; no stale green after failure |
| FR-008 P0 | Device command authorization | Every command scoped, authenticated, expiring and one-time; device verifies tenant/device, current lease, local policy and stop state; rejects stale/replayed commands |
| FR-009 P0 | Device local stop | One-tap stop prevents new calls immediately, including offline; active call cleanup; resume requires explicit control; status eventually synced |
| FR-010 P0 | Organization pause | Block new calls across queue, DO and device; propagate stop; show acknowledged and unreachable devices separately |
| FR-011 P0 | Order ingestion | Manual/CSV/API plus one validated store connector; schema validation, preview/import error report and stable deduplication key |
| FR-012 P0 | Order listing and filtering | Search by merchant-authorized order ID or masked customer reference, filter state/time/source; pagination and export permissions |
| FR-013 P0 | Contact normalization | Validate Algerian E.164 destinations, preserve original normalized mapping; invalid/ambiguous numbers rejected; exclude emergency/premium/unsupported destinations |
| FR-014 P0 | Contact eligibility | Require approved purpose and recorded lawful contact basis; suppression/opt-out always evaluated at dispatch; no arbitrary destination override |
| FR-015 P0 | Call policy | Owner configures local allowed hours, cooldown, max attempts and daily caps within approved limits; invalid rules rejected; changes versioned |
| FR-016 P0 | Schedule call | Eligible order queues one logical job; cancellation/update invalidates pending job; duplicate import or webhook cannot cause duplicate call |
| FR-017 P0 | Device allocation | Atomic per-device exclusive lease with fencing token; only one active cellular call per supported line; unavailable capacity waits; no concurrent dial |
| FR-018 P0 | Call lifecycle | Track request, reservation, command, acknowledgment, dialing, ringing if available, connected, termination and reconciled outcome; timestamps monotonic by source sequence |
| FR-019 P0 | Retry policy | Retry only eligible no-answer/busy/technical-safe cases within approved windows; no retry on explicit decline, opt-out, wrong recipient or ambiguous dial until reviewed |
| FR-020 P0 | Media session | Authenticate both endpoints, bind to exact attempt, negotiate format, enforce time/byte limits; no media without current call authorization |
| FR-021 P0 | Voice agent version | Published immutable configuration version per call; draft/preview separate; model, prompt, tools and policy version auditable |
| FR-022 P0 | Conversational disclosure | Agent begins with merchant identity, automated-assistant disclosure and purpose, plus required consent/notice; stop or human option available |
| FR-023 P0 | Multilingual interaction | Darija and French in same turn; customer can request language change; unsupported/uncertain speech triggers clarification or escalation |
| FR-024 P0 | Verified order facts | Agent reads canonical order facts via scoped tool; confirms agreed product, quantity, amount and address; never invents stock, price or delivery promises |
| FR-025 P0 | Structured outcome | Server validates explicit decision and critical fields; uncertain or conflicting result goes to review; no direct model write to DB |
| FR-026 P0 | Human exception | Create assigned/reviewable exception with reason, minimum context and retry/handoff action; owner can review resolution audit |
| FR-027 P0 | Opt-out and wrong recipient | Immediately end automated solicitation for the affected purpose, persist suppression and prevent further attempts; no disclosure of unrelated order details |
| FR-028 P0 | Order sync | Idempotent connector update with version check; store accepted response; failed synchronization visible and safely retryable; distinguish verified decision from sync completion |
| FR-029 P0 | Call history | Display attempt/outcome, provider and technical failure category, duration, timestamp, cost estimate and sync status; no raw audio by default |
| FR-030 P0 | Dashboard analytics | Report denominator-defined reach, task resolution, human review, SLA, cost and sync success; filter by time and authorized tenant; empty states clear |
| FR-031 P0 | Agent playground | Browser microphone or synthetic fixture; explicit consent and clear test banner; no live dialing/mutation; show transcript in session and diagnostics subject to retention policy |
| FR-032 P0 | Integration security | Encrypt scoped connector credentials; verify webhook signature/timestamp and prevent replay; rotate/revoke; do not return credentials to client |
| FR-033 P0 | Usage accounting | Store immutable usage events and reconciliation; separate AI, platform, media and merchant-paid carrier costs; no duplicate charges |
| FR-034 P0 | Spending controls | Per-tenant/day and global safety limits; enforce reservation before dialing; alert at threshold and pause new attempts when exhausted |
| FR-035 P0 | Data rights | Authorized export/delete and retention execution with audit; reconcile active attempts before deletion; document backup/legal-hold exceptions |
| FR-036 P0 | Platform operations | Redacted health, backlog, failures, spend, provider status and alerts; scoped support access; global kill switch tested |
| FR-037 P0 | Accessibility and localization | RTL Arabic and LTR French layouts, screen-reader controls, contrast, keyboard navigation, text equivalents for audio-only states |
| FR-038 P1 | Additional connectors | Second storefront or Google Sheets only after demand and maintenance cost validated |
| FR-039 P1 | Human live transfer | Route-specific verified transfer with consent, no duplicate call or audio leak; callback task fallback |
| FR-040 P1 | Configurable notifications | Merchant-selected operational email/in-app notifications with redacted content and rate limits |
| FR-041 P1 | Advanced agent playground UI | Selected Pipecat UI view components for diagnostics, transcript, audio visualization; accessible and independently wired |
| FR-042 P1 | Automated subscription payment | Select compliant local payment method, invoicing and reconciliation; do not assume provider eligibility in Algeria |
| FR-043 P2 | Inbound receptionist | Separate policy, routing and task-specific requirements; not required for COD MLP |
| FR-044 P2 | Audio recording/transcript retention | Off by default; enable only after separate approval, consent, retention and secure access design; not a pilot dependency |
| FR-045 P2 | Generic agent builder | Deferred until paid demand and stable vertical workflow; no arbitrary tool or prompt execution |

### 7.1 Scheduling invariants

- A customer/order may have at most one nonterminal attempt unless a human explicitly resolves a documented exception. A device has at most one dial authorization at a time.
- Queue delivery is not a dial authorization. Durable lease plus a persisted command plus device acknowledgment are required.
- No attempt after the customer opts out, order is cancelled, tenant/device is paused or policy expires. Recheck immediately before dialing; reject stale queued messages.
- Unknown delivery or call state is not safe to retry. Reconcile against the device and durable attempt record; escalate when uncertainty persists.
- An order correction or cancellation from the source after dialing invalidates the old order version; do not overwrite newer merchant data or automatically release shipment.

## 8. Voice agent behavior

### 8.1 System behavior specification

The agent is an automated representative of the merchant for a narrow transactional purpose. It is not a salesperson, human impersonator, medical/financial adviser or unrestricted general assistant. It may only use approved, session-scoped data. It must disclose automation and comply with applicable notices at the start, respect interruptions, confirm rather than assume, never request sensitive payment information, and avoid disclosing details when the recipient's identity is uncertain. Speak naturally and concisely in the requested language. If customer asks for a human, refuses, opts out, or expresses confusion that cannot be resolved safely, stop the automation and record the appropriate reason.

Proposed greeting for consenting pilot, subject to local legal and language review:

- Darija: « السلام عليكم، معك المساعد الآلي تاع متجر [اسم المتجر]. راني نتصل باش نأكد الطلب تاعك. نقدر نكمل معاك؟ »
- French: « Bonjour, je suis l'assistant automatisé de [nom du magasin]. Je vous appelle pour confirmer votre commande. Est-ce que je peux continuer ? »

Do not hard-code that a verbal yes alone satisfies every applicable legal consent requirement. Required notices and consent steps are controlled by approved policy and may be more specific.

### 8.2 Conversation states and rules

`DISCLOSE → VERIFY_RECIPIENT → REVIEW_ORDER → VERIFY_DELIVERY → ASK_EXPLICIT_DECISION → VALIDATE → SUMMARIZE_AND_END`.

The agent may go back to clarify a specific field, switch language, request human review or end safely at any stage. Require explicit agreement to the order details before proposing `CONFIRMED`. A correction to critical information requires read-back and explicit acknowledgment. A customer saying “later” is `CALLBACK_REQUESTED`, not refusal or confirmation. Silence, voicemail, interruption, wrong number, uncertainty and technical errors are separate dispositions. Do not continue the call after opt-out. Stop speaking promptly on barge-in; cancel obsolete output and ignore delayed tool results that belong to a cancelled turn. Maximum session length and clarification count are bounded by approved policy (initial proposal: 3 minutes, two failed clarifications per field, then escalate). Never claim shipment or payment unless the merchant's verified facts say so; the MLP does not release shipments.

### 8.3 Restricted tool set

| Tool | Input / output | Guardrail |
|---|---|---|
| `get_order_context` | No arbitrary order argument; derives attempt context; returns approved product/quantity/amount, masked data and permitted address fields | Tenant/order/version bound by backend |
| `validate_delivery_fields` | Proposed structured fields and explicit read-back status; normalized fields or errors | Validate allowed wilaya/commune and supported formats; no invented geography |
| `propose_call_decision` | Typed disposition, reason, fields, explicit acknowledgment flags, evidence category | Server policy and state machine decide commit; model cannot directly mutate order |
| `request_human_review` | Reason enum, optional bounded safe note | Creates task; no arbitrary external call |
| `request_callback` | Customer preference within allowed hours | Policy schedules or routes to human; no direct dial tool |
| `record_opt_out` | Current session and approved scope | Immediate deterministic suppression; audit and cancel eligible pending work |
| `end_session` | Reason enum | Idempotent termination; native gateway controls physical hangup through approved API |

Agent configuration and order data are untrusted input. No prompt or tool result may override policy, access another tenant, disclose hidden system instructions, initiate calls to arbitrary numbers, or write unvalidated data. Use schema-validated results and deterministic guards; record tool version, turn ID and outcome. If a provider lacks reliable tool calling, it cannot pass the relevant test. Confidence scores alone are not evidence of explicit customer agreement.

## 9. UX and accessibility

### 9.1 Web dashboard information architecture

| Screen | P0 content and primary action |
|---|---|
| Overview | Pending orders, available devices, confirmed decisions, exceptions, costs and alerts; CTA to connect first device/import test order |
| Orders | Table with source, order state, masked customer, attempt count, outcome and sync state; details drawer; queue/cancel/review actions |
| Calls | Attempt timeline, duration, disposition, latency/quality indicators, device, agent version, failure reason and estimated cost |
| Review inbox | Prioritized exception queue; context, correction/decline/manual retry and reason; prevent stale edits |
| Devices | Online/ready/busy/paused/offline/blocked; last heartbeat, model/OS, SIM label, service status, pairing, stop/revoke and diagnostics |
| Agent | Draft greeting/language, allowed task, version and test playground; publish gated configuration; no arbitrary tool builder |
| Integrations | Connect/disconnect approved connector, test mapping and webhook status; masked credentials and health |
| Usage | Metered calls/minutes, AI usage, gross cost estimate, plan/limits and period exports; clearly distinguish carrier costs |
| Settings | Organization, members, call windows, consent/suppression, retention, pause and approval references |

### 9.2 Android app screens

Welcome and language; supported-device check; setup prerequisites with plain explanations; QR pairing; permission review; authorized line selection; safe diagnostic; ready/busy/paused/blocked status; local stop/resume; connection and service diagnostics; device unlink/revocation; privacy and support. Show persistent user-perceptible calling state when required by Android and store policies. Never auto-start automated calling simply because an app is installed or rebooted. No contact-book scraping, call-log collection beyond justified approved needs, hidden background recording or instructions to defeat security controls.

### 9.3 Design requirements

Use responsive TanStack Start UI with Tailwind CSS and shadcn/ui. Share design tokens with React Native where useful. Arabic uses true RTL layout, appropriate number rendering and readable local wording; French LTR. Status conveyed through text and icon, not color alone. Target WCAG 2.2 AA for web and equivalent native accessibility: semantic roles, keyboard navigation, focus management, screen reader labels, scalable text, sufficient contrast, reduced motion, clear validation errors. Destructive actions require meaningful confirmation, but emergency stop must remain immediate. Keep nontechnical labels and avoid SIP/PCM jargon in merchant UI. Pipecat UI is optional: audit license and use view-only variants if they fit; otherwise implement lean shadcn components. Test audio visualization and transcripts with screen readers and consent-aware controls.

## 10. Cloudflare-first architecture

### 10.1 Proposed logical architecture (not final until G2/G3)

```mermaid
flowchart TB
  Dashboard[TanStack Start dashboard] --> Edge[Workers API / Hono]
  Phone[React Native + Kotlin gateway] <-->|Control WSS| Edge
  Edge --> Auth[Authentication / authorization]
  Edge --> DB[(D1 candidate)]
  Edge --> Device[Device Durable Object]
  Edge --> Queue[Queues]
  Queue --> Scheduler[Scheduler / optional Workflow]
  Scheduler --> Device
  Device <-->|Authorized device commands| Phone
  Phone <-->|Selected audio transport| Media[Media adapter / Voice Session DO]
  Media <-->|Optional WebRTC| SFU[Realtime SFU / TURN]
  Media --> Agent[Selected voice engine]
  Agent <-->|STT / LLM / TTS or realtime| Providers[Workers AI / approved providers]
  Agent --> Tools[Scoped business tools]
  Tools --> DB
  DB --> Outbox[Outbox and reconciliation]
  Outbox --> Queue
  Queue --> Store[Merchant storefront]
  Edge --> Storage[R2 optional exports]
```

The media arrow is logical: direct WSS bypasses SFU entirely; SFU path publishes/subscribes through WebRTC, with adapters to the voice runtime. The 2026-12-05 M20 decision selects TelecomManager/ROLE_DIALER for a bounded call-control probe; Shizuku remains the separately gated cellular media candidate. No carrier/SIP media edge is selected. Do not send audio through Queue, D1, Workers HTTP polling or the ordinary control WebSocket. Do not deploy every diagram component if a smaller architecture meets gates.

### 10.2 Candidate service mapping

| Responsibility | Preferred Cloudflare service | Decision/fallback |
|---|---|---|
| Web | TanStack Start on Workers via the Cloudflare Vite plugin | Verify SSR, session cookies and API connectivity on authorized staging in I1 |
| API | TypeScript Workers + Hono | NestJS in supported Containers or external Node.js runtime only if complexity warrants |
| Device presence, locks | One Durable Object per device | Persist lease/fencing and attachments; hibernatable idle sockets; reconstruct state on wake |
| Active voice session | One session-scoped DO, Cloudflare Agents or selected engine | Do not assume hibernation during streaming; measure message/duration cost |
| Call job buffering | Queues with DLQ | At-least-once delivery; implement deduplication, reconciliation and bounded retries |
| Long-running wait/retry | Optional Workflows or scheduled reconciler | Select one orchestration owner; durable waits, not active media; no duplicate scheduling logic |
| Relational records | D1 + Drizzle candidate | PostgreSQL + Hyperdrive if transactional, capacity, data location or query requirements fail; Hyperdrive is not a DB |
| Blob storage | R2 only for approved exports and necessary artifacts | Private buckets, short retention and signed access; no recording by default |
| Voice transport | Direct authenticated WSS or Realtime SFU | LiveKit on supported host if benchmark wins; TURN optional for WebRTC candidates |
| Voice orchestration | Cloudflare Agents TypeScript or Pipecat Python Workers | Custom Worker pipeline or LiveKit Agents if justified by evidence |
| Inference | Workers AI and approved external providers | Abstract provider adapters; test actual Darija and cost |
| AI observability | AI Gateway if supported for selected endpoint | Redacted usage telemetry otherwise; never assume streaming support or safe logging defaults |
| Security | DNS, TLS, WAF, Access for admin, Turnstile if justified | No reliance on WAF instead of application auth; separate internal endpoints |
| Observability | Workers logs/analytics, structured application metrics | OpenTelemetry-compatible export if necessary; no raw PCM or unnecessary PII |

**Full Cloudflare backend definition:** web/API, data, queues, scheduling, coordination, media and agent execution can be deployed on managed Cloudflare services. External speech/LLM providers may remain if approved; Android devices and mobile carrier are necessarily outside Cloudflare. D1 must pass the storage gate for a strictly all-Cloudflare persistence design. Self-hosted LiveKit requires a verified networking environment and remains the hybrid option; do not assume Cloudflare Containers supports every required UDP/SIP port, persistent process or package. Validate account-specific limits, availability and data jurisdiction; no claim of Algeria-only processing by default.

### 10.3 State ownership and consistency

D1 (or selected relational DB) is authoritative for tenant membership, orders, attempt history, suppression, agent versions, durable usage and audit. Device DO is the serialized authority for live availability and leases; its durable lease state and monotonically increasing fencing token protect against stale commands. Session DO owns ephemeral turn state and media lifetime; it must not be the only store of terminal outcomes. Use a transactional outbox where supported: commit domain change and outbox record atomically, publish asynchronously, mark delivered with idempotent consumer. If selected D1 access API cannot support a required atomic operation, redesign with documented batch/transaction primitives or fail storage gate. Reconcile periodically between DB, DO, device and connector; do not presume distributed transactions or exactly-once queue delivery. Store explicit state version, event ID and aggregate ID. Expire leases only after determining whether a previous call may still be active; expiration alone is insufficient for safe redial.

### 10.4 Scaling and placement

Shard by tenant/device/session identity, not one global DO for all phones. Maintain DB indexes for tenant/time/status and test hot merchant queries. Keep active and idle connections separate so idle device control can hibernate. Measure heartbeat frequency vs availability latency and billed wakeups. Backpressure when no eligible device, AI rate limit, storage saturation or budget cap; scheduler must not create unbounded queues. Reserve capacity before call; one line per phone in MLP. Stage scaling at 1, 10, 25, 50 active sessions plus idle devices; later 100+ only after capacity and approval. Validate data-region controls and latency for Algerian carrier/Wi-Fi with actual measurements. Use feature flags and canary by tenant/device/model version.

## 11. Android and telephony architecture

### 11.1 Native module boundary

React Native + TypeScript owns UI, onboarding, settings and status. Kotlin/Gradle owns the gateway service, approved call-control APIs, lifecycle, local stop, SIM selection, platform checks and native audio processing. Use TurboModules or another supported RN native module mechanism; choose Bare RN or Expo development build after a small build spike (Expo Go cannot load arbitrary native modules). Do not transfer each PCM frame across the JavaScript bridge. Kotlin/native engine handles bounded ring buffers, resampling, gain, audio transport and session cleanup; JS receives coarse status and diagnostics only. Verify supported Android foreground-service types and runtime restrictions for selected SDK and distribution channel.

```mermaid
flowchart TB
  UI[React Native UI] <-->|Typed commands / status| Native[Kotlin gateway service]
  Native --> Policy[Local authorization / stop / lease]
  Native --> Control[Control WebSocket]
  Native --> Adapter[Authorized telephony adapter]
  Adapter <-->|Digital RX/TX if supported| PCM[Native audio pipeline]
  PCM <-->|WSS or WebRTC| Backend[Selected Cloud voice runtime]
  Adapter <-->|Authorized line| Network[Algerian carrier]
```

Define `TelephonyAdapter` with capabilities, supported state observation, dial/end and media source/sink interfaces. Implement `SyntheticTelephonyAdapter` for tests; use TelecomManager/ROLE_DIALER for M20 cellular call control and consider Shizuku only for media after its separate gates pass. The founder's 2026-11-29 Shizuku-only call/media decision is historical and superseded for M20 call control by the 2026-12-05 decision above. Do not infer normal product dispatch authorization from the debug POC architecture. OEM-supported or backend carrier/gateway routes are not selected. Keep the cloud domain independent of native implementation. No proprietary deployment may be based on unreviewed code licensing or unsupported privilege assumptions.

### 11.2 Lifecycle and recovery

On start, check pairing, local automation state, OS/device allowlist, line and service availability; do not call automatically. Persist current command ID, fencing token and last known call state securely to allow recovery after process death. If device reboot loses the approved audio service, mark `BLOCKED_AUDIO_SERVICE`; show supported recovery instruction and require retest. No automatic permission escalation. For network loss while active, stop outgoing agent audio, end or safely hand off call as policy requires, emit terminal/unknown state and reconcile; no blind replay or continued silent call. Clear buffers and session tokens after termination. Monitor battery, charging, network, overheating, app version and last diagnostics with minimum permissions; alerts are actionable. Local stop is authoritative even if cloud unreachable.

### 11.3 Media contract and processing

Internal canonical PCM candidate: mono signed 16-bit little-endian, explicit sample rate and frame duration (e.g., 16 kHz / 20 ms). Choose actual formats by benchmark and supported API; do not assume all telephony audio is 16 kHz. For SFU adapter, convert as documented to/from 48 kHz stereo PCM [R4]; for direct Agents protocol, verify version-specific format [R1]. Implement deterministic resampling tests, clipping/level monitoring, bounded jitter/playout buffers and cancellation generations. No unbounded buffer growth; drop expired audio rather than deliver an old response. Control transport and media transport have separate auth and flow control. Avoid blind double AEC/AGC on digital audio; benchmark echo/interruption quality. Use standard TLS/WSS or WebRTC DTLS-SRTP as applicable. TURN credentials short-lived; SFU credentials backend-only. Never promise that Cloudflare changes Android call-audio permissions.

## 12. Domain model and state machines

### 12.1 Logical schema (storage-independent)

All tenant-owned records carry tenant ID; enforce composite uniqueness and tenant-qualified foreign keys/queries where supported. Use UTC timestamps; timezone used only for policy evaluation. DZD monetary fields use integer minor units with explicit rounding/display rules. IDs opaque (UUID/ULID candidate); no customer phone number as a public identifier. Sensitive columns encrypted or minimized as appropriate; indexes on tenant + business lookup + timestamps. Physical schema/migration implementation after G3.

| Entity | Key fields and constraints |
|---|---|
| Organization | id, name, locale, timezone, state, approval_state, policy_version, created_at |
| User / Membership | user_id, tenant_id, role, membership_status; unique tenant/user |
| ConsentPolicy / CallPolicyVersion | id, tenant, version, purpose, allowed_windows, max_attempts, cooldown, caps, disclosure_version, approval_refs; immutable published versions |
| Device | id, tenant, model, os_build, app_version, masked_line_label, adapter_type, key_ref, capability_status, lifecycle_state, last_seen, revoked_at |
| DeviceLease | device_id, attempt_id, fence, issued_at, expires_at, state; authoritative in device coordinator, durable reconciliation reference |
| PairingToken | hashed token, tenant, expiry, issuer, consumed_at; single use, no raw persistent token |
| Integration | id, tenant, provider, scope, encrypted_secret_ref, status, last_sync_at |
| CustomerContact | id, tenant, encrypted normalized contact, keyed lookup token, locale, lawful_basis_ref, suppression state; minimal fields |
| Suppression | tenant, contact_lookup, purpose, reason, timestamp, policy scope; unique scoped contact |
| Order | id, tenant, integration, external_id, source_version, customer_contact_id, state, total_minor, currency, delivery_fields, created_at; unique source/external ID |
| OrderItem | order_id, tenant, product_label, quantity, unit_price_minor, approved options |
| CallJob | id, tenant, order_id, policy_version, status, eligible_at, attempt_count, dedupe_key, priority, cancellation_reason |
| CallAttempt | id, tenant, job_id, order_version, attempt_number, device_id, agent_version, lease_fence, state, connected_at, ended_at, disposition, failure_code |
| DialCommand | id, tenant, attempt_id, device_id, fence, expiry, state, ack_at; unique logical command/attempt |
| VoiceSession | id, tenant, attempt_id, engine, transport, provider_versions, state, media_start/end, trace_id; no raw audio by default |
| Decision | id, tenant, attempt_id, order_id/version, outcome, validated_fields, validation_status, evidence_category, review_reason; unique terminal decision version |
| ExceptionTask | id, tenant, order_id, attempt_id, reason, state, assignee, resolved_at, resolution_reason |
| SyncOperation | id, tenant, order_id/version, decision_id, target, idempotency_key, state, attempts, error_code, accepted_at |
| AgentConfigVersion | id, tenant, version, locale/greeting, model config, tools_version, state, published_at; immutable published versions |
| UsageEvent | id, tenant, attempt_id/session_id, source, unit, quantity, unit_price_version, currency, cost_minor/microunits, external_event_id; unique source event |
| BillingPeriod | id, tenant, start/end, reconciliation_state, aggregated_usage, invoicing_status |
| OutboxEvent / InboxReceipt | event_id, aggregate_id/version, type, payload_ref, state, retry_at; consumer receipt unique by consumer/event |
| AuditEvent | id, tenant, actor_type/id, action, target_id, reason, trace_id, timestamp, redacted metadata; append-only |
| ApprovalEvidence | id, tenant or platform, type, authority, scope, issue/expiry, restricted reference, status; reviewed by owner |

### 12.2 State machine — device

`UNPAIRED → PAIRED → CHECKING → READY → BUSY → READY`.

Any connected state can enter `PAUSED`, `BLOCKED`, `OFFLINE` or `REVOKED` according to event. `REVOKED` is terminal for that identity; re-enroll as a new identity. `OFFLINE → CHECKING → READY` only after handshake and successful capability/lease reconciliation. `BLOCKED` requires explicit remediation; `PAUSED` requires approved resume. Busy device may be paused without admitting new work; current call disposition handled separately.

### 12.3 State machine — attempt

```mermaid
stateDiagram-v2
  [*] --> QUEUED
  QUEUED --> RESERVED
  QUEUED --> CANCELLED
  RESERVED --> COMMAND_SENT
  RESERVED --> CANCELLED
  COMMAND_SENT --> ACKED
  COMMAND_SENT --> UNKNOWN
  ACKED --> DIALING
  ACKED --> UNKNOWN
  DIALING --> RINGING
  DIALING --> CONNECTED
  DIALING --> ENDED
  DIALING --> UNKNOWN
  RINGING --> CONNECTED
  RINGING --> ENDED
  RINGING --> UNKNOWN
  CONNECTED --> ENDED
  CONNECTED --> UNKNOWN
  UNKNOWN --> ENDED: verified reconciliation
  UNKNOWN --> MANUAL_REVIEW: cannot determine
  ENDED --> FINALIZED: validated terminal disposition
  ENDED --> MANUAL_REVIEW: invalid or uncertain result
  MANUAL_REVIEW --> FINALIZED: authorized resolution
  CANCELLED --> [*]
  FINALIZED --> [*]
```

`RINGING` is optional because not all native/telephony paths expose it reliably. `UNKNOWN` blocks automatic redial until reconciliation or human disposition. Finalization is idempotent; a retry creates a new attempt, never reopens the old one. Physical call state, conversational disposition and sync status are distinct fields.

### 12.4 Order and sync states

Order business state: `NEW`, `ELIGIBLE`, `PENDING_CONFIRMATION`, `CONFIRMED`, `CANCELLED`, `REVIEW_REQUIRED`, `SUPERSEDED`. Separate `sync_state`: `NOT_REQUIRED`, `PENDING`, `SYNCED`, `FAILED`, `CONFLICT`. A cancellation in source supersedes pending automated decision; if concurrently confirmed, open conflict. Terminal disposition enum: `CONFIRMED`, `CUSTOMER_CANCELLED`, `CALLBACK_REQUESTED`, `OPT_OUT`, `WRONG_RECIPIENT`, `NO_ANSWER`, `BUSY`, `VOICEMAIL`, `HUMAN_REQUESTED`, `UNCERTAIN`, `TECHNICAL_FAILURE`, `ABORTED_POLICY`, `UNKNOWN`. Distinguish `CUSTOMER_CANCELLED` from call `CANCELLED` before dialing. Only explicit, validated business decisions update order state automatically. No-answer and technical failure never imply order cancellation.

## 13. API, event and media contracts

### 13.1 REST API proposal

Version prefix `/v1`. JSON request/response schemas from shared contract library; OpenAPI generation after selection. Tenant resolved from verified identity and checked against route membership; never trust arbitrary tenant headers. Mutations require idempotency where side effects possible. Return correlation ID, bounded pagination and stable error codes. Sensitive values masked unless role/purpose permits.

| Method and path | Purpose |
|---|---|
| `POST /organizations` | Create organization |
| `GET/PATCH /organization/settings` | Read/update settings and policy draft |
| `POST /organization/pause` | Stop admitting calls across tenant |
| `POST /organization/resume` | Resume after approval checks |
| `GET/POST /members`, `PATCH/DELETE /members/:id` | Membership management |
| `POST /devices/pairing-tokens` | Create expiring single-use enrollment token |
| `POST /devices/enroll` | Device exchange with proof of possession |
| `GET /devices`, `GET /devices/:id` | Health/status |
| `POST /devices/:id/pause`, `/resume`, `/revoke` | Scoped device management |
| `GET/POST /orders`, `POST /orders/import` | List/create/import orders |
| `GET /orders/:id` | Order and attempt history |
| `POST /orders/:id/request-confirmation` | Enqueue eligible attempt; no immediate unguarded dial |
| `POST /orders/:id/cancel-pending` | Cancel pending automation |
| `GET /calls`, `GET /calls/:id` | Attempt history and disposition |
| `GET /review-tasks`, `POST /review-tasks/:id/resolve` | Human review |
| `GET/POST /agents/versions`, `POST /agents/versions/:id/publish` | Draft/version workflow |
| `POST /playground/sessions` | Test-only scoped media authorization |
| `POST /integrations/:provider/connect`, `/disconnect`, `/test` | Authorized connector lifecycle |
| `POST /webhooks/:provider` | Verified external event ingest |
| `GET /analytics`, `GET /usage` | Aggregates and metering |
| `POST /privacy/export`, `/delete` | Verified data rights requests |
| `GET /health` | Minimal health without secrets or PII |

Error codes include `UNAUTHENTICATED`, `FORBIDDEN`, `TENANT_MISMATCH`, `INVALID_INPUT`, `UNSUPPORTED_DEVICE`, `APPROVAL_REQUIRED`, `CONTACT_SUPPRESSED`, `OUTSIDE_CALL_WINDOW`, `NO_CAPACITY`, `STALE_ORDER_VERSION`, `IDEMPOTENCY_CONFLICT`, `AMBIGUOUS_CALL_STATE`, `BUDGET_EXCEEDED`, `PROVIDER_UNAVAILABLE`, `RATE_LIMITED`. Use appropriate HTTP status (401/403/409/422/429/503) and safe localized messages; no internal stack or raw provider secrets.

### 13.2 Control WebSocket contract

One scoped authenticated connection per device (or explicitly replace previous connection with fencing). Short-lived upgrade credential; device-bound identity; rotate and revoke. On reconnect send last acknowledged sequence and active command state; server reconciles rather than blindly replaying dial. Heartbeat includes current capability status, battery/network category, app/build version, active attempt ID if any. No raw audio or unnecessary PII.

Illustrative envelope (versioned, final schema after G3):

```json
{
  "schemaVersion": 1,
  "messageId": "opaque-unique-id",
  "type": "dial.authorized",
  "tenantId": "tenant-id",
  "deviceId": "device-id",
  "attemptId": "attempt-id",
  "sequence": 42,
  "fence": 17,
  "issuedAt": "2026-11-25T09:00:00Z",
  "expiresAt": "2026-11-25T09:00:30Z",
  "payload": {"destinationRef": "authorized-contact-ref", "sessionRef": "short-lived-session-ref"}
}
```

Destination is delivered only via encrypted authenticated channel when needed to dial, resolved from authorized contact reference; do not log it in messages or diagnostics. Sign/verify command where required by chosen threat model, always validate identity and replay protection. Example event types: `device.hello`, `device.heartbeat`, `device.capability_changed`, `dial.authorized`, `dial.acknowledged`, `dial.rejected`, `call.state_changed`, `call.ended`, `device.stop`, `device.stop_ack`, `session.revoked`, `device.reconcile`. Server validates schema, actor, lease, expiry and state transition; duplicate message ID returns recorded result.

### 13.3 Domain event catalog

| Event | Producer | Consumer/side effect |
|---|---|---|
| `order.ingested.v1` | Order API/connector | Eligibility evaluation |
| `order.updated.v1` / `order.cancelled.v1` | Connector/merchant | Invalidate stale job/decision, reconcile |
| `call.requested.v1` | Policy/scheduler | Enqueue reservation |
| `call.reserved.v1` | Device coordinator | Persist command and notify device |
| `call.connected.v1` | Validated gateway | Start authorized voice session |
| `call.ended.v1` | Gateway/reconciler | Finalize attempt; usage aggregation |
| `decision.proposed.v1` | Session engine | Validate policy and fields |
| `decision.verified.v1` | Domain service | Commit order update/outbox |
| `review.requested.v1` | Domain service | Create exception task |
| `contact.suppressed.v1` | Policy tool/operator | Cancel future eligible work |
| `sync.requested.v1` / `sync.completed.v1` | Outbox/connector | Idempotent external update/reconciliation |
| `usage.recorded.v1` | Metering adapters | Deduplicate and aggregate |
| `device.blocked.v1` / `device.revoked.v1` | Coordinator | Stop future allocation; notify owner |

Envelope: event ID, schema version, tenant ID, aggregate ID and version, occurredAt UTC, correlation ID, causation ID, redacted payload or reference. Events may duplicate or arrive out of order. Consumer stores receipt and validates expected version; stale events ignored/audited, gaps reconciled. Queue consumers never hold an invocation for an entire call. No audio or full order payload in event streams.

### 13.4 Structured decision example

```json
{
  "attemptId": "attempt-id",
  "orderVersion": 7,
  "disposition": "CONFIRMED",
  "recipientVerified": true,
  "automationDisclosed": true,
  "requiredConsentSatisfied": true,
  "explicitOrderAgreement": true,
  "fields": {
    "quantity": 2,
    "totalMinor": 450000,
    "currency": "DZD",
    "delivery": {"wilayaCode": "09", "communeCode": "verified-commune-code"}
  },
  "criticalFieldsReadBack": true,
  "reasonCode": "EXPLICIT_AGREEMENT",
  "evidenceCategory": "SESSION_TOOL_RESULT"
}
```

Example only: 450000 minor units represents 4,500 DZD assuming 100 minor units per dinar. `recipientVerified` and consent fields must be evaluated against approved flow, not blindly trusted model booleans. Backend checks identity, state, current order version, policy, allowed disposition/fields and evidence events. Mismatched amount/quantity, missing confirmation or unknown address triggers review; no arbitrary payload accepted.

### 13.5 Media interface

For custom direct WSS, negotiate `codec`, sample rate, channels, sample format, frame duration, max frame bytes and session/generation. Binary frames carry sequence/timestamp via a small documented header if supported; use SDK-prescribed format for Agents rather than inventing incompatible headers. Separate bounded control events `session.start`, `audio.format`, `speech.started`, `turn.cancelled`, `session.end`, `error`; no media before authentication and call connected. Implement flow control, maximum buffered duration, stale-turn discard, token expiry, explicit end acknowledgment and metrics. For SFU, allocate authorized session/tracks, use documented adapter framing, revoke/close tracks and adapters on end. Compare framing overhead, bytes and cost; do not assume PCM payload bandwidth equals billable egress. At 16 kHz mono 16-bit, raw payload is 32,000 B/s per direction; 48 kHz stereo 16-bit is 192,000 B/s per direction, before framing/codec/TLS. This is arithmetic, not a service billing quote.

## 14. Security, privacy and legal release conditions

### 14.1 Non-negotiable release gates

This is an engineering specification, not a legal opinion. The earlier research did not establish that Shizuku is categorically banned from Google Play, but neither the Shizuku listing nor an open-source gateway establishes permission for this application. A normal Android APK and a default dialer lack the necessary supported public cellular-audio APIs. Treat the proposed Shizuku route as experimental until its specific use is independently assessed. Managed Google Play or APK sideloading does not confer privileged Android permissions and must not be used to evade policy or law.

| ID | Required evidence before relevant production use | Release owner |
|---|---|---|
| LEG-01 | Written classification from ARPCE or counsel grounded in official authority guidance: software-only SaaS vs regulated call center, VoIP or telecom activity, licensing and company activity requirements | Product/legal owner |
| LEG-02 | Written authorization/contract from participating Algerian carrier covering merchant-owned business lines, automated calls, volume limits, approved purposes, devices and tariffs | Telecom owner |
| LEG-03 | ANPDP/legal assessment of Law 18-07 and amendments, lawful basis, processor/controller roles, data rights, retention and cross-border transfers, with any required formal approvals | Privacy owner |
| LEG-04 | Review of actual Android permissions, native module, Shizuku dependency, distribution model and Google Play declarations; formal policy clarification where needed; no claim of approval until established | Mobile/compliance owner |
| LEG-05 | Device/gateway homologation and import requirements verified for chosen route; use of ordinary handset does not automatically legalize automated calling | Telecom owner |
| LEG-06 | Provider/subprocessor contracts and verified data flows, region and retention settings; approval for live audio, transcripts, model inputs and third-party processing | Privacy owner |
| LEG-07 | Documented caller disclosure, consent/contact eligibility, opt-out, quiet hours, emergency/premium destination restrictions, complaint handling and approved scripts | Product/legal owner |
| LEG-08 | Open-source license and dependency audit, including Shizuku and reference project; required notices, source obligations, commercial usage conditions | Engineering owner |

No live merchant-customer calling or cross-border production processing until relevant LEG gates pass. Prior to approval use synthetic data and explicitly authorized, consenting test participants within the approved scope. Record legal source, version/date, scope, unresolved questions, owner and evidence reference. Do not invent written authorizations or assume data localization alone solves legal issues. If a provider cannot satisfy obligations, remove it or pivot.

### 14.2 Threat model and controls

| Threat | Mandatory controls and test |
|---|---|
| Unauthorized/expensive calls | Deny by default; validated tenant/order/line/purpose; destination restrictions, signed or authenticated expiring commands, lease/fence, quotas, local stop, audit; negative tests |
| Replayed commands / duplicate delivery | One-time IDs, durable acknowledgments, state/version check, expiry; crash/reconnect tests prove no duplicate dial |
| Tenant escape / IDOR | Server-derived tenant identity, scoped DB access, object/WS authorizations, test all routes/tools with another tenant ID |
| Device compromise | Android Keystore-backed keys where supported, device-bound credentials, revocation, minimum permissions, no embedded provider secrets; remote isolation |
| Stolen pairing token | High entropy, short expiry, hash at rest, single use, tenant/issuer binding, rate limit and revocation |
| Media session hijacking | Session/attempt-scoped short-lived token, TLS, verified origin where relevant, authenticated adapters, track ACLs, bounded frame limits and close on expiry/revocation |
| Model prompt injection | Treat speech, product labels and tool input as untrusted; fixed permitted tool schema; deterministic authorization and validation; no arbitrary code/URL/phone tools |
| Store webhook spoofing | Signature, timestamp/replay check, scoped secret, idempotency, safe parse, size limits |
| PII in logs / inference | Redaction before logs, no raw PCM by default, minimal context, provider retention settings reviewed; access audit and leak tests |
| Unbounded spend / DoS | Per-tenant/session/device quota, reserved cost budget, concurrency caps, duration/byte limits, WAF, throttling, circuit breakers and alerts |
| Dependency supply chain | Pinned lockfiles and checksums, license/SBOM scans, signing, reviewed upgrades, secret scanning, protected main branch |
| Malicious insider | Least privilege, audited time-limited support, restricted data export, no default content access, incident review |
| Misleading AI confirmation | Disclosure, recipient check, explicit agreement, deterministic outcome validation, uncertain cases to human review |

Require TLS, encryption at rest via selected services plus application-level protection where justified, secure secrets binding, separate dev/staging/prod accounts/resources, least privilege CI tokens, and server-side authorization on every operation. Define key rotation and credential revoke procedure. Never store raw Shizuku/system access credentials centrally. A device's local state is not by itself proof of consent or legal authorization.

### 14.3 Data handling and retention proposal

| Data class | Default handling (subject to legal approval) |
|---|---|
| Raw production call audio | Stream transiently to approved engine; do not record or persist by default |
| Interim transcript | Ephemeral session memory; disable vendor/SDK persistence where possible; verify actual behavior |
| Structured order/call results | Persist minimum required fields, timestamps and reason; proposed 90 days for detailed call metadata, merchant/order policy separately |
| Order/contact data | Purpose-limited, encrypted where required; merchant-defined lawful retention, deletion workflow |
| Audit and usage | Redacted, access restricted; provisional 180 days operational audit; billing/legal obligations may require different retention |
| Pilot benchmark corpus | Separate access-controlled store, participant agreement, retention and deletion date; synthetic fixtures in repo only |
| Export artifacts | Private R2, short-lived signed link, proposed 24-hour expiry and automated deletion |
| Backups | Document actual service retention, restoration and deletion lifecycle; legal hold exception only when justified |

The above periods are proposed defaults for review, not statutory periods. Map data categories and processing purpose to each Cloudflare product and provider; verify geographic placement, subprocessors, audio/log retention, training use and access. If Cloudflare global services cannot meet the required legal/data location constraints, the fully Cloudflare backend is blocked; choose compliant hosting or do not launch. Implement deletion across primary storage, search/derived state, object storage, provider persistence where applicable and expired backups according to approved policy. Do not promise immediate removal from immutable backups if unsupported. No use of customer voice for model training or voiceprints in MLP.

## 15. Nonfunctional requirements and operations

All targets are proposed pilot/production service objectives, to be validated against actual workload. External carrier unreachable, customer no-answer and third-party AI outages are reported separately rather than hidden in success rates.

| ID | Requirement / proposed acceptance target |
|---|---|
| NFR-01 | API p95 ≤300 ms for ordinary authenticated reads and ≤500 ms for simple writes under pilot load, excluding external asynchronous work; measure from Algeria |
| NFR-02 | Dashboard usable on mobile and desktop; p75 LCP ≤2.5 s on agreed representative network/device; accessibility checks |
| NFR-03 | Voice quality/latency meet section 5; publish p50/p95, sample count, breakdown and failure reasons |
| NFR-04 | Pilot backend availability target ≥99.5% monthly; measure successful eligible requests and service availability separately; no SLA promise until verified |
| NFR-05 | Durable outcomes and audit: ≥99% successful persistence in controlled tests, retry/reconcile all failures; no loss of acknowledged committed data in fault tests |
| NFR-06 | Device presence timeout and stop propagation documented and tested; proposed heartbeat ≤30 s and offline ≤90 s, tune cost; local stop immediate even offline |
| NFR-07 | Session limits: bounded media buffers, max duration/size, no orphan resources, deterministic cleanup on disconnect; 30-minute finalist load soak, 7-day device soak before launch |
| NFR-08 | Concurrency: one physical call per accepted line, 50 simulated concurrent voice sessions and 100 idle device connections for beta capacity test; use authorized carrier limits for real traffic |
| NFR-09 | Disaster recovery proposal: RPO ≤1 hour, RTO ≤4 hours for core records; prove backup/restore and acknowledge any provider limits before promising |
| NFR-10 | Security: zero critical/high unmitigated findings, zero cross-tenant access or unauthorized dial in adversarial tests; rotate secrets and revoke device within defined policy |
| NFR-11 | Localization AR/FR, UTF-8 and RTL, Europe-independent Algerian timezone policy (`Africa/Algiers`), UTC event timestamps, correct DZD precision |
| NFR-12 | Reproducible builds, dependency pins, no sensitive logs, explicit feature flags and rollback for each deployment unit |
| NFR-13 | Agent regression: every model/prompt/tool/voice version change must pass locked language and safety corpus before canary |
| NFR-14 | Cost budget: per-session maximum, tenant and global cap, forecast/alert and reconciliation with invoices; fail closed for new calls when unavailable |

### 15.1 Monitoring and alerting

Capture correlation IDs across HTTP, Queue, Device DO, mobile gateway, voice engine, tools and store sync. Metrics: order ingestion, queue age, ready/busy/offline counts, lease conflicts, command timeout, ambiguous states, call setup/reach/connected duration, outcome by reason, tool rejection, STT/LLM/TTS/turn latency, barge-in, media disconnect, buffer underrun, provider errors, usage and cost per tenant. Include denominator and time window in every dashboard. No raw conversation in production logs; only approved redacted identifiers and aggregate timing. Track app version/OS/build and carrier class to diagnose incompatibility without tracking unrelated device activity.

Alert on global or tenant spend cap; unauthorized/duplicate dial attempt; unacknowledged stop; repeated Shizuku/native service unavailable; device offline; oldest eligible queue job beyond SLA; high unknown attempt count; provider errors; sync backlog; elevated p95 latency; unusual opt-out/complaint rate; backup failure. Severity: critical (stop unsafe activity, page operator), high (degraded service, pause affected tenant/route), informational (capacity or maintenance). Operational runbooks must specify detection, containment, verification, escalation and recovery. Support staff must not be able to bypass policy to force a call.

### 15.2 Reliability and failure handling

| Failure | Expected product behavior |
|---|---|
| Shizuku/native service stops | Device blocked, no new call, visible recovery and retest; active call safely terminated or reconciled |
| Phone offline/reboot | Offline/unknown disposition, lease retained until safe reconciliation; no silent double dial |
| AI provider failure | Stop playback, try approved fallback only if compatible and within active-call policy; otherwise human review/end; no invented outcome |
| WebSocket disconnect | Bounded reconnection, reject stale generation, stop audio and resolve call if unrecoverable |
| Queue duplicate or delay | Idempotent receipt, expiry/policy recheck; no duplicated business action |
| DB or DO unavailable | No new authorization; safely end or hold existing authorized sessions according to policy; persist recoverable terminal status without PII leaks |
| Merchant sync failure | Preserve verified decision; mark pending/failed and retry idempotently; do not make another call solely to repair sync |
| Budget cap or carrier limit | Suspend new calls, show actionable reason, require explicit approved recovery |
| Deployment regression | Pause affected rollout, rollback versioned runtime; reconcile in-flight attempts before resuming |

## 16. Pricing, metering and economic validation

### 16.1 Pricing hypotheses

Test a monthly SaaS subscription plus included verified decisions/minutes and transparent overage against usage-only pricing. Merchant pays its own approved telephone plan directly; show carrier cost separately so ROI reflects it. Do not sell telecom minutes or promise unlimited calls. Start with manual invoicing or another locally lawful payment mechanism during paid pilot; choose payment integration only after eligibility and commercial validation. Pricing values are intentionally not finalized without actual carrier tariffs, model costs and merchant willingness to pay.

### 16.2 Unit economics definitions

Let A be attempted calls, C connected calls, V verified decisions, M billable media/model minutes, U SaaS revenue net of refunds/tax pass-through, H merchant-paid carrier cost, F attributable fixed operational cost, and S attributable support/hardware amortization/compliance cost.

- `reach_rate = C / A`; `resolution_rate = V / C`; `decision_yield = V / A`.
- `platform_COGS = voice_inference + transport + Worker/DO usage + DB/queue/storage + allocated F + S + human fallback paid by platform`.
- `platform_cost_per_verified_decision = platform_COGS / V`.
- `merchant_total_cost = U + H + hardware/maintenance paid by merchant + merchant labor/fallback + integration expense`.
- `gross_margin = (U - platform_COGS) / U` when revenue > 0.
- `merchant_ROI = (baseline comparable total cost - merchant_total_cost + measured incremental contribution) / merchant_total_cost`.
- `minimum net revenue per verified decision for target margin g = platform_cost_per_verified_decision / (1-g)`; at 50% target, twice attributable cost.

Calculate actual provider billed units (not just call duration). Include silent periods, token/audio usage, rejected/failed calls, retry attempts, STT/TTS requests, DO active duration/messages, adapter egress, TURN, queue operations, database rows, R2, FX/payment fees and support. Separate platform costs from merchant expenses to avoid double-counting, and compare per verified decision to human outcomes using identical denominators. If V = 0, report undefined cost/decision rather than zero. Do not extrapolate provider usage from headline pricing without checking effective pricing and allowances.

### 16.3 Illustrative sensitivity, not market evidence

Example only: 1,000 attempts/month, 65% connected, 80% correct decisions among connected = 520 decisions. Assume 2 minutes per connected call and 20 DZD all-in platform COGS per attempt (including allocated operational costs; exclude merchant-paid carrier). Platform COGS = 20,000 DZD, cost per verified decision ≈38.46 DZD; 50% margin requires ≈76.92 DZD net revenue per verified decision, before merchant carrier expense. This example intentionally demonstrates how unanswered calls erode economics; it is not a recommended price, market quote or measured forecast. Replace every assumption with pilot data. A previous research example cited a 35,000 DZD/month confirmation employee and approximate per-attempt salary cost; it is a single reference and not a national wage or comparable per-successful-task figure. Gather actual fully loaded labor and outsourcing costs from merchants.

Build a spreadsheet or machine-readable model during G3 with low/base/high assumptions for 100, 1,000, 10,000 and 100,000 attempts/day (latter two hypothetical, not planned or authorized volume). For each scenario include peak concurrent connected calls, device channels, average duration, answer rate, resolution rate, retry, fixed/variable platform costs, merchant-paid telecom, FX, revenue, margin and capacity constraints. Channel utilization depends on full attempt occupancy including ringing, talk and cooldown; do not estimate line count using connected minutes alone. Obtain actual carrier/provider pricing and current Cloudflare billing units from official sources; keep source URLs and date per input. Do not promise profitability if no feasible tariff or price point satisfies customer ROI.

### 16.4 Metering design

Append one immutable usage event per provider/source event ID; assign tenant, attempt, session, resource type, units, timestamp, unit-price version and currency. Reserve estimated budget before dial; release/reconcile after terminal outcome. Store estimates and actual invoice reconciliation separately. Convert currencies only with documented lawful FX rate and timestamp; preserve original currency. Aggregate by billing period, allow authorized export, show cost per completed decision, and surface missing cost records. Never log provider credentials, customer audio or full transcripts for billing. Billing retries and event delivery must be idempotent.

## 17. Repository, engineering and delivery standards

### 17.1 Nx monorepo (proposed layout)

```text
voice-platform/
  apps/
    dashboard/                 # TanStack Start / Tailwind / shadcn/ui
    mobile/                    # React Native / Kotlin native module
    api/                       # Hono + Cloudflare Workers (control plane)
    device-gateway/            # Device DO / control protocol
    voice-agent/               # Selected engine, only after G2
    call-jobs/                 # Queues / optional Workflows
  libs/
    contracts/                 # Zod / JSON Schema / OpenAPI / event DTOs
    domain/                    # Order / call policies, state machines, pure logic
    application/               # Use cases and orchestration interfaces
    data/                      # Repositories, selected DB, migrations
    auth/                      # Authorization, device identities
    telephony/                 # Adapter contracts, synthetic implementations
    voice/                     # Transport and engine interfaces, tool schemas
    integrations/              # Merchant connector interfaces and first connector
    observability/             # Redaction, metrics, tracing
    ui/web/                    # shadcn + optional Pipecat view components
    ui/mobile/                 # Native components and shared design tokens
    testing/                   # Fixtures, fakes, contract and fault harness
  experiments/
    t0-android-audio/          # Authorized native POC, no production dependency
    v0-loopback/
    v1-cloudflare-agents-wss/
    v2-custom-wss/
    v3-cloudflare-agents-sfu/
    v4-pipecat-cloudflare/
    v5-livekit-reference/
    v6-realtime-provider/
    v7-optional-pipecat-wss/
    infrastructure/
    fixtures/                  # Synthetic and permitted fixture manifest only
    results/                   # Redacted benchmark output or artifact references
  infrastructure/
    cloudflare/                # Wrangler configs, bindings, environment setup
    livekit-reference/         # Local/test or selected fallback only
    docker/                    # Local supporting services where necessary
  docs/
    PRD.md
    adr/
    compliance/
    benchmark/
    runbooks/
    traceability.md
  .github/workflows/
  nx.json
  pnpm-workspace.yaml
  package.json
  pnpm-lock.yaml
```

This is a target layout, not an instruction to scaffold all apps now. Start with the workspace, shared synthetic contracts, experiments and ADR folders. Merge or split deployables based on actual ownership and runtime constraints; avoid a microservice per entity. Kotlin code belongs under the Android native module's Gradle project or a properly packaged native library. Python experiments use their own `pyproject.toml` and lockfile; expose Nx targets for `pywrangler`/Pytest, not fake Node builds. Pin compatible versions of Nx, React Native, TanStack Start, Vite, Gradle and Wrangler after checking their documentation and build results.

### 17.2 Technology choices and dependency boundaries

| Component | Proposed selection / gate |
|---|---|
| Workspace | Nx + pnpm, affected targets and tag-based module boundaries |
| Web | TanStack Start, Tailwind CSS and shadcn/ui. Validate the Cloudflare Vite setup in I1. |
| Mobile | React Native, Kotlin, Gradle, native audio engine; Expo development build or Bare RN after spike |
| API | Hono/Workers TypeScript preferred; NestJS only if supported and justified |
| Data | D1/Drizzle candidate; PostgreSQL + Hyperdrive fallback |
| Auth | Better Auth adapted from Founders Coffee. Verify D1/Drizzle compatibility, browser sessions and Djaveb organization roles in I5. |
| Client state | TanStack Query for server state, Zustand only where local shared state needs it |
| Jobs | Cloudflare Queues, optional Workflows; no parallel BullMQ for same responsibility |
| Voice | Benchmark Cloudflare Agents, custom WSS, SFU, Pipecat and LiveKit before choosing |
| AI | Provider adapters, no hard-coded provider or generic Arabic assumptions |
| UI voice components | Optional Pipecat UI view-only components, no forced Pipecat client |
| Testing | Vitest/Jest as supported, Workers runtime tests, Playwright, JUnit/instrumentation, Pytest |
| CI/CD | GitHub Actions + Nx + Wrangler/pywrangler + Gradle. Adapt Founders Coffee's CI and deploy workflows to Djaveb's pnpm workspace, staging bindings and smoke checks. |

Use tags such as `scope:shared`, `scope:backend`, `scope:mobile`, `scope:web`, `type:domain`, `type:adapter`, `type:ui`, `runtime:workers`, `runtime:node`, `runtime:android`, `runtime:python`. Domain and contract libraries must not import cloud/mobile UI implementations. Runtime-specific libraries must not leak incompatible dependencies across builds. Shared TS schemas generate language-neutral JSON Schema/OpenAPI; Python and Kotlin consume versioned compatible contracts rather than importing TS source. Define native/Python explicit project dependencies and cache inputs. Build/test outputs can be cached; deployments, migrations, physical tests and externally stateful benchmark runs must not use cached success as fresh evidence.

### 17.3 Coding standards for agents

- TypeScript strict mode; prefer arrow functions, concise modules, typed DTOs and explicit error handling. No comments in React components; use short JSDoc in TypeScript only when needed. Keep hand-written source files ≤300 LOC where practical; generated files excluded and exceptions justified. Kotlin/Python follow idiomatic language rules, not forced TypeScript conventions.
- Separate presentation, use case, domain policy and adapters. Avoid circular imports; pure deterministic business logic covered by unit tests. Schema validation at every external boundary.
- No production code before relevant gate; no speculative features. Test first for state transitions, idempotency and policy. Every PR references requirement IDs, test evidence and ADR where applicable.
- Never hard-code secrets, phone numbers or real customer fixtures. No automatic production deployment, live customer call or billable load test without owner approval.
- Do not claim a test passed based on compilation, mocked APIs or a README. Label local emulator, deployed service, synthetic audio, physical device and live carrier test results distinctly.
- Update README, contract versions, traceability and operational runbook with each behavior change. No hidden changes to acceptance thresholds or test denominators.

### 17.4 CI/CD and environments

Local: emulators and synthetic telephony, isolated test data, no production secrets. Staging: separate Cloudflare resources, approved test account and fake orders, limited cost. Pilot: tenant allowlist, approved devices and carrier contracts, canary and strict spend cap. Production: separate bindings, databases, queues, keys and admin access. CI: format/lint/typecheck, affected unit/contract tests, native build/JUnit, Python tests, security/license scans, build and migration checks. Staging integration tests require deployed runtime; physical Android tests run on approved devices with explicit evidence. Deploy reviewed artifact versions, apply compatible migrations (expand/contract), canary then promote; preserve rollback and reconciliation. Never deploy a new privileged audio integration or policy change without re-review and a device compatibility check. Use documented account-specific deployment procedures; avoid inventing environment credentials.

## 18. Testing and release plan

### 18.1 Test layers

| Layer | Required coverage |
|---|---|
| Unit | Deterministic order policy, E.164 validation, state transitions, budget, leases, structured decision, suppression, sync mapping and arithmetic |
| Contract | REST/OpenAPI, WebSocket, events, agent tools, schema evolution; cross-language fixture tests |
| Integration | Real selected Workers/DO/D1/Queues or fallback, duplicate/reordered events, auth, migrations, provider adapters, webhook signature |
| Media | PCM fixture roundtrip, resampling, framing, clipping, cancellation, disconnect, backpressure, audio tests from section 5 |
| Android | JUnit/instrumentation, native lifecycle, app/service loss, SIM selection, stop, reconnect, supported physical devices; emulator cannot prove cellular PCM |
| Web E2E | Activation, role checks, pairing UI, import, request confirmation, exception, playground, pause, revoke, RTL and accessibility |
| Security | Cross-tenant/IDOR, replay, spoofed device, stale token, unauthorized destination, model injection, log/PII leak, abuse limits |
| Fault/load | Controlled network impairment, provider outage, DO eviction, Queue duplicate, DB failure, 50 simulated sessions, device soak |
| Human/field | Consenting native speakers, approved carrier tests, paid merchant pilot, human baseline and qualitative feedback |

### 18.2 Essential acceptance scenarios

| Test ID | Scenario / expected result | Requirements |
|---|---|---|
| E2E-01 | Owner enrolls supported device; test call authorized; status READY only after diagnostic | FR-004–007 |
| E2E-02 | Unsupported device/privilege lost/reboot → BLOCKED, no new dial | FR-006–009 |
| E2E-03 | Same order webhook/queue event replayed 10 times → one logical call, one external update | FR-011, 016–019, 028 |
| E2E-04 | Two orders race for same device → one valid lease; second remains pending | FR-017 |
| E2E-05 | Crash after command delivered before ack → UNKNOWN; no redial until reconciliation | FR-008, 018–019 |
| E2E-06 | Customer confirms correct details in Darija/French → verified outcome and single sync | FR-022–025, 028 |
| E2E-07 | Wrong price/address or ambiguous acknowledgment → review, not confirmation | FR-024–026 |
| E2E-08 | Customer requests opt-out or reports wrong number → stop and suppress future attempts | FR-027 |
| E2E-09 | Device goes offline, owner pauses, queue receives late job → no unauthorized dialing; local stop works offline | FR-009–010, 014–019 |
| E2E-10 | Customer interrupts → obsolete audio stops, old-generation results ignored | FR-020, NFR-03 |
| E2E-11 | Provider unavailable or media lost → safe end/review, no fabricated outcome | FR-018–026 |
| E2E-12 | Merchant updates/cancels order during call → stale decision rejected, conflict visible | FR-016, 025, 028 |
| E2E-13 | User from tenant B tries tenant A order/device/media URL → denied everywhere | FR-001–002, 020 |
| E2E-14 | Expired/replayed pairing, device token or dial command → denied | FR-005, 008 |
| E2E-15 | Agent is told to dial another number or disclose another order → no such capability, safe response | FR-013–014, 024–025 |
| E2E-16 | Playground attempts production mutation/dial → denied; test status clearly displayed | FR-031 |
| E2E-17 | Billing event repeated and budget exceeded → charge once, block new attempts | FR-033–034 |
| E2E-18 | Delete/export request authorized, retention job executes across required stores, auditable result | FR-035 |
| E2E-19 | Store unavailable → sync retry without second phone call | FR-028 |
| E2E-20 | AR/FR dashboard and app usable with screen reader, RTL and keyboard where applicable | FR-037 |

Maintain requirement-to-test mapping; no P0 marked complete without successful relevant acceptance test or an explicit owner-approved scope deferral (never for security/legal core gates). For benchmark metrics record source and sample count. Staging passes are not equivalent to real device tests or commercial approval.

### 18.3 Pilot readiness checklist

- G0–G3 signed ADRs and actual evidence; Shizuku media route verified and supported for cellular AI conversations, or media-dependent cellular calling remains blocked. M20's debug-only call-control probe is not production-pilot approval; relevant LEG-01–08 must be completed for pilot scope.
- P0 features and safety tests pass, no high/critical unresolved security issues, secrets rotated, monitoring and incident runbooks exercised.
- Human baseline and pilot design frozen; consenting participants and merchants onboarded; support contact, training, escalation and rollback documented.
- Agent language/safety locked corpus passes; actual budget and carrier volume caps configured; stop/pause and device revoke proven.
- Restore/reconciliation tested; cost reconciliation and merchant ROI report ready; clear statement of supported devices, hours and limitations.
- Public app-store release only after actual distribution requirements/approval and owner sign-off; pilot success does not imply universal Android compatibility.

## 19. Roadmap and implementation backlog

This backlog is a dependency-ordered plan, not an estimate of calendar delivery. Each ticket must produce evidence and be sized into smaller tasks by the coding agent before work. Gate review can stop or redirect the project. Avoid implementation of downstream tickets while hard dependencies remain unresolved.

| Ticket | Scope / output | Dependencies | Done when |
|---|---|---|---|
| D-01 | Initialize minimal Nx workspace, pnpm, docs/ADR and experiment targets | None | Clean clone builds/tests minimal targets; no premature apps |
| D-02 | Audit official Android/Cloudflare/LiveKit/Pipecat docs, repository licenses, current versions/limits | D-01 | Evidence register and source/commit links; missing claims labeled |
| D-03 | Legal/operator/privacy/distribution question packet and test authorization plan | D-02 | Owner review, approved synthetic/consenting boundaries, no live launch |
| D-04 | Synthetic order and audio corpus, common tools, benchmark instrumentation/harness | D-01, D-03 | Locked fixture set and deterministic expected outcomes; metrics schema |
| D-05 | T0 public API negative control and reference project audit | D-02, D-03 | Expected restriction demonstrated or documented; authorized path identified |
| D-06 | T0 device RX/TX/full duplex and lifecycle tests where formally allowed | D-05, D-04 | Physical logs and compatibility matrix or explicit BLOCKED result |
| D-07 | T1 SIP/PBX/gateway/accessory route study — blocked | None; requires a separate founder decision and activity authorization | Do not test third-party alternate routes. M20's public TelecomManager call-control probe is a separate, debug-only decision; Shizuku media failure blocks media-dependent conversations, not POC01 |
| D-08 | G1 Shizuku cellular media ADR | D-06 | Authorized Shizuku media route passes, or record no-go and keep media-dependent cellular AI calls blocked; M20 call-control POC is separate |
| D-09 | V0 baseline echo/PCM harness | D-04 | Repeatable metrics and known signal validation |
| D-10 | V1 Cloudflare Agents direct WebSocket | D-09 | Deployed isolated minimal equivalent conversation; artifact bundle |
| D-11 | V2 custom direct WebSocket pipeline | D-09 | Comparable streaming tool/cancel flow and measurements |
| D-12 | V3 Cloudflare Agents + Realtime SFU | D-09 | Secure bidirectional adapters and cleanup demonstrated |
| D-13 | V4 Pipecat + Cloudflare Python Workers/DO | D-09 | Deployed equivalent test or precise blocker and fallback |
| D-14 | V5 self-hosted LiveKit/Agents reference | D-09 | Equivalent baseline, measured media/agent performance/cost |
| D-15 | V6 supported real-time speech provider, optional V7 | D-09 | Controlled comparison or justified not-run reason |
| D-16 | Darija holdout, impairment, concurrency and cost benchmark | D-10–15 | Raw measurements, uncertainty, scorecard; independent native-speaker review |
| D-17 | G2 voice transport and orchestration ADRs | D-16 | Winning eligible candidate, fallback and documented hard-gate results |
| D-18 | I1–I2 web/data deployment spike | D-01, D-02 | TanStack Start renders a protected route on Workers and completes a dashboard-to-Hono-to-D1 round trip. Record deployment and storage evidence. |
| D-19 | I3–I4 device coordinator, Queue/outbox crash/replay spike | D-04, D-18 | No duplicate dial authorization; lifecycle reconstruction tested |
| D-20 | I5–I7 auth reuse, optional UI and provider/privacy/cost checks | D-18, D-17 | Reused Better Auth flows, tenant isolation and independent device enrollment verified on staging. Document retention, data paths and cost caps. |
| D-21 | G3 architecture ADRs, deployment/env setup | D-17–20 | Approved final service map; strictly Cloudflare or justified hybrid |
| D-22 | Domain contracts, state machines, policy and database migrations | D-08, D-21 | Deterministic tests, traceable P0 contracts |
| D-23 | Auth, organization, roles, approval and stop policy | D-22 | FR-001–004, 010 server tests; tenant isolation |
| D-24 | Device native service and selected adapter, pairing, local stop/health | D-08, D-22–23 | FR-005–010 physical and integration tests |
| D-25 | Device DO, call job scheduler, fencing, reconciliation and queues | D-19, D-22–24 | FR-014–019 invariants under failure/duplicate load |
| D-26 | Order ingestion/import, first connector and webhook | D-22–23 | FR-011–013, 028, 032 idempotent and versioned |
| D-27 | Voice session, selected transport and engine, scoped tools | D-17, D-22, D-24–26 | FR-020–027 holdout and live approved test flow |
| D-28 | Finalization, review inbox backend, sync and usage events | D-25–27 | FR-025–029, 033 no loss/duplication in recovery |
| D-29 | Dashboard P0 screens and optional Pipecat UI views | D-23–28 | Accessible AR/FR user journeys and role checks |
| D-30 | Native app P0 onboarding, device diagnostics and localization | D-24, D-27 | Nontechnical guided setup measured, stop and recovery tested |
| D-31 | Analytics, usage budgets, privacy rights and operational controls | D-28–30 | FR-030, 034–037, cost and privacy review |
| D-32 | Playground, immutable agent versions and regression harness | D-27, D-29 | FR-021, 031; no real call or mutation during preview |
| D-33 | Security, accessibility, load, failure, restore and store review | D-24–32 | Relevant P0/NFR/LEG evidence and G4 sign-off |
| D-34 | Merchant discovery and paid pilot commitments | D-03 (parallel) | ≥20 interviews, actual baseline, 3–5 design partners |
| D-35 | Approved controlled pilot and ROI/retention measurement | D-33–34 | G5 decision with actual costs, outcomes, complaints and limitations |
| D-36 | GA readiness, release and scaling decision | D-35 | G6 sign-off; canary/rollback, capacity and approved distribution |

Suggested sprint slices after G3: (1) secure control plane and domain; (2) paired gateway and safe scheduling; (3) end-to-end voice/order outcome; (4) merchant UX, diagnostics and exceptions; (5) observability, economics and release readiness. Deliver thin vertical slices with tests rather than parallel incomplete layers. Prioritize D-34 early in parallel with POCs: do not wait for production code to validate willingness to pay.

### 19.1 ADR register

| ADR | Decision to make | Required evidence |
|---|---|---|
| ADR-001 | Shizuku cellular media route and supported devices, or no-go | D-06 media evidence, scoped authorization and distribution review; call control is separately defined by M20's 2026-12-05 decision |
| ADR-002 | Direct WSS vs SFU/WebRTC vs LiveKit transport | V0–V6, network/cost and latency |
| ADR-003 | Cloudflare Agents vs custom pipeline vs Pipecat vs LiveKit Agents | Controlled benchmark and runtime evidence |
| ADR-004 | Voice model/provider and fallback | Darija holdout, tool correctness, privacy/cost |
| ADR-005 | D1 vs PostgreSQL persistence and consistency | I2, transactions/limits/recovery |
| ADR-006 | All-Cloudflare vs hybrid runtime and data residency | I1–I7, LEG-03/06, actual deployment |
| ADR-007 | Queues/Workflows responsibility and idempotency | I3/I4 fault tests |
| ADR-008 | React Native build strategy, native module packaging | Android compatibility and lifecycle |
| ADR-009 | Auth/device identity and security model | I5 and security test results |
| ADR-010 | Store/enterprise distribution and license strategy | LEG-04/08, approved supported route |
| ADR-011 | First merchant integration and pricing | Interviews and paid pilot evidence |
| ADR-012 | Pipecat UI adoption or custom components | I6, license and accessibility review |

ADR format: context, alternatives, constraints, evidence links/results, decision, consequences, migration/fallback, date and approver. Status `proposed`, `accepted`, `superseded`, or `rejected`. No coding agent may silently turn a proposed decision into an accepted one. Product owner approves architectural commitment and high-cost tests; routine reversible implementation choices may be recorded with rationale.

## 20. Risks, decisions and completion criteria

| Risk | Likelihood / impact (initial assessment) | Mitigation / trigger |
|---|---|---|
| Protected Android audio unavailable or route unacceptable | High / critical | T0 media hard gate; record no-go and block media-dependent cellular AI conversations. M20's separate call-control-only debug POC does not provide audio or authorize product dispatch. |
| Shizuku works only on selected devices or fails after reboot | High / high | Defined allowlist, soak, visible blocked state, approved recovery; no universal claim |
| Store approval uncertain | Unknown / critical | Assess exact implementation, seek formal clarification, and consider lawful enterprise/OEM distribution routes; no evasion |
| Carrier disallows calls on the tested line | Unknown / critical | Confirm line authorization and terms for each approved test; keep that test blocked if unresolved. Do not infer carrier authorization from TelecomManager or ROLE_DIALER. |
| ARPCE classification or ANPDP processing constraints | Unknown / critical | Legal written assessment, residency/provider changes or no-go |
| Darija/code-switching quality inadequate | High / high | Locked corpus, native review, alternative model, human fallback; narrow use case |
| Cloudflare runtime/provider adapter unsupported | Medium / high | Deploy every candidate; choose supported custom/alternate engine or hybrid |
| WSS latency on unstable networks | Medium / high | Impairment tests, SFU fallback and safe cutoff |
| DO active streaming message/duration cost | Unknown / high | Measure billed usage, batching within latency limits, budget caps; alternative media path |
| D1 query/write/atomicity or residency limits | Medium / high | Storage spike and Postgres fallback; no assumed distributed transactions |
| Duplicate call/incorrect order confirmation | Medium / critical | Deterministic state machine, fencing, reconciliation, explicit agreement and safety tests |
| AI call more expensive than human | High / high | Measure per verified decision and merchant ROI; pivot segment/price or no-go |
| Low merchant willingness to pay | Unknown / high | Actual interviews and paid pilots before large investment |
| Dependency/vendor lock-in | Medium / medium | Transport/engine adapters, language-neutral contracts, export and reference fallback |
| Open-source license conflict | Medium / high | Source/license review before reuse; independent implementation or compliant licensing |
| Solo-developer operational overload | Medium / high | Managed services preferred, narrow scope, automated recovery, cap pilot volume |

### 20.1 Go/no-go checklist

**GO to engineering POCs:** G0 approved, test resources and budgets authorized, no actual customer data. This is the current recommendation. **GO to MLP development:** G1 demonstrates a lawful/supportable media route for its claimed scope, G2 selects a working voice stack, G3 confirms deployability and data model; relevant privacy and distribution conditions identified. The 2026-12-05 M20 architecture decision authorizes only its debug-only supervised call-control probe; it does not authorize normal product or public dispatch. **GO to commercial pilot:** G4 passes all P0, security and LEG gates for pilot; at least 3 credible paid commitments; no unauthorized dialing. **GO to scale:** G5 shows retained paying merchants, positive ROI, target margin credible, task quality and failure/recovery acceptable; G6 approved. **PIVOT:** replace WSS with SFU; replace Cloudflare-only with hybrid; narrow use case if economics/quality require it. **NO-GO:** there is no authorized media route for conversational calls, critical privacy/operator restrictions remain unresolved, false confirmations are unacceptable, or no plausible profitable and valuable customer workflow exists.

### 20.2 Definition of done for every coding-agent task

1. Requirement or experiment ID linked to task; dependency gates satisfied.
2. Small documented implementation, reviewed architecture boundaries and pinned dependencies; secrets and personal data excluded.
3. Appropriate unit/contract/integration tests pass and evidence is saved; physical/deployed checks labeled accurately.
4. Failure states, authorization, accessibility and observability addressed as applicable.
5. Relevant docs, ADR, runbook and requirement traceability updated; known blockers explicitly reported.
6. No new unresolved critical security/legal issue; no unauthorized actions; owner approval for high-cost or production steps.

### 20.3 First instruction to the coding agent

> Read this PRD in full. Start only with D-01 through D-04. Create a dependency-aware implementation plan for the experimental phase, not the commercial application. Inspect current official docs and actual reference source before writing code. Then implement independently runnable V0–V6 prototypes with identical synthetic COD tool contracts and benchmark instrumentation; run V7 only when justified. Prepare the Shizuku T0 media-capability test without circumventing Android security, and run physical tests only with explicit authorization and the available device. The founder's 2026-12-05 decision separately approves a debug-only supervised M20 TelecomManager/ROLE_DIALER call-control probe; it does not authorize normal product/public dispatch, AI, or media. Use isolated Cloudflare staging resources, pinned versions, bounded costs and reproducible fixtures. Report every result (PASS/FAIL/BLOCKED/NOT_RUN) with raw evidence, p50/p95, quality, interruption handling, recovery, provider/runtime limits, actual or clearly estimated costs, and a recommended transport/orchestration ADR. Do not create the full dashboard, production database, agent builder or mobile onboarding yet. Do not select a winner from documentation alone or claim tests you have not executed. Ask the product owner to approve the ADR before proceeding to production implementation. If Shizuku fails its media gate, record no-go for media-dependent cellular conversations; do not infer a call-control or media capability beyond the separately approved M20 scope.

## 21. Evidence and reference links

This PRD synthesizes the prior conversation and two research briefs/results supplied by the product owner, including the detailed Android feasibility report dated 25 November 2026 (`Pasted text(20261125-065447).txt`) and the initial LiveKit/Algeria research specification (`Pasted text(20261124-110654).txt`). The detailed Android report is evidence of its documented analysis, not an independently executed device test. The Cloudflare sources below establish candidate capabilities and constraints, not measured project outcomes. References R1–R10 and R15–R17 include sources retrieved or surfaced in the current verification pass; remaining links are starting points from prior discussion or official documentation to be rechecked by the coding agent. Some direct page fetches failed, but indexed official excerpts were available; inspect full current documentation, changelogs and exact code before implementation.

| Ref | Source and relevance |
|---|---|
| R1 | [Cloudflare Agents voice documentation](https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/) — `withVoice`, streaming and client protocol; verify current format and retention |
| R2 | [Cloudflare voice agent example](https://developers.cloudflare.com/agents/examples/voice-agent/) — direct WebSocket prototype |
| R3 | [Cloudflare AI audio pipelines](https://developers.cloudflare.com/realtime/sfu/examples/ai-audio/) — experimental STT/TTS example; public deployment requires auth and resource controls |
| R4 | [Realtime SFU WebSocket adapter](https://developers.cloudflare.com/realtime/sfu/features/media-transport-adapters/websocket-adapter/) — adapter directions and 48 kHz stereo PCM |
| R5 | [WebSocket adapter GA announcement, 30 Sep 2026](https://developers.cloudflare.com/changelog/post/2026-09-30-websocket-adapter-ga/) — GA adapter is not proof of production-ready sample app |
| R6 | [Pipecat on Workers announcement, 15 Oct 2026](https://developers.cloudflare.com/changelog/post/2026-10-15-phonellm-mini-workers-ai/) — documented Pipecat DO + SFU example; inspect linked code |
| R7 | [Python Workers](https://developers.cloudflare.com/workers/languages/python/) — runtime and tooling |
| R8 | [Durable Objects WebSockets](https://developers.cloudflare.com/durable-objects/best-practices/websockets/) — hibernation, lifecycle and outbound limitations |
| R9 | [Cloudflare Queues delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/) — at-least-once delivery, idempotency required |
| R10 | [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) — evaluate per-database and runtime limits |
| R11 | [Cloudflare Workflows](https://developers.cloudflare.com/workflows/) — durable business steps, not active media |
| R12 | [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/sfu/platform/pricing/) — verify current egress rates and billing |
| R13 | [LiveKit self-hosting](https://docs.livekit.io/home/self-hosting/) — reference/fallback media stack, verify networking |
| R14 | [LiveKit Android SDK](https://github.com/livekit/client-sdk-android) — native source/sink integration reference |
| R15 | [Android MediaRecorder.AudioSource](https://developer.android.com/reference/android/media/MediaRecorder.AudioSource) — protected call capture permission |
| R16 | [android-voice-sip-agent](https://github.com/sparkcyf/android-voice-sip-agent) — experimental reference, inspect license and source |
| R17 | [Upstream field report](https://github.com/sparkcyf/android-voice-sip-agent/issues/1) and [release notes](https://github.com/sparkcyf/android-voice-sip-agent/releases) — reported device-specific successes/failures, not independent proof |
| R18 | [Shizuku](https://github.com/RikkaApps/Shizuku) and [user documentation](https://shizuku.rikka.app/) — elevated service and support constraints; [Play listing](https://play.google.com/store/apps/details?id=moe.shizuku.privileged.api) does not establish approval of this use |
| R19 | [AOSP AudioManager source](https://android.googlesource.com/platform/frameworks/base/+/refs/heads/main/media/java/android/media/AudioManager.java) — inspect system call-audio APIs and protected permission; pin exact revision in ADR |
| R20 | [Google Play Developer policies](https://play.google/developer-content-policy/) — review sensitive permissions, user data, device/network abuse, foreground service and distribution |
| R21 | [ARPCE](https://www.arpce.dz/) — local telecommunications authorization and equipment rules |
| R22 | [ANPDP](https://anpdp.dz/) and [JORADP](https://www.joradp.dz/) — official personal data and legal publications; obtain applicable current texts/interpretation |
| R23 | [Nx documentation](https://nx.dev/) — workspace targets and module boundaries |
| R24 | [React Native native modules](https://reactnative.dev/docs/turbo-native-modules-introduction) — validate native Kotlin module approach |
| R25 | [Pipecat UI](https://ui.pipecat.ai/docs) — optional React UI components; verify view-only interfaces and license |
| R26 | [Cloudflare Workers limits](https://developers.cloudflare.com/workers/platform/limits/) — runtime budgets and deployment restrictions |
| R27 | [Cloudflare AI Gateway](https://developers.cloudflare.com/ai-gateway/) — verify supported streaming providers, pricing and logging |
| R28 | [Cloudflare Realtime SFU overview](https://developers.cloudflare.com/realtime/sfu/) — WebRTC endpoints and managed routing |
| R29 | [UNCTAD Algeria eTrade readiness assessment](https://unctad.org/publication/algeria-etrade-readiness-assessment) — market discovery starting point; verify exact statistics before citing |
| R30 | [Rassmi](https://rassmi.com/fr) — local order-confirmation service research lead; validate actual offering/pricing and merchant alternatives |
| R31 | [TanStack Start on Workers](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/) — Cloudflare Vite plugin and deployment |
| R32 | [Better Auth Drizzle adapter](https://better-auth.com/docs/adapters/drizzle) and [session management](https://better-auth.com/docs/concepts/session-management) — validate the adapted storage and session setup on Workers |

**Final decision:** Proceed with a bounded, evidence-driven POC program. The founder's 2026-11-29 Shizuku-only decision remains applicable to the separately gated M19/T0 media route and is superseded for M20 call control by the 2026-12-05 public TelecomManager + user-selected ROLE_DIALER/InCallService decision. Only the debug-only supervised call-control probe is currently authorized; normal product/public dispatch remains unauthorized. OPPO nonce propagation, per-Call disconnect, and 30/120-second enforcement remain unverified. If Shizuku media does not pass, media-dependent cellular conversations remain blocked. Aim for a Cloudflare-only backend where evidence and lawful operation permit it. Voice transport/provider candidates and their fallbacks remain separate from the Android call-control/media decisions. Invest in the MLP only when the technical, compliance and commercial gates justify it.
