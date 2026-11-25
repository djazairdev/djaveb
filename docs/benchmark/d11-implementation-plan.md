# D-11 V2 custom WebSocket pipeline implementation plan

V2 measures a thin Worker and Durable Object streaming pipeline over direct WebSocket. Reuse D-04's fixtures and V0 measurements. Align providers and settings with V1 wherever supported so the comparison exposes differences in orchestration and buffering. Both prototypes can start after D-09. [D-03 plan](d03-implementation-plan.md) · [D-04 plan](d04-implementation-plan.md) · [D-09 baseline](d09-implementation-plan.md) · [V1 comparison](d10-implementation-plan.md)

Confirm G0 sign-off and the run's authorized resources and budget before starting. Replay D-04's versioned spoken development clips for the conversation checks. Put the prototype in `experiments/v2-custom-wss/` and document the exact framing, lifecycle events, run and test commands, and approved staging deployment and teardown. [G0 sign-off and fixture handoff](d04-implementation-plan.md#g0-sign-off)

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Define the session protocol | 30–40 min | Specify authentication, audio format, frame bounds, sequence and generation identifiers, and start, cancel, error, and end events. Scope each connection to one test session. | A small fixture client can negotiate the protocol, and malformed or unauthorized sessions are rejected. |
| 2. Add PCM streaming and backpressure | 40–60 min | Connect the fixture client and the Durable Object with bounded ingress and playout buffers. Measure framing overhead and define overflow and timeout behavior. | A known signal stays ordered on the clean path. Slow readers and invalid frames produce bounded, visible outcomes. |
| 3. Connect the streaming providers and tools | 45–60 min | Wire speech recognition, turn detection, the model, speech synthesis, and the shared COD tools through server-side adapters. Record provider versions and settings. | The full fixture conversation streams and produces the expected decision and synthesized response. |
| 4. Make turn cancellation explicit | 35–50 min | Use generation identifiers to stop obsolete synthesis and playout and disregard late tool results after interruption. Test provider reconnect, disconnect, and safe termination. | An interrupted turn leaves measurable evidence and cannot deliver stale audio or apply a stale decision. |
| 5. Measure the approved staging run | 35–50 min | Replay the shared smoke cases. Capture frame bytes, buffer behavior, event-loop load, recovery, turn stages, and metered usage. Record any provider mismatch with V1. | Local and staging artifacts validate and make orchestration overhead and runtime behavior comparable. |

**Done when** the custom pipeline produces an equivalent tool and cancellation flow on the target runtime, or the report describes the runtime blocker and remaining checks. Record exact commands and cleanup with the artifact bundle. [D-16 candidate handoff](d16-implementation-plan.md#candidate-handoff)
