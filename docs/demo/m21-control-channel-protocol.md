# M21 device call-control protocol (frozen v1) — M21.1

Owner: M21 lane. Status: FROZEN for M21.2/M21.3/M21.4 implementation.
Issue: #17. Scope: control channel, heartbeat/readiness, ack, fencing.
Explicitly out of scope: call control, media, AI, timers, kill switch (M20 lane),
physical dialing, live speech, new dependencies/services/integrations.

## 1. Transport and identity (reused, unchanged)

- Single existing channel: `GET /api/v1/devices/control` WebSocket upgrade with
  `Authorization: Bearer device_*`, forwarded to the Device Coordinator DO
  `/connect` with `x-verified-organization`, `x-verified-device`,
  `x-verified-device-credential-hash` (see `apps/api/src/routes/trial-devices.ts`).
- Coordinator scoping `device:{org}:{deviceId}` plus socket attachment
  `{coordinatorName, organizationId, deviceId, credentialHash, sessionGeneration}`
  is the org/device/session binding for every message.
- Android Keystore credential (`GatewayCredentialStore`), enrollment/session,
  SMS readiness/receipts, `heartbeat`/`heartbeat_ack` are preserved unchanged.
- 512-byte WS message cap both directions is preserved; every v1 message fits it.
- Unknown `type`, malformed JSON, oversize message: server closes 1008/1009
  (existing `device-coordinator.ts` behavior). No new enrollment or WS path.

## 2. Versioning and shared primitives

- Every new message carries `protocolVersion: 1` (`z.literal(1)`).
  Version mismatch or absence → message rejected (device: drop + `INVALID` ack
  path does not exist; server: close 1008; see §7).
- IDs use `IdentifierSchema` (`libs/core/src/validation.ts`,
  `^[A-Za-z0-9][A-Za-z0-9_-]*$`, 1–128 chars): `commandId`, `runId` (= callId;
  one call per run in POC scope), `leaseId`, `deviceId`, org IDs.
- Times are epoch milliseconds (`z.number().int().nonnegative().safe()`);
  `expiresAt` is positive. All Zod objects are `.strict()`.
- No phone numbers, OTPs, audio, transcripts, or free-form strings anywhere
  in v1 wire or Kotlin seam. `destination` resolution is deferred to M20 under
  separate D-03/privacy approval (open point M20-DEST, §10).

## 3. Message catalog (Zod shapes, frozen)

### 3.1 Server → device: `call_command` (v1)

```ts
const CallCommandSchema = z.object({
  type: z.literal('call_command'),
  protocolVersion: z.literal(1),
  command: z.enum(['dial', 'end']),
  commandId: IdentifierSchema,
  runId: IdentifierSchema,
  expiresAt: z.number().int().positive().safe(),
  sessionGeneration: z.number().int().positive().safe(),
  leaseId: IdentifierSchema,
  leaseGeneration: z.number().int().positive().safe(),
  endCause: z.enum(['REMOTE_STOP', 'RUN_CANCELLED', 'LEASE_LOST']).optional(),
}).strict().superRefine((v, c) => {
  if (v.command === 'end' && v.endCause === undefined)
    c.addIssue({ code: 'custom', path: ['endCause'],
      message: 'end commands carry an end cause.' });
  if (v.command === 'dial' && v.endCause !== undefined)
    c.addIssue({ code: 'custom', path: ['endCause'],
      message: 'dial commands carry no end cause.' });
});
```

- `dial`: request exactly one call attempt for (`runId`, `commandId`).
- `end`: best-effort remote stop for an in-flight command; local M20 timers
  and local stop remain authoritative if connectivity is lost (D-06).

### 3.2 Device → server: `call_readiness` (v1)

