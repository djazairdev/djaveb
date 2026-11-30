# D-13 V4 Pipecat on Cloudflare Python Workers implementation plan

V4 checks whether the official Pipecat example can run an equivalent COD voice session on a Python Worker and Durable Object with Realtime SFU. Start after V0. Use the same fixtures as the other candidates and the isolated deployment scope from D-03. [D-03 plan](d03-implementation-plan.md) · [D-04 plan](d04-implementation-plan.md) · [D-09 baseline](d09-implementation-plan.md)

Confirm G0 sign-off and the run's authorized resources and budget before starting. Replay D-04's versioned spoken development clips for the conversation checks. Put the prototype in `experiments/v4-pipecat-cloudflare/` with its own pinned dependencies and lockfile. Use Nx targets for the Python build, test, and approved deployment commands. [G0 sign-off and fixture handoff](d04-implementation-plan.md#g0-sign-off)

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Pin the example and inspect imports | 30–45 min | Record the official example revision, Python compatibility settings, `pywrangler` version, Pipecat, providers, VAD, and native or FFI packages. Check which imports must be verified in the deployed runtime. | Each at-risk dependency has a named compatibility check. |
| 2. Build and run the smallest deployed example | 35–55 min | Run local checks, then use authorized staging to verify a private Python Worker and Durable Object can start and exchange audio through the SFU. Capture build, import, and runtime errors. | The target runtime handles known-signal audio or produces a reproducible blocker with versions and exact errors. |
| 3. Add the shared tools and script | 40–55 min | Consume the D-04 versioned fixture and tool schemas through Python. Configure equivalent providers and record any necessary divergence in VAD, model, or voice. | The flow validates the same expected fields, decisions, and abstentions as the other candidates. |
| 4. Exercise streaming and recovery | 35–50 min | Test async provider streams and outbound connectivity, interruption, cancellation, disconnect, and cleanup. Measure CPU, memory, cold start, and active session resource use where observable. | The report identifies measured runtime limits, resource cleanup behavior, and remaining gaps. |
| 5. Export evidence and assess V7 | 25–35 min | Capture the staging result, raw evidence and usage artifacts, setup and teardown commands, and unsupported dependencies if any. State which variable a V7 follow-up could isolate. | D-16 has comparable results or a precise blocker. D-15 can tell whether a direct WebSocket or container variant is justified. |

**Done when** a deployed equivalent run produces the required evidence, or the report records the exact blocker, remaining checks, and the most useful V7 follow-up. [D-15 V7 criteria](d15-implementation-plan.md#v7-follow-up) · [D-16 candidate handoff](d16-implementation-plan.md#candidate-handoff)
