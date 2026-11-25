# D-15 V6 real-time speech and conditional V7 implementation plan

V6 tests a supported real-time speech-to-speech provider against the cascaded pipelines. Start after V0. Run V6 only within the approved provider, data-handling, and spend scope. Use V7 to investigate a specific Pipecat question if V4 fails or produces evidence that warrants it. [D-03 plan](d03-implementation-plan.md) · [D-04 plan](d04-implementation-plan.md) · [D-09 baseline](d09-implementation-plan.md) · [V4 plan](d13-implementation-plan.md)

Confirm G0 sign-off and the run's authorized resources and budget before starting either prototype. Replay D-04's versioned spoken development clips for the conversation checks. Put V6 in `experiments/v6-realtime-provider/` and any justified V7 work in `experiments/v7-optional-pipecat-wss/`. Pin versions and keep runs and outcomes separate by candidate ID. [G0 sign-off and fixture handoff](d04-implementation-plan.md#g0-sign-off)

## V6 real-time speech provider

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Verify one eligible provider | 30–45 min | Check the official real-time API for audio I/O formats, Darija/French evaluation scope, tool calls, cancellation, quotas, billing units, and retention. Confirm D-03 approvals and spend limits. Check gateway compatibility only where the provider and gateway document the protocol. | An eligible provider and pinned API version are recorded, or V6 has a justified `BLOCKED` or `NOT_RUN` status. |
| 2. Build a server-mediated session | 40–60 min | Create an authenticated session that streams the shared fixture audio, adapts to the provider formats, and enforces duration and resource limits. Keep provider credentials on the server. | A known signal verifies framing and the returned audio reaches the fixture client. |
| 3. Map provider events to the shared tools | 35–50 min | Preserve `get_order` and `submit_decision` schemas, validate provider tool events, and correlate turn IDs. Exercise a confirmation and a required abstention. | V6 yields compatible structured results with enough trace data to diagnose failures. |
| 4. Measure interruption and usage | 35–50 min | Exercise interrupted output, safe recovery, disconnect, and cleanup. Capture timing at the receiving endpoint and record billed unit types and counts. | The comparison records response timing, stale output behavior, cost inputs, and any tool or language gaps. |
| 5. Export the controlled comparison | 25–35 min | Use the same fixtures, evaluation rules, and comparable test conditions. Identify model, voice, or pipeline differences and label the result as bundled-system performance where appropriate. | D-16 can compare V6 fairly or reproduce the reason it could not run. |

## V7 follow-up

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Use V4 evidence to justify one variant | 20–25 min | Choose direct WebSocket to examine SFU overhead, or a supported container runtime to examine a Python Workers compatibility limit. Confirm scope and cost if the variant needs a new deployment. | A single testable question and the variables to hold constant are documented, or V7 is `NOT_RUN` with a reason. |
| 2. Run the smallest relevant comparison | 45–60 min setup | Reuse the Pipecat pipeline, providers, and fixtures wherever supported. Record every changed component and repeat the V4 checks relevant to the question. | The evidence shows which constraint changed and what remains unresolved. |

**Done when** V6 has a controlled result or justified status, and V7 has either comparable evidence for its stated question or a documented reason for skipping it. [D-16 candidate handoff](d16-implementation-plan.md#candidate-handoff)
