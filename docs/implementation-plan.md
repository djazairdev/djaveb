# Djaveb implementation plan

## 1. First release and starting point

The first release is a working cash-on-delivery (COD) demo in private Cloudflare staging. It follows the intended production path for one workflow. The merchant signs in, pairs the Android app, enters a fabricated order, and requests confirmation. The paired OPPO places a controlled call to an authorized test endpoint over a verified media route. The voice agent processes the actual conversation in Darija or French, calls the order tools, and returns synthesized speech. The backend validates and persists the outcome, and the dashboard shows confirmation, cancellation, or a review item.

Use real services and physical hardware for staging acceptance. Scope the orders to synthetic data, the destination to an approved test endpoint, and the conversations to consenting testers. Use the same application interfaces and dispatch, policy, and persistence paths intended for production. The founder's target remains 250 paid clients before forming a company. The payment model and later pilot and release gates remain separate business decisions.

| Existing work | Starting point |
|---|---|
| D-01 and D-02 | Reuse the Nx/pnpm workspace, pinned toolchain, and discovery evidence. |
| D-03 and G0 | The existing approval covers the bounded D-04 offline harness scope through **2026-12-10 at 23:59 Africa/Algiers time**. The staging deployment, physical handset session, participant audio and cellular call need their applicable scope records before execution. |
| D-04 | Reuse the schemas, synthetic development cases and decision rules. The recorded smoke replayed 39/39 development cases. Its fixture lock is provisional and the ten benchmark speech clips are still blocked. Use actual approved speech for staged voice checks. |
| D-05 and D-06 | Android API boundaries and the reference project have been reviewed. Use the provided OPPO CPH2203 on Android 13 and plan around its two supplied SIM profiles. Shizuku readiness and digital receive, transmit and duplex still need observed results. |
| D-07 through D-17 | Reuse the individual plans. The benchmark report and accepted voice ADRs are absent. The demo uses provisional staging choices and contributes evidence for the formal PRD decisions. |

[PRD](AI-Voice-Platform-PRD.md) · [D-03 decision packet](compliance/d03-test-authorization.md) · [G0 approval](benchmark/g0-approval.md) · [D-04 harness](../experiments/benchmark-harness/README.md) · [D-06 device plan](benchmark/d06-implementation-plan.md)

## 2. Engineering decisions I can make