```ts
const CallReadinessSchema = z.object({
  type: z.literal('call_readiness'),
  protocolVersion: z.literal(1),
  sequence: z.number().int().nonnegative().safe(),
  shizukuReady: z.boolean(),
  simReady: z.boolean(),
  cellularService: z.boolean(),
  idleNoActiveCall: z.boolean(),
  controllerIdle: z.boolean(),
  quarantined: z.boolean(),
}).strict();
```

Field truth basis (all locally observed, cf. `GatewayReadiness`,
`ShizukuPreflightState`, `NativeTelephonyCapabilities`):

| Field | True means |
|---|---|
| `shizukuReady` | Shizuku manager present, binder alive, this app authorized |
| `simReady` | slot-0 selected, active, Djezzy carrier (existing M06 semantics) |
| `cellularService` | telephony radio + cellular service available |
| `idleNoActiveCall` | no M20 active call and no observed off-hook call |
| `controllerIdle` | M20 controller reports idle and able to accept a command |
| `quarantined` | durable quarantine flag set (§6); server must not dispatch dial |

- Server `ready` = all true except `quarantined` false, AND fresh presence
  (≤90s), AND current `sessionGeneration`, AND live socket with current
  credential — mirroring `hasFreshSmsReadiness` + `readSmsDeviceAvailability`.
- Media (RX/TX/AI) readiness is NOT in v1: POC 01 is dial-only; POC 04/05
  conversational gates are separate (D-06). `controllerIdle` is dial-path
  idleness only.
- Sequence is monotonic per `sessionGeneration`; stale/duplicate sequence →
  server closes 1008 (same rule as `heartbeat`/`sms_readiness`).

### 3.3 Device → server: `call_ack` (v1)

```ts
const CallAckOutcomeSchema = z.enum(
  ['accepted', 'rejected_before_action', 'ambiguous']);
const CallRejectReasonSchema = z.enum([
  'EXPIRED', 'STALE_SESSION', 'STALE_LEASE', 'SCOPE_MISMATCH',
  'NOT_READY', 'BUSY_ACTIVE_CALL', 'INVALID_TRANSITION',
  'QUARANTINED', 'M20_REJECTED', 'INTERNAL_ERROR']);
const CallDeviceStateSchema = z.enum([
  'idle', 'dialing', 'ringing', 'answered', 'busy', 'unanswered',
  'terminating', 'ended', 'cleanup_confirmed', 'cleanup_unconfirmed',
  'failed', 'ambiguous', 'quarantined']);
const CallAckSchema = z.object({
  type: z.literal('call_ack'),
  protocolVersion: z.literal(1),
  commandId: IdentifierSchema,
  runId: IdentifierSchema,
  leaseId: IdentifierSchema,
  leaseGeneration: z.number().int().positive().safe(),
  sessionGeneration: z.number().int().positive().safe(),
  outcome: CallAckOutcomeSchema,
  reasonCode: CallRejectReasonSchema.optional(),
  observedState: CallDeviceStateSchema,
}).strict().superRefine((v, c) => {
  if (v.outcome === 'rejected_before_action' && v.reasonCode === undefined)
    c.addIssue({ code: 'custom', path: ['reasonCode'],
      message: 'rejections carry a reason code.' });
});
```

Ack meaning (frozen):

| Outcome | Meaning |
|---|---|
| `accepted` | validated, bound, ledger-persisted, forwarded to M20 exactly once. Does NOT imply dialing started, answer, or success. |
| `rejected_before_action` | validated and refused before any M20 invocation. Positive no-action evidence: server MAY release the attempt reservation. |
| `ambiguous` | M20 may have acted; outcome unknown. Server MUST retain the reservation, mark attempt unknown, quarantine routing. |

### 3.4 Device → server: `call_lifecycle` (v1)

```ts
const CallLifecycleSchema = z.object({
  type: z.literal('call_lifecycle'),
  protocolVersion: z.literal(1),
  commandId: IdentifierSchema,
  runId: IdentifierSchema,
  leaseId: IdentifierSchema,
  leaseGeneration: z.number().int().positive().safe(),
  sessionGeneration: z.number().int().positive().safe(),
  fromState: CallDeviceStateSchema,
  toState: CallDeviceStateSchema,
  observedAt: z.number().int().nonnegative().safe(),
}).strict();
```

