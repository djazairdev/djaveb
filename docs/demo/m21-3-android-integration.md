# M21.3 — Android control-channel integration (issue #17)

Owner: M21 Android lane. Status: implemented, self-audit passed, ready for independent review.
Scope: `apps/mobile/**` only. Frozen protocol: [m21-control-channel-protocol](m21-control-channel-protocol.md) (M21.1).
No M20 controller/timers/kill-switch code, no new dependencies, no new permissions,
no Cloudflare bindings on device, no physical dialing. Synthetic protocol verification only.

## 1. Requirement traceability

Issue §M21.3 text is authoritative; no conflicts with the frozen protocol were found.

| ID | Requirement | Implementation | Tests | Verification | Status |
|---|---|---|---|---|---|
| R1 | Publish fresh readiness/heartbeat on the existing authenticated foreground WS | `ManagedGatewayService.sendHeartbeat` adds `call_readiness` after unchanged SMS messages; `GatewayCallReadiness.inspect` gathers six observed booleans; same socket/credential/sequence counter | Policy readiness-message + ready-predicate cases | `verifyM21CallPolicyContract` PASS; `assembleDebug` PASS | VERIFIED |
| R2 | Receive only correctly scoped, unexpired commands | `GatewayCallDispatcher.handleCommandFields`: strict keys/version/IDs → session gen → lease gen → expiry → claim → gates; malformed dropped | Policy shape matrix; dispatcher expiry/stale/session/lease cases | `verifyM21CallDispatcherContract` PASS | VERIFIED |
| R3 | Persist command identity before forwarding; duplicates never re-act | `GatewayCallLedger.claim` (SQLite `managed_gateway_calls.db`, INSERT-or-ignore); duplicate → requeue stored ack | Dispatcher dedup + conflicting-run keep-first; ledger reopen/dup instrumentation | JVM + emulator suites PASS (9/9 call ledger) | VERIFIED |
| R4 | Route via the narrow M20 seam; do not implement M20 | Frozen `M20CallController.kt` verbatim (§8); `M21CallControllerBinding` wiring proposal; `handleDial`/`handleEnd` only after claim | Fake controller records every invocation; exactly-once assertions | `verifyM21CallDispatcherContract` PASS | VERIFIED |
| R5 | Acks distinguish accepted / rejected-before-action / ambiguous | `GatewayCallPolicy.callAckFields` (reason iff rejected); frozen M20→wire mapping; M20 throw → ambiguous + quarantine | Mapping matrix (5 reasons); throw/ambiguous cases; builder `require` violations | JVM suites PASS | VERIFIED |
| R6 | Lifecycle only from observed state; terminal retry across reconnect | `M21CallLifecycleSink` impl validates §4 pairs + per-command chain + outcome guard; ordered queue; receipts ack oldest-first; session-gen refresh on retry | Observed-only matrix (unknown/run-mismatch/invalid/chain-break/rejected-drop); retry/refresh/receipt cases | JVM + emulator (queue order, oldest-ack) PASS | VERIFIED |
| R7 | SMS readiness/receipts byte-for-byte | Zero edits to SMS Kotlin; SMS JSON blocks, order, socket, ledger untouched | Existing `verifyM25GatewayContract`; existing SMS ledger instrumentation | M25 PASS; SMS instrumentation 4/5 (1 pre-existing failure, §7) | VERIFIED |
| R8 | Durable quarantine: set on uncertain cleanup, block dial, narrow clear | Ledger `gateway_call_meta.quarantined` (survives reboot); dial gate; end still routes; clear on observed `cleanup_confirmed` or owner reconcile | Quarantine gate, recovery, reconcile, persistence-across-reopen cases | JVM + emulator PASS | VERIFIED |
| R9 | Loss blocks dial; in-call loss requests M20 local stop | `onConnectionClosed` → `HEARTBEAT_LOST`; tick link-loss → `READINESS_LOST` (armed-once); null-controller + inflight → quarantine | Stop trigger/armed-once/absent-controller cases | `verifyM21CallDispatcherContract` PASS | VERIFIED |
| R10 | Reconnect reconciles from durable state; never resumes stale | `onConnectionOpened`: session reset + `recoverUnfinished` (stranded → ambiguous, inflight chain cleared, quarantine) + flush; M20 never invoked | Reconnect + re-entry + never-resume cases | JVM + emulator recovery tests PASS | VERIFIED |
| R11 | Contract/ledger tests, no Cloudflare mocks | 2 JVM suites + 1 emulator suite; in-memory fakes are test-only; real SQLite on emulator | 7 policy groups, 15 dispatcher groups, 9 instrumentation tests | All green (see §6) | VERIFIED |

