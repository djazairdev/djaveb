# W06 real-call readiness

**Recorded:** 2026-11-29; scope clarified 2026-11-30
**State:** W06 staging workflow and the S02 Shizuku identity diagnostic are implemented and locally verified. Live staging dispatch is blocked until the Task 2 baseline exists and its DNS/API health checks pass; handset verification, provider activity, and calls remain pending.

## Founder direction

The founder selected Android Shizuku as the only call/media access route for this product test, with no SIP, PBX, gateway, accessory, or other fallback. Cloudflare staging is the selected environment for run-API work. On 2026-11-29, the founder authorized preparation and deployment of the run-API slice to the existing staging Workers and D1, using synthetic data only. Engineering is constraining this scope to at most three deployment attempts and no more than 25 synthetic API requests total across all acceptance passes and attempts, with concurrency one. These numeric staging caps are implementation limits, not numbers selected by the founder. The scope excludes new Cloudflare services, dependencies, provider inference, device changes, calls, customer data, production activity, and charges beyond the existing Cloudflare plan. Stop if more resources or additional paid usage would be required.

Use deployed staging for live integration acceptance of the run API; retain Miniflare for isolated D1 behavior and failure checks required by the repository. This staging decision does not extend G0's offline-demo approval or Task 2's separate scope.

This decision does not broaden G0's offline demo or the Task 2 staging scope. It is a separate, bounded authorization for run-API engineering on existing staging resources. Task 2 still covers only its documented dashboard/API, D1 synthetic-data, and OTP scope. The Task 2 baseline and an earlier W06 API deployment both completed successfully on 2026-11-30 at commit `a394c2858c0df9651b609ca7fda71e6459133d34`. That deployment predates the current A01–A08 changes; migrations 0005–0007 and the current quota APIs have not yet been deployed. The current tree has protected run and quota management APIs, but call creation remains denied and there is no call-capable provider executor.

**Implementation boundary:** A08 remains blocked as a run API until A07 supplies real destination authorization/quotas, W06 has a working Shizuku executor, and W11 supplies persistence/recovery. A route that always returns “unavailable” or stores a run that cannot execute would be a stub/dead path. The existing workflow catalog already reports unavailable capabilities. The authorized staging scope can verify the current health/catalog API and later accept the complete run API; it does not justify a fictitious run.

## Current evidence

- The S02 identity diagnostic now runs only after an explicit tap. It binds a Shizuku UserService, accepts shell UID 2000 only, and removes the service using Shizuku's reserved destroy transaction. The app opts out of ShizukuProvider's automatic Sui initialization before provider startup. Automated mobile checks and Android debug assembly passed; the independent source audit found no remaining critical/high defect. No Android device is currently attached to ADB, so actual UserService binding, destroy dispatch, and cleanup remain unverified.
- This diagnostic establishes neither call-audio access nor call capability. It does not dial, capture, or inject media. The existing M06 evidence therefore proves only the emulator's negative path, not Shizuku feasibility on the handset.
- The existing M18 capability report says call-audio compatibility is unknown and live routing is unavailable. W06 defines result contracts but supplies no production provider executor.
- The W06-specific manual workflow is implemented and locally verified. It first checks the Task 2 protected API baseline, then applies the API D1 migrations, deploys only the API Worker, and checks protected health/catalog behavior within the W06 attempt and request caps. Both workflows use the single protected GitHub `staging` environment; W06's cap counts only its own started deployment jobs, separately from Task 2. GitHub settings were read in Firefox on 2026-11-30: all six required secret names and four variables are present, the environment is restricted to `main`, and `@AmineYagoub` is a required reviewer with administrator bypass disabled. Secret values were not read. The Task 2 baseline deployment succeeded at 15:28 UTC on 2026-11-30. One W06 deployment then succeeded at 15:31 UTC on the same commit; it applied the migrations present in that commit, deployed the API Worker, and passed its protected API smoke. This used one of three W06 deployment attempts and eight of the 25 synthetic API requests. The current A01–A08 changes are not deployed. A manual `curl` before the baseline deployment failed DNS resolution; the later protected workflow checks succeeded. Do not make manual staging probes outside the workflow.
- The Task 2 allowance of up to three deployment attempts remains scoped to that task. The founder's 2026-11-29 run-API authorization separately allows at most three attempts for the bounded synthetic-only staging slice described above; it does not authorize voice-provider work.

