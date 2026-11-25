# D-09 V0 PCM loopback implementation plan

D-09 builds the local V0 echo baseline from the locked D-04 fixtures and benchmark harness. Start after G0 sign-off and confirm the approved local synthetic scope from D-03. Run synthetic PCM through a local loopback so later candidates can reuse verified framing, timing, and reporting. This test can run independently of the telephony route decision. [D-03 plan](d03-implementation-plan.md) · [G0 sign-off](d04-implementation-plan.md#g0-sign-off) · [PRD voice candidate matrix](../AI-Voice-Platform-PRD.md#44-voice-and-media-candidate-matrix-mandatory)

Put the experiment in `experiments/v0-loopback/`. Keep the reusable fixture and metrics schemas in D-04's shared harness. Record exact commands, versions, configuration, and results in the experiment README and report.

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Create the local experiment target | 25–30 min | Add Nx run and test targets and pin the D-04 fixture version. Document the hypothesis and prerequisites. | A developer can discover and run V0 locally with the existing workspace toolchain. |
| 2. Build the PCM echo path | 30–45 min | Read known-signal fixture frames, validate the declared format, echo them through a bounded local buffer, and collect them at the receiving side. | A clean run preserves the frame order, sample count, and expected samples. |
| 3. Validate the signal and failure paths | 30–45 min | Test the clean path and malformed data, missing or reordered frames, full buffers, and early termination. Verify cleanup and use a known injected delay to check timing accuracy. | Expected signals pass, bad runs fail visibly, and the timing check detects the controlled delay. |
| 4. Add timing and export | 30–45 min | Timestamp send and receipt with the same monotonic clock, tie frame measurements to a run and fixture, and export the D-04 artifact format. Label local round-trip delay and mark voice, provider, and billing fields that have no measurement. | The manifest, redacted metrics, and summaries validate, with measured values distinguishable from unavailable values. |
| 5. Run the baseline twice | 30–45 min | Run from a fresh install with the same fixture versions and settings. Collect at least 100 timed signal returns per reported run, and report p50, p95, and sample counts. | Both runs validate the signal and produce comparable artifacts. Report any timing variation with the recorded environment. |
| 6. Publish the handoff | 20–30 min | Record the G0 approval reference, fixture version, artifact hashes, raw evidence references, exact commands, known limitations, and a `PASS` or `FAIL` against the local baseline checks. | D-10 through D-15 can confirm approval and reuse the run format, timing hooks, and signal validation alongside D-04's spoken development clips. |

**Done when** V0 demonstrates repeatable known-signal validation and produces reproducible media-path measurements through Nx. Report local loopback latency as its own baseline. End-to-end voice-turn and cellular measurements come from their respective experiments. [PRD benchmark artifacts](../AI-Voice-Platform-PRD.md#54-required-benchmark-artifacts)