| Area | Decision for implementation |
|---|---|
| Scope and order | Build a staging slice from dashboard order entry through device dispatch, voice, and a persisted result. Build the authenticated Android cloud connection and the authorized cellular route in parallel. |
| Dashboard and deployment | Use TanStack Start, Tailwind and shadcn/ui for the dashboard. Adapt Founders Coffee's Cloudflare Vite configuration, Nx targets and Wrangler type generation. Use the Hono Worker API for dashboard and Android operations. Verify authenticated rendering and a dashboard-to-API request on deployed Workers in D-18. [Cloudflare TanStack Start guide](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/) |
| Authentication | Adapt Founders Coffee's Better Auth factory and Drizzle adapter, email code sign-in, TanStack Start cookie integration, organization membership and server-side permission checks in `libs/auth`. Map the checks to Djaveb's merchant roles and use Djaveb's own D1 auth schema, session secrets, trusted origins and mail configuration. Keep Android pairing on its own single-use enrollment flow with a device identity scoped to the tenant and device. |
| CI and deploy | Adapt Founders Coffee's pull request checks, Nx affected targets, migration compatibility checks, and staging deployment sequence. Use the pnpm lockfile for installs and caching. Add Ittro's separate, pull-request-safe Android build and merged-APK permission allowlist check, adapted to Djaveb's selected React Native build route and pinned toolchain. Android PR builds must use no release credentials or release signing key. Use Djaveb's own Workers, D1 bindings, environments, and secrets. Smoke test the deployed sign-in and order flow. |
| Shared contracts | Reuse the JSON Schemas and `get_order` / `submit_decision` input and output contracts. Staged tool handlers read scoped records from D1 and validate proposed decisions before writing. The D-04 harness remains useful for local contract checks. |
| Mobile frameworks | Use the PRD's React Native + TypeScript for UI and Kotlin/Gradle for Android service and audio. Evaluate Bare React Native first for direct Gradle and manifest control. Choose it if a reproducible local build and typed Kotlin bridge work with the pinned workspace; try a local Expo development build if that path fits better. Ittro provides a working example of a Kotlin local Expo module if that route is selected, but does not settle this choice. Record the result for ADR-008. [React Native build guide](https://reactnative.dev/docs/getting-started-without-a-framework) · [Expo custom native code](https://docs.expo.dev/workflow/customizing/) |
| Mobile boundaries | Keep UI, the Kotlin service and audio adapters separate. Pass status and commands through the typed bridge. Handle PCM buffers, cancellation and cleanup natively. Keep the Shizuku candidate under T0 research until an authorized route and device evidence support integration. |
| Media and voice | After D-09, deploy **D-10 / V1 — Cloudflare Agents over authenticated WebSocket (WSS)** first. Use real speech recognition, model and speech synthesis requests. Start with approved Workers AI models where language and streaming behavior fit. Pin the combination after measuring Darija/French on the actual route. Check native framing, tool hooks, persistence defaults, interruption and cleanup. Evaluate D-11 / V2 if the Agents path hits a blocker. [Cloudflare Agents voice documentation](https://developers.cloudflare.com/agents/agent-class/communication-channels/voice/) |
| Device coordination and storage | Use a staged Durable Object for device presence and exclusive leases, Cloudflare Queues and reconciliation for dispatch, and staged D1/Drizzle for order, attempt and result data. Use separate staging bindings, secrets and resource names. [Cloudflare Durable Object environments](https://developers.cloudflare.com/durable-objects/reference/environments/) |
| Data and evidence | Store the validated outcome, state transitions and redacted technical metrics. Verify the deployed agent's persistence and logging controls against the approved data scope. Keep credentials, raw audio, transcripts and real phone numbers out of Git and ordinary run logs. |
| Product behavior | Carry forward COD, AR/FR with Arabic RTL, `Africa/Algiers` scheduling, explicit confirmation or cancellation, review for ambiguous results, and visible stop/offline states. Design for one active physical call per approved line. Treat a missed or ambiguous dial acknowledgment as a reconciliation case. |
| Verification and versioning | Reuse Nx and pin compatible dependencies. Link implementation slices to PRD requirements and label evidence by environment. Follow the repository's architect, independent reviewer, and verifier protocol for nontrivial implementation. Use the benchmark role before choosing an architecture that depends on empirical evidence. |

### Founders Coffee reference files

Use the following sources from the Founders Coffee checkout at `4b3613c9` as implementation references.

| Source | Adaptation |
|---|---|
| `apps/dashboard/vite.config.ts` and `apps/dashboard/project.json` | Use the Cloudflare SSR environment and TanStack, Tailwind and React plugins. Adapt route generation, type checking, binding type generation and the staging deploy target to Djaveb's workspace. |
| `libs/auth/src/auth.ts`, `middleware.ts`, and `organisations.ts` | Reuse the auth setup and relevant tests with Djaveb's schema, merchant role definitions and session configuration. Preserve hashed codes, expiry and send limits. Use an approved test mailbox and staging mail provider for live sign-in verification. |
| `.github/workflows/ci.yml` and `.github/workflows/deploy.yml` | Reuse the workflow structure. Implement pnpm installs and Nx targets available in Djaveb, adapt migration and rollback checks to its database, and replace the source project's smoke scenarios with Djaveb's signed-in order workflow. |

### Ittro Android reference project

Use `/Users/workstation/ittro-project` as a local reference for Android CI and, conditionally, Expo native-module packaging. Reuse the patterns and adapt implementation details to this workspace; do not copy its application behavior as Djaveb functionality.

| Source | Reuse and adaptation |
|---|---|
| `.github/workflows/ci.yml` | Keep JavaScript/workspace checks separate from Android APK assembly. Run Android PR checks without release credentials, including for forked pull requests. Adapt permissions and pinned action versions to Djaveb's policy. |
| `.github/actions/apk/action.yml` | Use as a template for a repeatable Android build job and artifact path. Pin the compatible JDK, Android SDK, NDK, build tools and Gradle versions for Djaveb; install from the pnpm lockfile and invoke the selected Nx/mobile target. The Expo prebuild command and Ittro's SDK versions are not portable defaults. |
| APK permission check in `.github/actions/apk/action.yml` | Inspect the merged permissions in Djaveb's built APK and fail when any permission is outside Djaveb's reviewed allowlist. Derive that list from the approved Djaveb manifest and actual dependencies; do not copy Ittro's permissions. |
| `modules/ittro-sensors/` | Reference its Kotlin local Expo module scaffolding only if ADR-008 selects Expo development builds. This scaffolding is not a direct drop-in for bare React Native. |
| `LICENSE` | The checkout is MIT-licensed. If first-party code is copied, preserve its copyright and license notice and record the source. Adapting workflow ideas does not require copying its app code. |

Ittro's audio module uses the ordinary microphone input and has no Shizuku integration. It provides no evidence for cellular-call audio capture, digital transmit/receive, or duplex on Djaveb's target phone. Keep Djaveb's PCM processing native as already planned. Ittro's APK job compiles Kotlin as part of assembly but skips Android lint and does not run Kotlin unit or instrumentation tests; Djaveb's acceptance pipeline must run the native lint and test checks configured for its own Android code.

## 3. First build and acceptance

Prepare the staging resources as reviewable configuration and build the Android APK. Record the applicable deployment and device scopes before provisioning cloud resources or exercising the handset. Each acceptance run uses the deployed components and confirms the path exercised.

| Task | Work | Acceptance |
|---|---|---|
| 1. Prepare the staging deployment | Adapt Founders Coffee's CI and staging deploy sequence. Define the private Workers, D1, Durable Object, Queue and inference bindings, migrations and teardown. | After scope approval, deploy to the named Cloudflare account through the Djaveb workflow and verify the staged bindings and service versions. |
| 2. Build the merchant dashboard and API | Build the TanStack Start dashboard and Hono API. Adapt Better Auth for email code sign-in and the staging tenant. Add fabricated order entry, device status and outcome/review screens. | A real email code signs in the test user. Refreshing a protected route preserves the session. The user creates an order through the deployed dashboard, reads it back from D1, and loses access after revocation. A separate test tenant is denied access. |
| 3. Build and pair the Android app | Produce a bundled React Native/Kotlin APK using the route selected by ADR-008. Add PR CI that builds that artifact without release credentials or a release signing key, checks merged permissions against Djaveb's reviewed allowlist, and runs configured native lint/unit checks. Implement short-lived single-use pairing, device status and stop controls. | The CI build is reproducible on the same route used for local device builds, has no unapproved permissions, and passes the configured native checks. After device scope approval, the actual OPPO pairs with staging, sends heartbeats, and shows blocked/offline after loss of service. Replayed pairing fails against staging. |
| 4. Exercise real dispatch | Add one-attempt scheduling, an exclusive device lease and state reconciliation. Bind commands to the enrolled device and exact attempt. | Staging Queues delivers a real job and the phone acknowledges it. A repeated delivery or offline/paused device cannot start a second attempt. Before call approval, exercise only the authorized no-call path. |
| 5. Verify the voice path | Complete the applicable D-09 baseline and connect the physical phone's native audio client to staged V1. Use authorized test audio to exercise real speech recognition, model and synthesis. Connect the staged order tools and verify persistence controls. | Audio travels from the phone to staging and synthesized audio returns to the phone. A real voice session produces a validated tool response. Record this as an Android-to-cloud result with the audio source identified. |
| 6. Verify the cellular media route | Keep the Shizuku investigation scoped to the OPPO and named SIM profile. After the route and exact test are authorized, verify digital receive and transmit separately, then simultaneous duplex with an authorized far-end test endpoint. | Redacted evidence identifies the build, route, SIM profile, far-end observations and duplex result. If the route stays blocked, record it and evaluate the authorized D-07 fallback. |
| 7. Run the complete COD flow | From the dashboard, request confirmation for a new test order. Have the Android app call the authorized endpoint. Route speech to Cloudflare, validate and commit the resulting decision, and read it back in the dashboard. | Verify explicit confirmation, explicit cancellation, and an ambiguous response routed to review. Correlate a real carrier attempt, native media, provider/tool traces, the D1 result and the dashboard update by attempt ID. |
| 8. Run recovery and repeatability checks | Exercise interruption, opt-out or wrong-recipient handling, device disconnect during an approved attempt, and stop. Rerun the staged checks from the documented deployment. | Old audio stops, ambiguous attempts are reconciled, redelivery causes no extra call, and restart preserves the recorded result. Capture build and deployment versions, outcomes, timing and metered usage in redacted evidence. |

The first milestone passes when the dashboard, deployed Cloudflare services, actual Android device and authorized two-way cellular test call complete one correlated workflow. If the cellular route remains blocked, show the observed Android-to-cloud result and leave the full-demo acceptance pending. Local tests and deterministic fixtures support development. Staging acceptance uses the real dependency at every step it claims to verify.

Keep the app and service code in the Nx projects under `apps/mobile`, `apps/dashboard`, `apps/api`, `apps/device-gateway`, `apps/call-jobs` and `apps/voice-agent` as those responsibilities are added. Put deployment configuration in `infrastructure/cloudflare` and isolated T0 and V0/V1 experiments under `experiments`. Separate staging and production through configuration and data, with a dedicated staging call allowlist and spend limits.

## 4. Roadmap from prototype to product

| Phase | Work | Exit evidence and dependencies |
|---|---|---|
| A. Staging demo · D-01–05, D-09–10 and targeted D-18–20 checks | Build and verify the staged flow above. Use the D-09 baseline for media setup. Run staging voice and device integration in parallel with the authorized route investigation. | Real Android-to-cloud integration evidence. Full demo acceptance also requires the authorized cellular call in phase B. |
| B. Device and route · D-06–08 / G1 | After device authorization, start with the no-call readiness check on the OPPO. If a supported route and exact call scope are approved, test digital receive, transmit, and duplex independently and record results per tested SIM. Evaluate one authorized SIP/PBX, gateway, or accessory route for fallback or pivot. | ADR-001 records an authorized route, pivot, or unresolved blocker. One handset helps validate the prototype. Broader G1 SKU coverage, sequential calls, and soak remain PRD requirements for their stated scope. |
| C. Voice candidates · D-10–17 / G2 | After V0, run V1 first when the exact cloud scope is approved. Continue the PRD's V2–V6 comparisons, with V7 conditional. Use authorized spoken fixtures, common tools, interruption/recovery and cost measurements. Follow D-16's screening, independent Darija/French review, holdout, impairment, concurrency, and scoring requirements. | D-17's ADR-002 and ADR-003 record an eligible primary and tested fallback after D-16 evidence and owner approval. The voice track can use synthetic inputs and proceed independently of G1. |
| D. Infrastructure · D-18–21 / G3 | Test dashboard deployment and storage first. Then prove device leases, queue/outbox replay safety, auth/tenant isolation, provider data paths, consumption limits, and teardown. Select hosting and persistence with observed evidence. | Approved service map and architecture ADRs, including account and data constraints. G1, G2, and G3 are prerequisites for the production-intended product slice. |
| E. Product foundation · D-22–26 | Implement domain contracts and migrations; tenant/auth/role boundaries; device pairing, readiness and stop; safe queue/scheduling; manual/CSV ingestion and the first validated store connector. | Cross-tenant access and replay are denied, stop survives disconnects, and order updates or duplicate events cannot cause duplicate dialing. Production dialing remains gated. |
| F. Merchant workflow · D-27–32 | Extend the staged slice with the selected media/voice pair, first validated connector, sync, usage and budgets, mobile onboarding and diagnostics, accessible AR/FR dashboard, and isolated playground. | The complete staging journey runs using the eligible dependencies and shows a saved review item or synchronized outcome. The playground cannot dial or mutate production orders. Recovery, localization, and privacy controls have evidence. |
| G. Demand, pilot, and release · D-33–36 / G4–G6 | Prepare merchant discovery and pilot criteria in parallel. Run interviews or collect commitments only within the approved scope. Before a pilot, complete security, load, accessibility, restore and distribution checks, and applicable PRD reviews. Measure correct decisions, merchant ROI, retention, costs and complaints in an approved pilot before scaling. | Explicit G4 pilot, G5 expansion, and G6 release decisions with evidence. The founder's 250-client target is tracked separately from PRD readiness. |

[PRD roadmap and ADR register](AI-Voice-Platform-PRD.md#19-roadmap-and-implementation-backlog) · [D-09](benchmark/d09-implementation-plan.md) · [D-16](benchmark/d16-implementation-plan.md) · [D-17](benchmark/d17-implementation-plan.md)

### D-18 through D-36 delivery checklist

Use the detailed [D-02 through D-17 plans](benchmark/) for the discovery and benchmark tasks. Size the later tickets below into implementation slices as their dependencies clear.

| Ticket | Dependencies | Deliverable and check |
|---|---|---|
| D-18 | D-01, D-02 | Deploy TanStack Start and a minimal Hono endpoint to authorized staging. Verify server rendering, the session cookie and a dashboard-to-Hono-to-D1 request. Exercise tenant queries, atomic writes, migrations and restore. |
| D-19 | D-04, D-18 | Build a test device coordinator and queue/outbox loop. Reconnect after eviction, reject stale leases, and prove duplicate or reordered jobs cannot authorize a second dial. |
| D-20 | D-17, D-18 | Verify the adapted Better Auth sign-in, cookie attributes, session revocation, tenant isolation, and role enforcement on Workers. Verify expiry and replay rejection for separate device enrollment. Document provider data paths and spending controls. Evaluate optional UI only if an existing component meets the requirement. |
| D-21 | D-17–20 | Record selected production services, approvals, limits, storage choices, and staging/rollback procedures. Complete the G3 review. |
| D-22 | D-08, D-21 | Define domain contracts, state transitions, policy and storage migrations. Exercise invalid transitions and ambiguous attempt states. |
| D-23 | D-22 | Implement tenants, roles, revocation, approvals, and organization pause. Verify tenant isolation and policy enforcement at the server. |
| D-24 | D-08, D-22–23 | Integrate the selected device adapter, single-use pairing, ready/blocked status and local stop. Verify the accepted device setup, reboots and service loss. |
| D-25 | D-19, D-22–24 | Connect scheduling, leases/fencing, queues and reconciliation. Exercise duplicate events, crashes, stop while offline, and ambiguous acknowledgments. |
| D-26 | D-22–23 | Implement manual and CSV intake plus the validated store connector. Exercise destination/field validation, deduplication, webhook authentication and version conflicts. |
| D-27 | D-17, D-22, D-24–26 | Integrate selected transport and orchestration with scoped COD tools. Check interruption, timeout, safe review, and performance on the approved holdout/test flow. |
| D-28 | D-25–27 | Persist terminal outcomes, create review items, sync decisions and append usage events. Verify recovery without losing or double-applying an outcome. |
| D-29 | D-23–28 | Deliver dashboard journeys for operations, orders, devices, outcomes, exceptions and settings. Verify AR/FR layout, keyboard use and role checks. |
| D-30 | D-24, D-27 | Deliver native onboarding, localized diagnostics and recovery. Measure time to first successful setup and verify stop and blocked states on approved devices. |
| D-31 | D-28–30 | Add denominator-defined analytics, budget enforcement, authorized export/delete and operator controls. Verify cost reconciliation, audit records and global stop. |
| D-32 | D-27, D-29 | Deliver isolated playground and versioned agent configuration. Verify replay against locked regression cases and deny live mutation or dialing from preview. |
| D-33 | D-24–32 | Run the required security, accessibility, load, failure, restore and distribution checks. Record P0 evidence and obtain the G4 pilot decision. |
| D-34 | D-03; parallel | Prepare merchant interviews, baseline measurement, and willingness-to-pay criteria. The PRD targets at least 20 qualified interviews, measured workflows, and 3–5 design partners once the corresponding activity is authorized. |
| D-35 | D-33–34 | Run the approved controlled pilot and compare task outcomes, cost, ROI, retention and complaints against the merchant baseline. Record the G5 decision. |
| D-36 | D-35 | Verify capacity, canary, rollback, support readiness and approved distribution. Record the G6 decision before public release. |

## 5. Decisions that need the founder

The founder has selected a real Cloudflare and Android demo. Use that direction when preparing the implementation and bring the execution decisions below when they are ready to review.

| When | Founder decision | What engineering brings for review |
|---|---|---|
| Before deploying and making real provider requests | Confirm the staging account/project and approve the exact services, data scope and hard spending cap. | Reviewable deployment, data flow, named model IDs, processor/region and retention settings, request/duration/concurrency limits, rollback/teardown and cost estimate. |
| Before phone installation, live test audio or a test call | Approve the exact handset and build scope. Approve live test audio and the controlled cellular call for their stated participants, route and limits as ready. | Built APK, permissions, test procedure, evidence and stop conditions. For calls, bring the documented supported route, SIM and destination scope, applicable operator and participant approvals, and numeric call/duration/spend limits. |
| Before accepting permanent architecture | Approve, request a targeted rerun, or reject proposed production ADRs for the telephony route, transport/orchestration and fallback, provider, and infrastructure. Review mobile packaging or other ADRs at the applicable gate. | Recommendation, tested alternatives, limits, evidence and costs. Routine build tools, adapter details, and library choices are engineering work. |
| Before collecting business feedback or offering a paid commitment | Decide the first offer and what counts toward 250 paid clients. Choose the first storefront integration and initial pricing after discovery. Approve the feedback/commitment scope before collecting it. | Merchant discovery evidence and a proposed metric with separate categories for demo interest, commitments, and actual payments. Bring qualified Legal/Finance review of the pre-incorporation offer before accepting funds or paid commitments. |
| Before a live pilot or public release | Approve the actual customers, contact purpose, deployment/distribution route, and go/no-go at the applicable PRD gate. | Pilot plan, operational limits, evidence from security/recovery and merchant tests, and written operator, legal, privacy, licensing and distribution reviews as applicable. |

Record the applicable staging and device decisions in the authorization matrix before executing the new demo. [D-03 authorization matrix](compliance/d03-test-authorization.md#5-test-authorization-matrix)