- Published ONLY from observed device/M20 state; never inferred from
  ack, timeout, or command receipt (D-06: never infer answer from ack,
  never infer cleanup from timeout).

### 3.5 Server → device receipts (v1)

```ts
const CallReadinessAckSchema = z.object({ type: z.literal('call_readiness_ack'),
  protocolVersion: z.literal(1), sequence: z.number().int().nonnegative().safe(),
  ready: z.boolean() }).strict();
const CallReportAckSchema = z.object({ type: z.enum(['call_ack_ack', 'call_lifecycle_ack']),
  protocolVersion: z.literal(1), commandId: IdentifierSchema,
  recorded: z.boolean(),
  reason: z.enum(['OK', 'STALE_SESSION', 'STALE_LEASE', 'UNKNOWN_COMMAND',
    'SCOPE_MISMATCH', 'INVALID_TRANSITION', 'CONFLICT']).optional() }).strict();
```

- `recorded: true` = server durably recorded the report. Device retries
  unacknowledged terminal reports across reconnect (same `commandId`,
  original outcome/states, current generations where applicable).

## 4. Lifecycle transitions (frozen)

Allowed `fromState → toState` (device-observed; server rejects others with
`INVALID_TRANSITION` and keeps the last recorded state):

| From | Allowed To |
|---|---|
| `idle` | `dialing`, `failed` |
| `dialing` | `ringing`, `busy`, `unanswered`, `failed`, `ambiguous` |
| `ringing` | `answered`, `busy`, `unanswered`, `failed`, `ambiguous` |
| `answered` | `terminating` |
| `busy`, `unanswered`, `failed` | `cleanup_confirmed`, `cleanup_unconfirmed` |
| `terminating` | `ended`, `cleanup_unconfirmed`, `ambiguous` |
| `ended` | `cleanup_confirmed`, `cleanup_unconfirmed` |
| `ambiguous` | `cleanup_confirmed`, `cleanup_unconfirmed`, `quarantined` |
| `cleanup_unconfirmed` | `quarantined`, `cleanup_confirmed` |
| `quarantined` | (no device transition; exits only via §6 reconciliation → `idle`) |
| `cleanup_confirmed` | (terminal for this commandId) |

- `answered` exits ONLY via `terminating` (observed end path).
- Out-of-order/duplicate lifecycle (same `from→to` already recorded) is a
  no-op re-ack, not an error, unless states conflict with the recorded
  terminal state → `CONFLICT`, retain reservation.
- Server maps device states onto the D-06/W10a attempt/run states; mapping
  table is a M21.2 deliverable, but mapping never invents device states.

## 5. Bindings validated on every message (frozen)

Device validates on each `call_command` before ledger claim:

1. `protocolVersion == 1`, strict shape, `commandId`/`runId` well-formed.
2. `sessionGeneration` == current socket generation, else drop + (if possible)
   `rejected_before_action`/`STALE_SESSION`. Never act on stale generation.
3. `leaseId`/`leaseGeneration` == current fenced lease known to the device
   (learned from the command itself only after 1–2 + expiry pass; see M21.3),
   else `STALE_LEASE`. Device tracks the newest accepted lease per run.
4. `expiresAt > now` (device clock), else `rejected_before_action`/`EXPIRED`.
5. Ledger claim on `commandId` BEFORE any M20 call: duplicate → re-send the
   stored ack/lifecycle, no second M20 invocation.
6. Readiness/quarantine/busy gates → `NOT_READY` / `QUARANTINED` /
   `BUSY_ACTIVE_CALL`, all `rejected_before_action` (no M20 call).

Server validates on each device report (`call_ack`, `call_lifecycle`):