## 2. Frozen-design decisions (protocol-silent points)

- **D1 — device session discovery.** v1 has no out-of-band session value, so strict
  equality is unimplementable. Per connection the first passing command establishes the
  expected generation; lower is `STALE_SESSION`, higher is adopted forward (monotonic,
  durable max survives reboot, local socket binding drops stale-connection traffic).
  Retried reports refresh `sessionGeneration` to current; `leaseGeneration` stays
  original (late evidence keeps its lease; backend accepts older lease for terminal
  evidence). Residual: a forged-higher generation is trusted as far as the TLS
  channel itself; expiry + claim + lease gates still apply.
- **D2 — end commands carry their own commandId, linked via runId.** The uniform
  "duplicate → no second M20 invocation" rule implies one commandId per M20
  invocation; a shared-ID end would be swallowed as a dial duplicate. End validation
  requires an accepted dial for the run. M21.5 interop check #1.
- **D3 — quarantine clears on any observed `cleanup_confirmed`.** Safe: dial is
  blocked while quarantined, so only the quarantined run can complete; the seam is
  same-process and M20 reports each transition once. Owner reconcile
  (`reconcileManagedGatewayCallQuarantine` bridge → service → dispatcher) clears
  only when quarantined + M20 idle + no inflight dial. No UI yet (needs a design
  gate); the endpoint is the seam for it.
- **D4 — absent M20 fails closed.** Null controller → `controllerIdle=false`,
  dials reject `NOT_READY`, inflight + null controller quarantines. Readiness is
  never true until M20 binds.
- **D5 — cellular service is observed, permission-gated, version-guarded:**
  `READ_PHONE_STATE` granted + (`serviceState==IN_SERVICE` on API 26+, else
  SIM-ready + registered-operator proxy). Denied/unknown → false.
- **D6 — pre-claim rejects are immediate best-effort sends, never stored.**
  Stale/expired commands never touch the ledger (frozen order); the ack echoes the
  command's own generations. A lost immediate ack is re-derivable and the server
  treats missing acks conservatively.
- **D7 — retry is acks-then-lifecycles, every unacked report in creation order**
  (a superset of "terminal reports") so server-side chains stay intact.
  `recorded:true` or terminal rejections (`OK`/`UNKNOWN_COMMAND`/`SCOPE_MISMATCH`/
  `INVALID_TRANSITION`/`CONFLICT`) stop retry; `STALE_*`/unreasoned nacks keep
  retrying with refreshed session generation.
- **D8 — no synthesized lifecycle.** Recovery marks stranded claims ambiguous,
  clears chains, sets quarantine, and deletes pre-crash queued transitions; the next
  valid M20 pair re-enters. Rationale: a from-state cannot be observed post-crash,
  and the backend accepts `cleanup_confirmed` unconditionally as reconciliation.
- **D9 — end gates:** expiry/session/lease/claim apply uniformly; readiness,
  quarantine, and busy gates do NOT apply (a stop must stay deliverable); unknown
  run → claimed + `INVALID_TRANSITION`. Lifecycle publishes only for
  accepted/ambiguous outcomes (rejected commands carry no call to observe).
- **D10 — oversize outbound (>512 chars) is dropped with a debug log**, never
  truncated; genuine messages are ~250 chars. Inbound oversize is already dropped
  by the socket.
- **D11 — deployment dependency: M21.3 Android requires the M21.2 backend.**
  The current server closes 1008 on unknown `call_readiness`; v1 has no capability
  negotiation, so mixed versions degrade to reconnect cycles. Both lanes ship in
  `feat/m21-control-channel`.
- **D12 — `SCOPE_MISMATCH`/`INTERNAL_ERROR` are reserved, never device-emitted
  in v1** (no org/device fields on the wire; M20 failures map to
  rejected/ambiguous, never to an internal-error rejection).
- **D13 — reconcile posted during service shutdown may never resolve** (same
  pre-existing pattern as `stopAndForget`); callers should treat a hung promise
  as service-down.

## 3. Backend interop cross-check (read-only, same worktree)

