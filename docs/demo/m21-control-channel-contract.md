# M21 device call-control contract and ownership record — M21.2/M21.4 backend

Owner: M21 backend lane. Issue: #17. Status: implemented, ready for independent review.
Authority order: issue #17 text, then [frozen protocol v1](m21-control-channel-protocol.md).
No conflicts between the issue and the frozen protocol were found during implementation.
One transport boundary note was recorded (§8); it changes no requirement.

Scope of this record: backend session, readiness, fencing (M21.2) and lease
renewal with fail-closed recovery (M21.4). Android (M21.3) and acceptance (M21.5)
are separate lanes. Call control, media, AI, timers, and kill switch are M20-owned
and were not implemented here.

## 1. Ownership

| Area | Owner | Artifact |
|---|---|---|
| Shared TS/Zod protocol contracts | M21 backend (this change) | `libs/domain/src/device-control/` via `@djaveb/domain/device-control` |
| Device Coordinator wire, readiness, reports, lease, quarantine | M21 backend (this change) | `apps/api/src/durable-objects/device-coordinator*.ts` |
| Disabled dispatch gate | M21 backend (this change) | `apps/api/src/services/device-call-dispatch-gate.ts`, imported by no route |
| D1 reservation lookup for the gate | M21 backend (this change) | `findActiveAttemptForRun` in `libs/db/src/repositories/call-quota-repository.ts` |
| Quota reservation lifecycle, destinations, reconciliation route | Existing A07 code (unchanged behavior) | `call-quota-service.ts`, `call-quota-repository.ts`, `routes/call-quota.ts` |
| Kotlin M20 seam signatures | Frozen protocol §8, implemented by the Android lane | `dev.djaveb.bridge.M20CallController.kt` (M20-owned file, `apps/mobile/**` untouched by this change) |
| Controller, timers, kill switch, hangup observation, cleanup execution | M20 lane | Not in this worktree scope |
| Channel service, ledger, ack/lifecycle publication, stop requests | Android lane (parallel child) | `apps/mobile/**`, not touched here |

## 2. Contract binding

Wire catalog (§3), transition table (§4), bindings (§5), quarantine (§6), lease (§7),
and seam (§8) are implemented exactly as frozen. Deliberate encodings:

- Every v1 WS message carries `protocolVersion: 1`; mismatch or absence closes 1008.
- IDs use `IdentifierSchema`; times are epoch milliseconds; every schema is `.strict()`.
- No phone numbers, OTPs, audio, transcripts, or free-form strings exist anywhere
  in the v1 wire, seam references, gate, or logs touched by this change.
- `call_command` has no producer in `apps/api/src` and no route can send one;
  dispatch stays disabled behind `call_unavailable` / `CALL_DISPATCH_DISABLED`.
- Command records (`call-command:{commandId}`) are the server's durable notion of a
  known command; in production no route writes them while dispatch is disabled, so
  stray acks fail closed as `UNKNOWN_COMMAND`. Tests seed them through
  `runInDurableObject`, never through a dispatch route.

## 3. Server behavior decisions

- SMS, heartbeat, enrollment, Keystore, and receipt paths are behavior-preserving;
  the existing coordinator suite passes with only lease-payload updates for the new
  required `sessionGeneration` and one added `call_readiness` precondition.
- Lease v1: 60-second ceiling kept; acquire binds `sessionGeneration` and requires
  fresh `call_readiness` for the current session; renew requires the presented
  session to be current plus a full fence match; release requires a full fence
  match so a stale handle can clean up its own exact lease but can never touch a
  newer one. Same `leaseId` + `runId` from another session reports busy, not existing.
- Reports: first outcome records; identical duplicates re-ack without mutation;
  conflicting outcomes keep the first terminal and report `CONFLICT`; late terminal
  evidence is accepted with an older `leaseGeneration`; `cleanup_confirmed`
  reconciles from any recorded state including quarantine and clears that
  command's quarantine entry. Late acks after action evidence record
  informationally without disturbing terminal or unknown flags, except a late
  `rejected_before_action` after recorded action evidence reports `CONFLICT`;
  a recorded `rejected_before_action` clears that command's quarantine entry as
  positive no-action evidence.
- Quarantine is a durable per-device set of command IDs. It is set on ambiguous
  acks, unconfirmed/ambiguous/quarantined lifecycle, reconnect with stale
  in-flight commands, rotation, and revocation. It clears per command only on
  observed `cleanup_confirmed`. Availability reports the stored quarantine flag in
  every branch; the gate denies quarantined devices before checking quota or lease.
- Reconnect reconciliation retains every record, marks stale in-flight commands
  unknown, sends nothing unsolicited, and never resumes a command.
- D1 quota reservations are never auto-released by the coordinator. Only
  `rejected_before_action` is positive no-action evidence, and even then release
  stays owner-driven through the existing reconcile route. D1 and DO outcomes are
  reconciled conservatively and independently; no cross-system atomicity is
  claimed anywhere.
- Gate denial priority: `DEVICE_OFFLINE`, `STALE_SESSION`, `DEVICE_QUARANTINED`,
  `DEVICE_NOT_READY`, `QUOTA_RESERVATION_MISSING`, `LEASE_MISSING_OR_STALE`,
  then `CALL_DISPATCH_DISABLED` when every input passes.