1. Socket attachment binding (org/device/credential/session) + active
   credential hash in D1 (existing per-message check).
2. `commandId`/`runId` known and bound to this org/device/run; else
   `UNKNOWN_COMMAND`/`SCOPE_MISMATCH`, `recorded: false`.
3. Transition validity (§4); else `INVALID_TRANSITION`, `recorded: false`,
   prior state kept.
4. Duplicate report with identical outcome/states → idempotent re-ack
   `recorded: true`. Same `commandId` with conflicting outcome →
   `CONFLICT`, `recorded: false`, keep first terminal, retain reservation.
5. Reports are NOT rejected for lease expiry: late terminal evidence
   (`cleanup_confirmed/unconfirmed`, `ambiguous`) with an older
   `leaseGeneration` is accepted when 1–4 pass. Freshness applies to
   commands, not to terminal reports.

## 6. Quarantine and ambiguous outcomes (frozen)

Quarantine is a durable device flag (new ledger table, survives reboot):

- Set when: `cleanup_unconfirmed` observed; `ambiguous` ack/report with
  unknown cleanup; renew/heartbeat loss makes end/cleanup unverifiable;
  reconnect finds an in-flight `commandId` whose outcome is unknown.
- While set: `call_readiness.quarantined == true`; device auto-rejects `dial`
  with `QUARANTINED`; server never dispatches dial to a quarantined device.
- Cleared ONLY when M20 observes confirmed cleanup (→ `cleanup_confirmed`)
  or an explicit owner in-app reconcile action verifies M20 idle + cleanup
  confirmed. Never auto-clears on timeout or reconnect.

Ambiguous-outcome table (all retain quota reservation; never redial the
same `commandId`; never release without positive evidence):

| Situation | Device behavior | Server behavior |
|---|---|---|
| Lost ack after possible dial | ledger keeps `ambiguous`, retry report | retain, mark attempt unknown |
| Crash after ledger claim, before/after M20 call | recovery marks `ambiguous` | reconcile on reconnect; no resume of stale command |
| `end`/cleanup unconfirmed | `cleanup_unconfirmed` → quarantine | retain, block new dial to device |
| Renew/heartbeat/readiness lost in-call | request M20 local stop (§8); unconfirmed → quarantine | retain, mark unknown |
| `dial` expires with no ack | ledger has no claim → nothing to report | `ambiguous` (D-06 expired rule: no-dial only with positive ledger evidence) |
| Conflicting duplicate outcome | keep first terminal, re-ack it | `CONFLICT`, keep first terminal |

## 7. Lease and fencing (frozen, extends existing DO lease)

Existing semantics preserved: 60-second ceiling, monotonic `fence-generation`,
acquire idempotent on same (`leaseId`, `runId`), renew/release fail-closed
with `LEASE_FENCE_REJECTED` (see `device-coordinator.ts`).

v1 additions (M21.2):

- Stored lease binds `sessionGeneration` at acquire; renew/release REQUIRE
  matching `sessionGeneration` (HTTP schema gains required
  `sessionGeneration: positive int`). An old session can never renew,
  release, or use a newer lease.
- Renew cadence: server renews at ≤50% of TTL (≤30s for a 60s lease)
  throughout a call of up to 120s; any renew failure → no new dial; in-call
  failure → device local-stop path (§8) via next contact or local timers.
- Acquire requires fresh `call_readiness` (M21.2 server rule) in addition to
  existing presence + current credential checks.
- D1 quota reservation and DO lease remain separately confirmed operations;
  if either result is uncertain, reconcile conservatively (retain both),
  never claim cross-system atomicity.
- Dispatch rule (frozen, still disabled by `CALL_DISPATCH_DISABLED`): a
  future M20 dial may be sent ONLY with fresh readiness + confirmed quota
  reservation + confirmed fenced lease. M21 builds the gate; it does not
  enable dispatch.

