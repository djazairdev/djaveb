# D-05 Android public API negative control implementation plan

D-05 establishes the baseline for T0. Use the D-02 source audit and D-03 authorization matrix to document what an ordinary Android app can observe or control during a cellular call and whether public APIs expose digital call audio in either direction. D-05 can begin before D-04 is complete. [D-02 plan](d02-implementation-plan.md) · [D-03 plan](d03-implementation-plan.md) · [PRD T0 requirements](../AI-Voice-Platform-PRD.md#42-experiment-t0--android-telephony-capability-hard-gate)

Record the evidence, negative-control procedure, and handoff in `experiments/t0-android-audio/README.md`. Use a small stock-app test fixture for a physical demonstration if needed after [G0 sign-off](d04-implementation-plan.md#g0-sign-off) and the applicable test approval. Estimates cover active work.

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Extract the public API baseline | 25–35 min | Pull pinned references from D-02. List ordinary app and default-dialer capabilities for call observation, microphone capture, speaker playback, cellular downlink capture (RX), and cellular uplink injection (TX). | Each capability has a source and a documented, upstream-reported, or unverified status. |
| 2. Review the reference projects | 30–45 min | Check the D-02 revisions for stated permissions, supported device evidence, license obligations, and relevant failure reports. Record which T0 claims each source supports. | Findings point to pinned files or releases. Device compatibility claims are scoped to the exact upstream reports. |
| 3. Define the negative control | 30 min | Specify a stock app and supported public APIs for ordinary capture, playback, and call state. Define how to distinguish acoustic pickup and local playback from digital cellular audio, and record unavailable public capabilities. | A reviewer can identify the expected observation and evidence for each direction. |
| 4. Record evidence for the baseline | 30–45 min | Run the stock-app check on an authorized device and consenting test line when available. Otherwise record the documented baseline and mark the physical run `NOT_RUN` with prerequisites and a repeatable procedure. | Observations, documentation findings, and unrun checks have distinct evidence references. |
| 5. Hand off the authorized route | 20–30 min | Identify the candidate route and exact approval scope from D-03. Record unresolved licensing, device, or distribution questions. | D-06 has a testable authorized route or an explicit blocker with the evidence or approval needed to clear it. |

**Done when** the public API restriction is demonstrated or documented, the reference evidence is traceable, and the route or blocker is recorded for [D-06](d06-implementation-plan.md). An expected negative result establishes the stock-app baseline. The positive RX, TX, and duplex tests belong to D-06.