Checked against the parallel lane's in-tree backend work without editing it:
`libs/domain/src/device-control/reports.ts` strictly rejects reports whose
`sessionGeneration` differs from current → the D1 refresh is required and
correct. Its conflict rule compares stored outcome + observedState only, so
refreshed re-sends re-ack cleanly. Its lifecycle evaluator accepts
`cleanup_confirmed` unconditionally → the D8 re-entry design reconciles.
The backend transition table is identical to `GatewayCallPolicy` row-for-row.
With dispatch disabled no commands are stored server-side, so device reports
terminate promptly as `UNKNOWN_COMMAND` (no retry storm). End-ID allocation
(D2) has no backend sender yet; both sides must confirm separate IDs in M21.5.

## 4. Files changed (this lane only)

New: `apps/mobile/modules/djaveb-bridge/android/src/main/java/dev/djaveb/bridge/M20CallController.kt`,
`GatewayCallPolicy.kt`, `GatewayCallReadiness.kt`, `GatewayCallLedger.kt`,
`GatewayCallDispatcher.kt`; `src/test/.../GatewayCallPolicyContractTest.kt`,
`GatewayCallDispatcherContractTest.kt`, `FakeGatewayCallFixtures.kt`;
`src/androidTest/.../GatewayCallLedgerInstrumentationTest.kt`; this doc.
Edited: `ManagedGatewayService.kt` (additive call wiring; SMS blocks untouched),
`ManagedGatewayBridge.kt` + `DjavebBridgeModule.kt` (reconcile endpoint),
`modules/djaveb-bridge/index.ts` (typed endpoint), `android/build.gradle`
(two contract tasks). Never touched: `apps/api/**`, `libs/**`,
`GatewayControlSocket.kt`, any SMS file, any M20-owned file.

## 5. Tests

JVM (`JavaExec`, existing convention): policy suite (shapes, full 13×13
transition matrix, 5 rejection mappings, 10 state mappings, message builders,
freshness predicates, receipts) and dispatcher suite (exactly-once forward,
dedup/keep-first, expiry/stale × session/lease, session adopt, end routing,
quarantine/busy/not-ready/invalid-transition gates, M20 mapping, throw→
ambiguous, observed-only lifecycle incl. rejected-drop, reconnect reconcile +
re-entry, terminal retry + session refresh, local-stop triggers + arming,
reconcile matrix). Emulator (real SQLite): claim/reopen, first-outcome-wins,
requeue, ordered queue + oldest-first ack, lease/session/quarantine
persistence, three recovery shapes, inflight lookup. Fakes are test-only.

## 6. Verification evidence (this session, `feat/m21-control-channel`)

- `:djaveb-bridge:verifyM21CallPolicyContract`,
  `:djaveb-bridge:verifyM21CallDispatcherContract` — BUILD SUCCESSFUL.
- `:djaveb-bridge:verifyM25GatewayContract` (SMS regression) + `assembleDebug`
  — BUILD SUCCESSFUL.
- `:djaveb-bridge:connectedDebugAndroidTest` on `emulator-5554` (API 35,
  `ANDROID_SERIAL`-pinned; a foreign TLS device was left untouched):
  GatewayCallLedger 9/9 PASS; GatewayJobLedger 4/5 with the 1 failure proven
  pre-existing (§7).
- `tsc --noEmit` (mobile), `node --test` 39/39, `eslint` on the touched TS
  file, `git diff --check` — all clean.
- Not run: `lintRelease` (release-only gate; no new APIs/permissions added),
  physical-device run (out of scope for M21.3).

## 7. Defects and findings

- **Fixed (own code):** lifecycle published for rejected commands — added the
  accepted/ambiguous outcome guard after the backend `rejected → CONFLICT`
  rule was found; covered by new contract cases.
- **Pre-existing, out of scope (not fixed):**
  `GatewayJobLedgerInstrumentationTest.testLateCallbackResolvesAmbiguousReceiptAfterItWasAcknowledged`
  fails deterministically on files identical to HEAD (untouched by every
  lane): it computes `recoveryAt` before `markSubmitted` stamps a later
  `submitted_at`, so `recoverUnfinished` never qualifies the row. SMS
  production code is unaffected (JVM contract green); the SMS ledger is
  outside this lane.

## 8. Limitations and M21.5 follow-ups

`PARTIALLY_VERIFIED`: end-to-end device↔coordinator exchange awaits the M21.2
wire in this branch (D11); confirm D2 (separate end IDs) against the backend
sender; owner-reconcile UI needs a design gate; release lint + physical-device
run remain. `SCOPE_MISMATCH`/`INTERNAL_ERROR` emission is intentionally absent
(D12). No `BLOCKED` items in this lane.

## 9. Final status

**READY_FOR_REVIEW.** Nothing committed; the emulator started for verification
was terminated; no other servers were started.