## Required physical-device evidence

Before considering the Shizuku route feasible, test the approved physical handset and each specifically approved SIM profile. Record separate digital evidence for cellular receive (RX), transmit (TX), simultaneous full duplex, call start and stop, and lifecycle/recovery. Lifecycle coverage must include Shizuku service loss/restart, permission revocation, foreground/background transitions, reboot, SIM selection/change, and network transition. Speaker playback or microphone pickup is not evidence of cellular PCM access. A failure means no-go for this route; there is no fallback route under the founder's decision.

The official [Shizuku setup guide](https://shizuku.rikka.app/guide/setup/) and [Shizuku API repository](https://github.com/RikkaApps/Shizuku-API) are technical references only. They do not prove support on the intended device, authorize access, or establish legal, carrier, distribution, or privacy approval.

## Missing activity-specific test form

The run-API staging row below is already authorized within its stated limits. Complete the call-specific fields and obtain applicable approvals before any physical-device test, provider request, or call. Keep phone numbers, credentials, consent records, and other restricted evidence outside Git.

| Required field | Value to provide |
|---|---|
| Handset | Exact make/model/SKU, OS/build/security patch, app build, Shizuku/API versions, and physical-device owner: **TBD** |
| SIM profile(s) | Exact slot and carrier profile(s), selected profile for each run, line owner, VoLTE state, and written carrier/line authorization: **TBD**. Do not write phone numbers here. |
| Controlled destination and participant | Destination owner/control evidence, consenting adult participant, approved call purpose/script, consent and stop procedure. Store the number and signed consent only in an approved restricted location: **TBD** |
| Call limits | Founder-selected: one dial attempt per organization per manual reset; 120-second hard call-duration target; one globally active call; no automatic retries; destination allowlist owner-editable; allowed call window 07:00–18:00 Africa/Algiers. These settings do not authorize a call or prove that the native executor can enforce the duration/window. |
| Carrier and total spend | Founder-selected cumulative ceiling: 1,000 DZD across provider/platform and SIM/carrier charges, with manual reset. The actual tariff, maximum charge per attempt, monitoring evidence and enforcement path are **TBD**; therefore the API cannot guarantee this total-cost ceiling and call authorization remains disabled. |
| Provider experiment | Exact provider/service/model/region and route, request count cap, expected and maximum cost in DZD, provider terms/data path, and approval reference: **TBD**. No request is currently authorized. |
| Data and evidence | Whether audio/transcripts are created; exact metadata/metrics; retention and deletion periods; access custodian; restricted evidence URI; redaction and incident/withdrawal process: **TBD** |
| Cloudflare run API | **Authorized** on the existing staging Workers and D1, synthetic data only, with the limits above. Implement the authenticated route, D1 migration, authorization, and logging controls; verify the exact remote route and migration before acceptance. No provider, call, customer-data, or new-service activity is included. |
| Run-API staging approval | Founder authorization recorded in this document and D-03; limited to the existing staging Workers/D1, synthetic data, engineering cap of 3 deploy attempts and 25 API requests total across all passes/attempts at concurrency 1, no new services/dependencies or incremental paid usage. |
| Physical test and call approvals | Named Product, Legal, Privacy, Telecom, Mobile/Compliance, line-owner/carrier, and Cloudflare/domain-owner reviews as applicable; exact scope, numeric caps, date, expiry, and evidence references: **TBD** |

Until the call-specific form fields are complete and the applicable reviewers approve that exact scope, physical tests, provider requests, calls, and call-related spend remain **0**. The separately authorized synthetic run-API staging deployment may proceed within the limits above once the baseline and protected environment gates pass. No physical device change, provider request, staging deployment, or call has been made under this decision.

## Traceability

- [D-03 test authorization packet](d03-test-authorization.md): product direction and activity matrix; G0/Task 2 approval scopes remain unchanged.
- [Task 2 staging authorization](task2-staging-authorization.md): existing separate limited scope.
- [D-06 plan](../benchmark/d06-implementation-plan.md): single-handset T0 preparation; physical test requires activity-specific approval.
- [M06 emulator evidence](../demo/evidence/M06-emulator-2026-11-28.md): emulator-only Shizuku negative path.
- [M18/W06 progress](../demo/progress.md): current capability and provider-executor limitations.
