# D-07 authorized telephony fallback implementation plan

D-07 runs T1 with an authorized Algerian carrier SIP or hosted PBX route, approved FXO or certified cellular gateway, or approved standard accessory. Use D-03's scope and D-04's known signals and measurements. Candidate scoping can overlap with D-06. Physical or carrier testing requires G0 sign-off and the applicable test and cost approvals. [D-03 plan](d03-implementation-plan.md) · [G0 sign-off](d04-implementation-plan.md#g0-sign-off) · [PRD T1 requirements](../AI-Voice-Platform-PRD.md#43-experiment-t1--supported-alternative-telephony)

Put the procedure, comparison, and redacted run report under `experiments/t1-telephony-fallback/`. Estimates cover active work. Provider responses, equipment procurement, and test scheduling have separate lead times.

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Shortlist documented routes | 30 min | Use D-02's evidence and D-03's questions to list available interfaces, test trunk or hardware needs, and candidate carrier and equipment requirements. Pick one feasible route for the first test. | The chosen route has a documented interface, test owner, and a list of unresolved prerequisites. |
| 2. Confirm approval and cost scope | 25–30 min | Verify written authorization for the named test trunk or test hardware, line, destinations, caller ID, supported purposes, and spend and volume limits. | The route has the required approval references or an explicit blocker before setup. |
| 3. Prepare the test connection | 30–45 min | Document the supported media interface and adapter, versions, scoped credentials, setup, and teardown. For SIP, identify the component that terminates SIP and bridges the chosen media path. | The procedure can be repeated on the approved setup and keeps secrets out of the evidence. |
| 4. Verify calling and media | 45–60 min setup | Check outbound and supported inbound call handling, authorized caller ID, media formats, digital RX and TX, and duplex using the D-04 signals. Capture measured latency and sample counts. | Each capability has a measured result or an explicit unsupported, blocked, or untested status. |
| 5. Exercise reliability and handoff | 30–45 min setup | Check disconnect, reconnect or safe termination, cleanup, and supported human handoff. Document onboarding steps and support effort. | Each case has an expected outcome, observed behavior, and recovery instructions or a documented limitation. |
| 6. Compare costs and report | 30–45 min | Record per-line cost, relevant usage charges, equipment and support costs, setup effort, and operator constraints. Label quotes, estimates, and observed costs. | D-08 has a comparable T1 result or a blocker, plus the cost and workflow inputs needed to assess merchant ROI. |

**Done when** at least one fallback has been tested with approved equipment or a test trunk, or the report identifies the specific blocker and remaining evidence. Send the results to [D-08](d08-implementation-plan.md) with any material differences from [D-06](d06-implementation-plan.md).
