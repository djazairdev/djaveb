# Mandatory Multi-Agent Engineering Protocol

The primary agent is responsible for coordinating implementation and verification.

For every nontrivial implementation task:

1. Delegate requirements analysis and architectural investigation to the `architect` agent.
2. Implement the complete specification using the `implementer` agent or the primary agent.
3. Delegate an independent implementation audit to the `reviewer` agent.
4. Delegate executable acceptance testing to the `verifier` agent.
5. Wait for all required agents to complete their assigned responsibilities.
6. Resolve every valid critical or high-severity finding.
7. Repeat independent review and verification after corrections.

For architectural decisions requiring empirical evidence, invoke the `benchmark` agent before selecting an implementation.

The implementation agent must not be the sole authority determining whether its own implementation is complete.

Do not skip required agents to save time, tokens, or computational resources.

Do not substitute a self-review for an independent review.

A task must not be marked complete unless all applicable quality gates pass.

When verification is impossible because of missing hardware, credentials, permissions, or infrastructure, report the task as BLOCKED or PARTIALLY VERIFIED.

Never interpret passing existing tests as sufficient proof of specification completeness.