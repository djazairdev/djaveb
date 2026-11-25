# D-02 technical evidence audit implementation plan

D-02 follows the minimal Nx workspace setup in D-01. It produces `docs/benchmark/d02-evidence-register.md`, with a source-backed assessment of the telephony and voice-stack candidates and the provisional provider matrix for G0 review. D-03 uses the register to identify authorization questions. D-04 uses it to design the benchmark. See the [PRD roadmap](../AI-Voice-Platform-PRD.md#19-roadmap-and-implementation-backlog).

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Set up the register | 20 min | Define fields for claim, candidate, official source, version or commit, date checked, and follow-up. | Each claim can be marked **documented**, **upstream-reported**, **unverified**, or **needs experiment**. |
| 2. Check Android's public API boundary | 30 min | Read Android's audio-capture and Telecom documentation. Record what a stock app and a default dialer can do, covering cellular receive and transmit separately. | The documented baseline is clear enough to design T0's negative control. |
| 3. Audit Shizuku and the reference app | 45–60 min | Pin the inspected revisions. Review source, release notes, licenses, stated permissions, and device reports. | Each claim points to a file, release, or issue. Reported device results are attributed to upstream. |
| 4. List supported telephony alternatives | 30 min | Identify documented SIP/PBX or hardware candidates for T1. Collect evidence about media access, caller ID, and line requirements. | Each candidate has a source and a short list of questions for the carrier or device vendor. |
| 5. Audit Cloudflare direct WebSocket | 30–45 min | Read the Agents voice docs, the official example, and Workers and Durable Objects limits. | V1 and V2 each have documented audio formats, lifecycle constraints, and open questions. |
| 6. Audit Cloudflare Realtime SFU | 30–45 min | Read the SFU and media-adapter docs and inspect the official audio example. | V3 has a documented media path in both directions, including formats and adapter cleanup requirements. |
| 7. Audit Pipecat on Workers | 30–45 min | Pin the example revision and inspect its Python dependencies and runtime requirements. | V4 has a list of dependencies to verify in staging and a clear condition for considering V7. |
| 8. Audit the LiveKit reference stack | 30–45 min | Check LiveKit Server, Agents, and Android SDK docs for media APIs, hosting, and networking. | V5 has documented PCM input and output options, hosting requirements, and component licenses. |
| 9. Draft the provider matrix | 30–45 min | List the candidate speech recognition, language model, speech synthesis, and real-time speech providers. Record candidate fit, current documented models and interfaces, runtime and regional limits, billing units, data handling, and which checks remain open. | D-03 can identify what processing needs approval. D-04 can identify which providers and settings might be shared across candidates. |
| 10. Write the handoff | 30 min | Summarize the gaps and assign each to D-03, D-04, or a named experiment. | Every open question has a next action, and all source links and version pins have been checked. |

Start with task 1. Then take the Android and cloud voice reviews in either order. The Android findings feed D-03's authorization questions. The cloud findings feed D-04's fixtures and measurement definitions for audio formats, interruption timing, reconnect behavior, and billable usage.

D-02 is complete when the evidence register and provider matrix are ready for review and every unresolved claim has an explicit follow-up. Carry both into the [G0 review](d04-implementation-plan.md#g0-sign-off).
