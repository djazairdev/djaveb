# D-12 V3 Cloudflare Agents with Realtime SFU implementation plan

V3 tests a WebRTC path with Realtime SFU and an Agents voice pipeline. Start after V0 and align the script and providers with V1 where possible. Use a fixture client for the first runs. Native Android WebRTC compatibility can be assessed separately within the approved device scope. [D-03 plan](d03-implementation-plan.md) · [D-04 plan](d04-implementation-plan.md) · [D-09 baseline](d09-implementation-plan.md) · [V1 comparison](d10-implementation-plan.md)

Confirm G0 sign-off and the run's authorized resources and budget before starting. Replay D-04's versioned spoken development clips for the conversation checks. Put the prototype in `experiments/v3-cloudflare-agents-sfu/`. Use a private deployment of the official example as a starting point and keep SFU credentials server-side. [G0 sign-off and fixture handoff](d04-implementation-plan.md#g0-sign-off)

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Pin the SFU and adapter contract | 30–45 min | Check the official example and media-adapter docs. Record track ownership, publish/subscribe permissions, framing, adapter formats, TURN setup, and any documented constraints. | The README diagrams the two media directions and cites exact versions or revisions. |
| 2. Secure the private session | 35–50 min | Add authenticated session creation and short-lived scoped access. Validate peer and track permissions, bound the session, and reject attempts to access another test session. | Two isolated sessions cannot publish or subscribe across each other's scopes. |
| 3. Prove bidirectional audio | 45–60 min | Connect the WebRTC client and separate ingest and return adapters. Verify the adapter PCM format, including the PRD's 48 kHz stereo assumption, and test conversion to and from the engine format. | V0 known signals arrive at the intended sink in each direction with recorded formats, levels, and delay. |
| 4. Run the equivalent voice flow | 35–50 min | Add the same script, tools, provider settings, and cancellation behavior used for the comparison. Track response audio at the receiving endpoint. | Shared confirmation, abstention, and barge-in cases produce comparable evidence. |
| 5. Check recovery, cleanup, and cost | 35–50 min | Drop and restore the client connection, inspect restart or safe termination, and verify track and adapter closure. Record codec delay, adapter bytes, and SFU and TURN usage. | The experiment proves secure bidirectional operation and cleanup on approved staging, with each measurement tied to a run. |

**Done when** the staging run demonstrates both media directions, access controls, valid conversion, and cleanup. Record the Android client compatibility evidence separately if tested and carry unresolved limits into the benchmark. [D-16 candidate handoff](d16-implementation-plan.md#candidate-handoff)
