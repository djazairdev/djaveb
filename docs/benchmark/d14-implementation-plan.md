# D-14 V5 self-hosted LiveKit reference implementation plan

V5 establishes a self-hosted WebRTC reference using LiveKit Server and Agents on a local server or approved test VM. Reuse the V0 known signals and D-04 COD fixtures. Align speech providers and settings with the Cloudflare candidates wherever possible. [D-03 plan](d03-implementation-plan.md) · [D-04 plan](d04-implementation-plan.md) · [D-09 baseline](d09-implementation-plan.md)

Confirm G0 sign-off and the run's authorized resources and budget before starting. Replay D-04's versioned spoken development clips for the conversation checks. Put the prototype in `experiments/v5-livekit-reference/` and record pinned Server, Agents, and SDK versions, the deployment topology, and the host resources available to the test. [G0 sign-off and fixture handoff](d04-implementation-plan.md#g0-sign-off)

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Pin the reference stack | 30–45 min | Verify supported installation, component licenses, signaling and media networking, UDP/TURN options, and audio-track APIs against D-02 findings. | The README identifies the tested topology, versions, and exact setup commands. |
| 2. Set up private rooms and agent access | 35–50 min | Scope short-lived credentials to the test room and participants. Configure the approved host and media paths, then verify that rooms, agents, and credentials can be cleaned up. | Authorized participants connect, and unrelated credentials cannot access the test session. |
| 3. Verify PCM input and output | 35–50 min | Publish known signals with the documented track API and read received audio into the fixture harness. Record sizes, formats, resampling, and direction-specific delay where measurable. | The harness validates the expected signal on both media paths and records which network path was used. |
| 4. Run the equivalent COD flow | 40–60 min | Connect the same script, providers, and tools. Exercise interruption and safe recovery. Record provider or model differences that affect comparability. | Confirmation, abstention, and barge-in cases produce the expected outcome or actionable failure evidence. |
| 5. Record hosting and operational costs | 25–40 min | Capture host CPU and memory, traffic, relay usage, reconnect behavior, and resource closure. Separate infrastructure and operating effort from speech-provider usage. | The bundle shows how to reproduce the reference and compare its media, conversation, and cost measurements. |

**Done when** the host runs the equivalent reference conversation and exports measured performance and cost inputs. Label the host, network path, scope, and untested scale assumptions. [D-16 candidate handoff](d16-implementation-plan.md#candidate-handoff)