- Server device→attempt mapping (`mapDeviceStateToAttemptStatus`) is opinion-only:
  ended states keep quota `unknown` until reconciled with evidence; nothing on the
  server invents device progress.

## 4. Narrow Kotlin seam (shared definition, not implemented here)

The frozen §8 signatures (`M21DialCommand`, `M21EndCommand`, `M21EndCause`,
`M21LocalStopReason`, `M21ObservedCallState`, `M21ControllerResult`,
`M20CallController`, `M21CallLifecycleSink`) are the complete cross-lane seam.
Rules restated for ownership: ledger claim before any M20 call; only the frozen
entry points; frozen sync-result mapping; observed-only callbacks; nothing
sensitive crosses; no destination in v1 (open point M20-DEST needs D-03/privacy
approval before any dial target flows). Seam conformance tests belong to M21.3/M21.5.

## 5. No-dispatch proof

- `grep -rn "device-call-dispatch-gate" apps/api/src apps/api/test` matches only
  the gate test import; no route imports the gate service.
- `grep -rn "call_command" apps/api/src` matches nothing; no producer exists.
- No file under `apps/api/src/routes/` references call dispatch symbols.
- OTP confirmation still returns `call_unavailable` / `CALL_DISPATCH_DISABLED`
  (`demo-verification-confirmation` suite green in the full run).

## 6. Traceability

| Requirement | Implementation | Tests | Status |
|---|---|---|---|
| M21.2-1 versioned Zod contracts | `libs/domain/src/device-control/schemas.ts` | `device-control-contracts` | VERIFIED |
| M21.2-1 transition table + validators | `transitions.ts`, `reports.ts` | `device-control-contracts`, `device-control-policy` | VERIFIED |
| M21.2-1 server device→attempt mapping | `mapping.ts` | `device-control-policy` | VERIFIED |
| M21.2-2 readiness wire + receipts + freshness | `device-coordinator.ts`, `device-coordinator-call.ts` | `device-call-readiness` | VERIFIED |
| M21.2-2 ack/lifecycle + bindings + conflicts + late evidence | `device-coordinator-call-reports.ts` | `device-call-reports` | VERIFIED |
| M21.2-2 SMS/heartbeat preserved | unchanged branches | `device-coordinator` (4/4), full API suite | VERIFIED |
| M21.2-3 session-bound fenced lease + readiness-gated acquire | `device-coordinator-lease.ts`, contract | `device-call-lease` | VERIFIED |
| M21.2-4 disabled triple gate | `gate.ts`, `device-call-dispatch-gate.ts`, `findActiveAttemptForRun` | `device-control-policy`, `device-call-gate` | VERIFIED |
| M21.2-4 OTP still `call_unavailable` | unchanged confirmation path | `demo-verification-confirmation` in full run | VERIFIED |
| M21.4-1 renewal ≤50% TTL + 120s schedule policy | `lease.ts` | `device-control-policy`, `device-call-recovery` | VERIFIED |
| M21.4-1 reconnect reconciliation, never resume stale | `reconcileCommandsOnConnect` | `device-call-recovery` | VERIFIED |
| M21.4-2 ambiguity matrix + quarantine + retention + no redial | `recovery.ts`, reports quarantine | `device-control-policy`, `device-call-reports`, `device-call-recovery` | VERIFIED |
| M21.4-2 rotation/revocation invalidate + mark unknown | `device-coordinator-revocation.ts` | `device-call-recovery` | VERIFIED |
| Safety: no dispatch, no new deps/services, synthetic only | §5 above; no dependency or wrangler changes | full suites + build | VERIFIED |

## 7. Verification evidence

- `node --test test/*.test.mjs` in `libs/domain`: 86/86 pass (66 baseline + 20 new).
- `vitest run` in `apps/api`: 27 files, 157/157 pass (130 baseline + 27 new across
  5 new files; existing `device-coordinator` 4/4 with lease-contract updates).
- `tsc --noEmit` for `api`, `domain`, `db`: clean.
- `nx run api:lint`, `domain:lint`, `db:lint` (boundary rules active): pass.
- `pnpm run build` in `apps/api`: Worker bundle builds; safe-build assert passes.
- Every file obeys the 300-line cap; no `apps/mobile/**` file was touched; no
  dependencies, Cloudflare services, migrations, or integrations were added;
  nothing was committed.

## 8. Boundary notes and handoff

- Triple maximum-length (128-char) identifiers exceed the preserved 512-byte WS
  cap, so the frozen "every v1 message fits it" holds for generated identifiers
  (asserted) while pathological lengths stay schema-valid and are fail-closed by
  the existing 1009 path (asserted). No requirement changes; Android should keep
  generated-style identifiers.
- Lease release payloads keep the shared shape that requires `expiresAt` (unused
  by release), matching the pre-existing convention; no schema split was made.
- The end-to-end 120-second renewal loop has no production caller while dispatch
  is disabled; renew mechanics and the schedule policy are verified and the loop
  itself is future M20 wiring, not a gap in this change.
- Server-side `requestLocalStop` delivery is device-observed (local timers and
  session loss); the server records unknown + quarantine, which the gate enforces.
- M21.5 owns executable acceptance, seam conformance, and `progress.md` evidence;
  this change leaves the tree uncommitted with all servers terminated.
