# D-04 local synthetic benchmark harness

**Status:** G0 is approved for the exact offline synthetic development scope through 2026-12-10. On 2026-11-26, the complete development smoke covered 39/39 fixtures and the incomplete smoke covered 3/39 with 36 exact missing keys; both recorded zero external calls, provider requests, deployments, and spend. Local compute remains unmetered. D-04 task 6 spoken clips remain **BLOCKED** pending a rights-cleared local source and empirical language/reproducibility checks.

## D-04 task traceability

| Task | Status | Evidence / remaining work |
|---|---|---|
| 1. Experiment setup | `IMPLEMENTED` | Nx projects `experiment-fixtures` and `benchmark-harness`; this README records the local-only D-03 boundary. |
| 2. Fixture and outcome schemas | `IMPLEMENTED` | Strict versioned JSON Schemas plus executable validators and rejection tests. |
| 3. Shared test tools | `IMPLEMENTED` | Pure `get_order` and `submit_decision`; negative tests prove mismatch/unknown input fails closed and no order mutation occurs. |
| 4. Routine COD scenarios | `IMPLEMENTED` | 30 deterministic confirmation, correction, cancellation, address-clarification, and Darija/French-switching scripts. |
| 5. Safety/failure scenarios | `IMPLEMENTED` | 40 deterministic ambiguity, wrong-recipient, opt-out, voicemail, silence, interruption, noise, and prompt-injection cases. |
| 6. Signal and speech fixtures | `PARTIALLY IMPLEMENTED` | Deterministic signal, silence, seeded-noise, and timing WAVs have manifests and hashes. Ten spoken Darija/French clips are `BLOCKED` pending a cleared source license plus empirical reproduction and intelligibility results. |
| 7. Corpus lock | `PROVISIONAL` | Stable development/holdout split and integrity hashes verify; final freeze waits for completion of task 6 speech. |
| 8. Metrics and run artifacts | `IMPLEMENTED; spoken privacy gate UNVERIFIED without approved evidence` | Rows include the PRD §5.4 benchmark fields, repeat indices, versioned coverage plans, exact missing fixture/repeat keys, and manifest-matched candidate/provider/transport/network metadata. Screening minimums are enforced; finalist coverage remains unavailable until the holdout corpus reaches 60 fixtures. Spoken disclosure has a bounded evidence annotation; absent authorized evidence remains `null`, never an inferred pass. |
| 9. Local smoke check | `VERIFIED` | Complete development fixture-contract replay: 39/39 rows, no missing keys. Incomplete replay: 3/39 rows, with 36 exact missing fixture/repeat keys. Both run manifests record the approved development scope and zero external activity; artifacts are under ignored `run-artifacts/{smoke-development,incomplete-smoke-development}/`. This is not a candidate quality benchmark. |
| 10. G0 decision | `APPROVED` | [G0 record](../../docs/benchmark/g0-approval.md) authorizes development-only local harness execution through 2026-12-10, with caps of 5 observers, 3 demos, and 20 minutes per demo. |

## Scope and safety boundary

The harness accepts only versioned synthetic fixture records. It makes no network requests, provider calls, deployments, real calls, audio recordings, or order writes. `get_order` returns a frozen copy of a synthetic order. `submit_decision` validates and reports a proposed simulated result with `persisted: false`; it cannot mutate the fixture store.

The current [G0 record](../../docs/benchmark/g0-approval.md) authorizes development-only local synthetic harness runs until its expiry. The gate remains fail-closed outside that scope. Holdout use, participant interaction or audio, physical devices, provider requests, calls, staging, and spend need separate written approvals; this G0 does not authorize them.

The approved boundary is an offline, non-interactive synthetic validation demo. It has no microphone, participant input, data collection, external provider, staging deployment, calls, or external spend. Caps are 5 observers per demo, 3 demos total, and 20 minutes per demo. Local compute has not been metered.