## 8. Narrow Kotlin seam to M20 (frozen signatures, M20-owned file)

- Owner: M20 lane owns `dev.djaveb.bridge.M20CallController.kt` (name frozen),
  the controller, timers, kill switch, hangup observation, cleanup quarantine
  execution. M21 lane owns invocation, ledger-before-forward, ack mapping,
  readiness publication, stop requests. Neither lane changes this section
  without the other's agreement.

```kotlin
data class M21DialCommand(val commandId: String, val runId: String,
  val expiresAtMs: Long, val sessionGeneration: Int,
  val leaseId: String, val leaseGeneration: Int)
data class M21EndCommand(val commandId: String, val runId: String,
  val cause: M21EndCause, val sessionGeneration: Int,
  val leaseId: String, val leaseGeneration: Int)
enum class M21EndCause { REMOTE_STOP, RUN_CANCELLED, LEASE_LOST }
enum class M21LocalStopReason { LEASE_LOST, READINESS_LOST, HEARTBEAT_LOST,
  DURATION_CAP, BACKEND_LOSS_GRACE }
enum class M21ObservedCallState { IDLE, DIALING, RINGING, ANSWERED, BUSY,
  UNANSWERED, TERMINATING, ENDED, CLEANUP_CONFIRMED, CLEANUP_UNCONFIRMED }
sealed interface M21ControllerResult {
  data object Accepted : M21ControllerResult
  data class RejectedBeforeAction(val reason: M21RejectReason)
    : M21ControllerResult
  data object Ambiguous : M21ControllerResult
}
enum class M21RejectReason { NOT_READY, BUSY, EXPIRED, STALE, INTERNAL }
interface M20CallController {
  fun handleDial(command: M21DialCommand): M21ControllerResult
  fun handleEnd(command: M21EndCommand): M21ControllerResult
  fun requestLocalStop(reason: M21LocalStopReason): M21ControllerResult
  val currentObservedState: M21ObservedCallState
}
interface M21CallLifecycleSink {
  fun onObserved(from: M21ObservedCallState, to: M21ObservedCallState,
    observedAtMs: Long, commandId: String, runId: String)
}
```

Seam rules (frozen):

1. M21 ledger-persists `commandId` BEFORE calling `handleDial`/`handleEnd`.
2. `handleDial`/`handleEnd` are the ONLY M20 entry points M21 calls;
   `requestLocalStop` is fire-and-report (result maps to lifecycle/ack).
3. M20 returns synchronously; M21 maps `Accepted → accepted`,
   `RejectedBeforeAction → rejected_before_action` (reason map frozen in
   M21.3: NOT_READY→NOT_READY, BUSY→BUSY_ACTIVE_CALL, EXPIRED→EXPIRED,
   STALE→STALE_SESSION, INTERNAL→M20_REJECTED), `Ambiguous → ambiguous`.
4. M20 reports transitions ONLY via `M21CallLifecycleSink.onObserved` with
   genuinely observed states; M21 validates §4 and publishes
   `call_lifecycle`. No numbers/OTPs/audio/transcripts cross the seam.
5. No destination in v1 (M20-DEST): M20 must not accept a dial target from
   any side channel until D-03/privacy approve the exact mechanism.

## 9. Task split for implementers

### M21.2 — Backend session, readiness, fencing (backend lane)

- `M21.2-1` Contracts: add pure `libs/domain/src/device-control/` Zod
  schemas (§3), transition table (§4), binding validators (§5); inferred
  types only; no I/O imports. Tests: valid/invalid shapes, version rejection,
  transition matrix, reason-code closure.
- `M21.2-2` Coordinator wire: extend `device-coordinator.ts` WS handler with
  `call_readiness`/`call_ack`/`call_lifecycle` + receipt acks (§3.5);
  per-message credential/org/device/session checks; readiness store +
  freshness mirroring SMS pattern; preserve SMS/heartbeat paths byte-for-byte.
  Tests (Miniflare): valid/invalid, stale seq/gen, revoked, rotated-credential,
  unknown-command, invalid-transition, conflict, late-terminal acceptance.
