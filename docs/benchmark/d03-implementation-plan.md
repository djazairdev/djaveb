# D-03 test authorization implementation plan

D-03 uses the D-02 evidence register to prepare a legal, carrier, privacy, and distribution question packet and a test authorization plan. The owner-approved test boundaries are an input to D-04. [D-02 plan](d02-implementation-plan.md) · [PRD release conditions](../AI-Voice-Platform-PRD.md#14-security-privacy-and-legal-release-conditions)

Save the packet and test authorization matrix together in `docs/compliance/d03-test-authorization.md`. Keep sensitive evidence in restricted storage and link to it from the packet. The estimates below cover preparation and review work. External response times depend on the reviewers.

| Task | Estimate | Work | Done when |
|---|---:|---|---|
| 1. Collect the open questions | 20 min | Pull the relevant D-02 findings into a table with a PRD gate, question, responsible reviewer, evidence needed, and status. | Each question has an owner and an explicit next action. |
| 2. Draft telecom and equipment questions | 30 min | Ask what classification applies and which line owners/carriers can authorize the approved Shizuku test call; identify device, app, and distribution questions for the Android route. Mark SIP/PBX, telecom gateway, and accessory questions as historical D-07 research, not active fallback work. | LEG-01, LEG-02, and LEG-05 identify the written answers needed for the selected Shizuku route and its line, without treating D-07 as an active route. |
| 3. Draft distribution and licensing questions | 30 min | Describe the proposed Android access and distribution routes. Use D-02 source and license findings to flag dependency obligations and questions for review. | LEG-04 and LEG-08 questions are tied to specific components and proposed uses. |
| 4. Map data and draft privacy questions | 30–45 min | Trace synthetic fixtures, consented audio, transcripts, and metadata across device, hosting, providers, logs, and storage. Ask about permitted processing, transfer, retention, deletion, and provider access. | LEG-03 and LEG-06 questions cover each intended data flow and name the owner of the answer. |
| 5. Define contact and participant rules | 25 min | Draft the test disclosure, consent procedure, opt-out handling, approved destinations, and stop conditions. | LEG-07 questions and a proposed procedure are ready for review. |
| 6. Build the test authorization matrix | 30 min | List local synthetic runs, consented microphone runs, physical Android tests, carrier or hardware tests, and staging deployments. For each, specify permitted data, environment, participants or lines, cost and volume limits, required approvals, and evidence location. | Each activity can be marked approved, pending, or blocked for a named scope. |
| 7. Review and hand off | 30 min | Record the owner's decision and scope for each activity. Pass D-04 the approved fixture sources, recording and storage rules, log fields, and any limits on running the harness. | [D-04](d04-implementation-plan.md#d-03-handoff) can identify which activities are approved and which require a separate decision before execution. |

## D-04 handoff

Record the approval reference, scope, and any expiry for each permitted test activity. Name where the fixture and run evidence may live, what may appear in version control or logs, and which limits the harness must enforce. Mark unapproved activities as pending or blocked and identify what would change their status. Confirm that D-04's proposed fixture sources and output fields fit the approved scope. [D-04 implementation plan](d04-implementation-plan.md)

**Done when** the owner has reviewed the packet and approved the initial experimental boundaries. Include the approval references in the [G0 review](d04-implementation-plan.md#g0-sign-off). Physical, carrier, and deployment activities require approval for their specific scope. Live customer calling remains gated by the PRD.