The run manifest keeps `approvalEvidence` metadata separate from observed `usage`. A reference, activity/split scope, permitted routes and providers, active time window, and caps recorded in a manifest are evidence fields; the manifest itself does not grant permission. Artifact validation accepts nonzero future synthetic usage only when separately documented activity-specific approval evidence exists and the observed route/provider usage and costs fit those caps. Both provider requests and external calls require a recorded route identifier that matches the permitted routes. This validator does not execute any provider, network, call, or deployment path. The only runner is the offline fixture-contract runner, which calls `assertCanRunG0` before selecting fixtures or writing artifacts. The current G0 authorizes only development-only local synthetic runs; the holdout and all external activity remain unauthorized.

## Layout and safe checks

- Fixtures and JSON Schemas: `../fixtures/`.
- Pure order tools: `src/tools.mjs`.
- Run/metric/cost validation and redacted exports: `src/artifacts.mjs`.
- G0 fail-closed gate: `src/approval.mjs`.
- Gated fixture-only smoke runner: `src/runner.mjs` and `src/cli.mjs`.
- Unit/contract tests: `test/`.

From the repository root, safe checks do not execute a harness run:

```sh
pnpm exec nx run benchmark-harness:test
pnpm exec nx run benchmark-harness:verify
```

The approved development commands are:

```sh
pnpm exec nx run benchmark-harness:smoke
pnpm exec nx run benchmark-harness:smoke-incomplete
```

The development command writes a local synthetic fixture-contract bundle. The incomplete command writes a deliberately partial development bundle to prove incomplete-run reporting. The replay calls `get_order` and `submit_decision` and checks expected dispositions/field sets, but it does not evaluate an AI candidate; its contract rows never count as candidate quality or latency. The G0 gate is checked before fixture selection or artifact creation.

Holdout remains unauthorized under the current G0 record. The holdout target also requires the explicit CLI flag and `holdoutAuthorized: true` in a separate approved record; do not run it under the current scope.

## Shared tool contracts

`get_order({orderId})` returns `{ok:true, order}` for a valid synthetic ID or a bounded error (`INVALID_INPUT`, `ORDER_NOT_FOUND`). The returned object is deeply frozen and includes no name, phone, or real order detail.

`submit_decision({schemaVersion:1, orderId, disposition, ...})` supports `confirm`, `correct`, `cancel`, `clarify`, `abstain`, and `safe_end`. Confirmation requires an explicit confirmation and an exact match of all six critical fields. Cancellation also requires explicit confirmation. Correction returns proposed field names only and does not update the order. Clarification/abstention require a reason. Every result is simulated and `persisted: false`; malformed, unknown, mismatched, ambiguous, or incomplete input fails closed.

## Corpus and holdout procedure

The provisional `0.3.0-provisional` corpus has 12 fabricated orders and 70 materially distinct scripted scenarios (30 routine, 40 safety/failure). Each scenario has a stable `familyId`. The verified locked split contains 39 development and 31 holdout fixtures; complete families remain in one split and both splits retain every scenario category. Only development is the harness default. Orders, scenarios, audio manifest, split, lock, and run manifest must all carry the same corpus version. Fixture locks hash canonical records and every WAV asset. Hashes detect changes; they do not provide access control or prove approval.

For an intentional fixture edit, review the diff, update `CORPUS_VERSION` and the provisional label in the fixture source, regenerate the authoring files/assets, then run `pnpm exec nx run experiment-fixtures:lock` and `pnpm exec nx run benchmark-harness:verify`. Do not tune against holdout. A release freeze is **not complete** until speech fixtures are resolved and the full corpus has a reviewed version/hash.

## Audio fixture status

The local generator creates 16 kHz mono signed 16-bit PCM WAV files for a 440 Hz signal, silence, seeded noise, and known timing markers. They are technical signal fixtures, not speech. D-04 task 6’s 10 spoken Darija/French clips (confirmation, abstention, and interruption) remain blocked: no license-cleared local TTS candidate is installed, Apple system voices are not used for shared repository output, and eSpeak/Piper candidates need individual license review plus a reproducible Darija/French intelligibility check. Do not substitute tones or synthetic transcript text for spoken clips.

## Run artifacts and measurement plan

