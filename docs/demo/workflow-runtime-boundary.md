# Workflow runtime boundary

## Current domain runner

`libs/domain/src/workflows/runtime.ts` is a pure, synchronous interpreter for the bounded core node registry. Its `WorkflowRunRecord` statuses describe local executor progress; they are not the product API lifecycle. `trigger.manual` describes how a run was initiated. It records a manual start after the supplied graph and input validate; it does not establish the identity of the caller, consent to a call, authorization to contact a destination, or permission to use a device.

The synchronous core registry includes `trigger.manual`, `logic.condition`, `logic.switch`, and `control.end`. The bounded async contract registry also knows the schemas for fictional-record operations, structured extraction, and `voice.call`, but supplies no default provider executor. A valid call workflow fails closed with `EXECUTOR_MISSING` unless a trusted server explicitly injects an executor; test-only executors stay in test files. The domain command schema rejects additional caller-supplied authorization fields, including boolean claims.

## Versioned product API contract

`libs/domain/src/workflows/api-run-contract.ts` defines `WorkflowApiRunSnapshotV1Schema` for product responses, with workflow/run identity, a versioned product lifecycle, and optional final result or safe failure code. Its statuses and explicit transition rules are distinct from the local `WorkflowRunStatusSchema` and `WorkflowRunRecord`. `WorkflowCallAttemptStatusSchema` separately describes call attempt states.

This file defines schemas and transition legality only. It does not map executor records into API snapshots, persist lifecycle state, or expose an endpoint. A08 owns that orchestration mapping and protected API integration; it must preserve uncertainty for interrupted side effects and must not infer authorization from the executor record.

## Required product API gate

Mobile and dashboard clients must not invoke the domain runner as an authorization boundary. A future protected Hono API must authenticate the caller and verify current policy before starting a product run. For outbound calls, that policy must verify destination eligibility, explicit local user intent, selected device, consent, run binding, rate/quota limits, and a fresh single-use authorization. The API must atomically consume that authorization before dispatch, reject expiry/replay/mismatched run-device-destination values, and expose only actual run state from the authorized runtime.

Neither the manual trigger node nor a request-body flag, client assertion, or reusable credential substitutes for that protected API check. Until the real `voice.call` executor, normalized result contract, and protected run API exist and pass their gates, W10b stays blocked and templates stay unavailable for calls.