- `M21.2-3` Lease v1: bind `sessionGeneration` at acquire; require it on
  renew/release; renew ≤50% TTL helper; acquire requires fresh
  `call_readiness`. Tests: stale-session renew/release rejected, old session
  vs newer lease, 60s ceiling, idempotent acquire, busy, offline denial.
- `M21.2-4` Dispatch gate (disabled): readiness + quota + lease triple-check
  helper returning typed denial; wire to NO sender; prove OTP confirm still
  returns `call_unavailable`/`CALL_DISPATCH_DISABLED` and no route dispatches.
- Acceptance: full API Miniflare suite green; SMS enrollment/heartbeat/receipt
  regression green; typecheck/lint/boundary green.

### M21.4 — Lease renewal and fail-closed recovery (backend lane)

- `M21.4-1` Renewal loop through 120s call window; stale-generation rejection;
  reconnect reconciliation from durable D1/DO state; never resume stale
  commands. Tests: mid-call renew success/failure, expiry, reconnect with
  in-flight/terminal/unknown commands.
- `M21.4-2` Fail-closed: readiness/heartbeat/renewal loss blocks new dial;
  in-call loss requests M20 local stop; unconfirmed end/cleanup → quarantine
  + retained reservation; ambiguous dispatch/lost-ack/uncertain-hangup keep
  reservations; never redial uncertain `commandId`. Tests for each row of §6.
- Acceptance: Miniflare recovery matrix green; quarantine blocks dial until
  reconciled; no cross-system atomicity claimed anywhere.

### M21.3 — Android control-channel integration (Android lane)

- `M21.3-1` Channel: extend `ManagedGatewayService` + `GatewayControlSocket`
  (same WS, same Keystore credential) to publish `call_readiness`/heartbeat,
  receive only in-scope unexpired `call_command`, route via §8 seam.
  Preserve SMS readiness/receipt behavior unchanged.
- `M21.3-2` Ledger: new SQLite table for call commands (claim-before-forward,
  duplicate → re-ack no-op, crash recovery → `ambiguous`, quarantine flag
  persistence); mirrors `GatewayJobLedger` patterns.
- `M21.3-3` Ack/lifecycle mapping: §3.3/§3.4 publication from observed state
  only; §8 result mapping; unacked terminal reports retried across reconnect.
- `M21.3-4` M20 seam stub for compile/test ONLY against the frozen §8
  signatures (M20 implements the real controller); contract tests for
  dedup, expiry, stale generations, mapping, reconnect, local-stop request.
- Acceptance: Gradle contract tasks + instrumentation tests green; SMS path
  regression green; no new permissions/APIs beyond the frozen seam.

### M21.5 — Executable acceptance (both lanes, after .2/.3/.4)

Miniflare API/Coordinator matrix + Android contract/ledger matrix per issue
§M21.5; SMS control/receipts intact; OTP confirm still
`call_unavailable`/`CALL_DISPATCH_DISABLED`; no public/internal request
dispatches a call; evidence + `BLOCKED`/`PARTIALLY_VERIFIED` gates recorded
in `docs/demo/progress.md`.

## 10. Open points and blockers

- M20-DEST: v1 carries no dial destination (privacy freeze). M20 + privacy
  review must approve the exact destination mechanism before POC 01.
- D-06/D-03 activity approvals, carrier/consent/cost/evidence gates: unchanged,
  still blocking any physical dialing or live speech.
- Server-side opinionated mapping of device states → D-06/W10a attempt/run
  states is a M21.2 deliverable constrained by §4.
- No prototype/benchmark required: all mechanisms reuse proven A05/SMS
  patterns; verification is synthetic Miniflare + emulator/contract tests.