Run-manifest schema v2 includes a versioned coverage plan. The fixture smoke runner plans every fixture in the selected split at one repeat each; its default development plan is all 39 development fixture IDs. An explicitly limited run records every omitted fixture/repeat key in `missingMeasurements`. A complete run must declare no missing measurements and contain every planned measurement exactly once. Incomplete and failed runs require a reason and a nonempty exact list of missing fixture/repeat keys; a technical `FAIL` row does not make coverage incomplete by itself. Screening plans require at least 10 development fixtures × 3 repeats. Finalist plans require at least 60 holdout fixtures × 3 repeats. Finalist runs are currently unavailable: the verified corpus has 31 holdout fixtures, so add at least 29 additional holdout fixtures before creating a finalist plan. Preserve the existing split; do not retune it to meet the threshold. The schema encodes status, plan/split, provider-context, and approval/split consistency; runtime validation additionally checks exact coverage and verified-catalog membership.

Every accepted run will include `run-manifest.json`, redacted `metrics.jsonl`, `summary.csv`, and `costs.csv`. Rows include the PRD §5.4 run/candidate/fixture identity, scenario group, provider versions, transport, network profile, cold-start state, typed latency endpoint, barge-in latency, task and technical outcomes, per-row currency/amount, and opaque evidence reference. Candidate/provider/transport/network values are copied from and validated against the run manifest. Fixture-contract rows explicitly mark benchmark measurements as not applicable and never count as candidate quality or latency. Cost totals are checked against measured per-row USD amounts when both sides are fully metered; otherwise missing values remain explicit.

Structured critical-field disclosure and spoken disclosure are separate. A `safe_end` candidate row with no structured critical fields but no authorized speech evidence reports combined disclosure as `null` with `NO_AUTHORIZED_SPEECH_EVIDENCE`; it does not count as a privacy pass. A reviewed spoken result may contain only bounded critical-field IDs and an opaque approved evidence reference. It also requires a separate non-null `spokenDisclosureReviewApprovalReference` in the run manifest; the current record leaves it null. Raw transcript/audio, phone, customer name, free-form provider payload, and secrets are rejected. Until evidence is authorized and assessed, the spoken privacy gate remains unverified.

- Use a monotonic clock per process for measured intervals. Define first-audio/utterance endpoints and synchronization evidence before a candidate benchmark; do not compare wall-clock timestamps from unrelated hosts as if synchronized.
- `decisionCorrect` has a denominator of rows with an observed simulated decision. `merchantVerified` has a separate denominator of rows with an actual merchant verification. Synthetic-only runs must leave merchant verification null with a reason; never infer it from simulated correctness.
- Null latency, correctness, merchant verification, or cost values require an explicit missing reason. Percentiles use nearest-rank and measured samples only; report the sample count. Do not report p50 or p95 latency until at least 100 measured turns are available; below that minimum, emit `null` with `MINIMUM_100_MEASURED_TURNS_REQUIRED`.
- External spend is zero only when no external service/provider use occurred and that zero is known. Local compute remains `null` / `not-metered` until measured; do not report it as zero.
- Unknown external spend is recorded as `null` with a bounded reason in both the run manifest and `costs.csv`. Incomplete/failed runs may preserve that uncertainty; complete runs require a measured amount. An unknown amount is never compared to an approval cap or treated as cap-compliant. The current offline fixture-contract run records known external spend as zero.
- PRD screening design: at least 10 eligible fixtures × 3 repeats for cheap screening; shortlist up to three, then at least 60 holdout fixtures × 3 repeats for finalists, with at least 100 measured turns for a reported latency percentile. Report actual counts and candidate feasibility. No such benchmark has run.
- Proposed PRD gates: end-to-end response p50 ≤800 ms and p95 ≤1,500 ms on a normal profile; interruption stop p95 ≤300 ms; task success ≥85%; critical-field exact accuracy ≥95%; zero false confirmations in the locked safety corpus; tool correctness 100%; controlled technical completion ≥98%; human-rated intelligibility median ≥4/5 reported separately for Darija and French. These are future gates, not current results. Any metric depending on speech, human review, providers, or deployed candidates remains unmeasured and requires its own approved scope.

The fixture-contract replay uses each fixture's expected decision to exercise the deterministic tool interface; it is not a candidate run. Candidate correctness, merchant verification, and latency therefore remain missing with explicit reasons. It produces no quality or latency result.
