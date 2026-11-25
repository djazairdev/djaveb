# D-08 G1 telephony decision implementation plan

D-08 turns the T0 and T1 results into `docs/adr/001-authorized-telephony-media-route.md`. Compare the tested Android and fallback routes with the approval scope from D-03. [D-03 plan](d03-implementation-plan.md) · [D-06 plan](d06-implementation-plan.md) · [D-07 plan](d07-implementation-plan.md) · [PRD ADR register](../AI-Voice-Platform-PRD.md#191-adr-register)

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Collect evidence from both experiments | 20–30 min | Gather RX/TX and duplex results, completion counts, failure and recovery evidence, compatibility, setup cost, and applicable approval references. Include `BLOCKED` and `NOT_RUN` outcomes. | Every claim links to a scoped result and its source. |
| 2. Check each route against G1 | 30 min | Review authorized access, duplex, safety, recovery, supportability, and distribution. For Android, apply the T0 completion threshold and scope any pass to the tested SKU, build, and carrier configuration. | Each route has a supported recommendation, a failed gate, or a specific evidence gap. |
| 3. Compare viable options | 25–35 min | Compare operational effort, onboarding, per-line costs, and remaining constraints. If only T1 is viable, describe the pivot and the merchant ROI assumptions to recheck. | The proposed route and fallback are supported by the evidence. If no route qualifies, document a no-go or the dependency that must be resolved before review. |
| 4. Draft ADR-001 | 30 min | Write the context, alternatives, decision, constraints, evidence, consequences, fallback, and conditions for revisiting the decision. Mark it `proposed` and record any remaining licensing or distribution requirements. | The ADR makes clear which route, devices, and scope the evidence supports, and which questions remain open. |
| 5. Record the owner decision | 20–30 min | Present the ADR and record the owner's decision, approval date, scope, and next actions. | The accepted decision records its approver and evidence. A pending decision retains its proposed status and lists what is needed. |

**Done when** the product owner has recorded a G1 decision to proceed on an authorized route, pivot, or stop. If evidence or approval is pending, record the blocker and owner while the ADR remains proposed. [D-09](d09-implementation-plan.md) can proceed independently with synthetic audio. [PRD release gates](../AI-Voice-Platform-PRD.md#3-scope-and-release-gates)
