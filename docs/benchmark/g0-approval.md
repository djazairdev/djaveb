# G0 approval record — D-04 offline synthetic validation demo

**Status: PENDING. This document is not approval to run the demo or harness.**

The founder selected a pre-incorporation, offline, non-interactive synthetic demo for idea validation. That product-scope decision does not approve G0. D-03 requires the Product owner to set exact numeric attendee, demo-count, and duration caps and record written approval before any harness/demo execution. No approver, authority, approval reference, approval date, expiry, or numeric caps are currently recorded.

Current boundary: generated synthetic orders, scripts, and non-speech PCM only; no real customer data, phone numbers, participant speech, microphone, participant interaction, external provider requests, calls, staging deployment, or external spend. Local compute cost is unmetered, not asserted as zero. Payment acceptance and live customer activity remain outside this scope.

The structured record below is consumed by the local smoke-command gate. Do not change `status` to `APPROVED` or populate approval fields unless the founder records an actual written decision and the exact scope. A tool test with a hypothetical approved object is not an approval.

```json
{
  "schemaVersion": 1,
  "status": "PENDING",
  "scopeId": "offline-noninteractive-synthetic",
  "founderScopeDecisionDate": "2026-11-25",
  "approvalReference": null,
  "approver": null,
  "authority": null,
  "approvedAt": null,
  "expiresAt": null,
  "approvedSplit": null,
  "localHarnessRunAuthorized": false,
  "holdoutAuthorized": false,
  "limits": {
    "attendeeCap": null,
    "demoCountCap": null,
    "durationMinutesCap": null,
    "externalCalls": 0,
    "providerRequests": 0,
    "stagingDeployments": 0,
    "externalSpendUsd": 0,
    "localComputeCost": "unmetered"
  }
}
```

## Decision items to complete

The Product owner must record exact attendee cap, total demo-count cap, maximum duration per demo, the approved split (`development` only by default), and whether local harness execution is included. The approval record must then contain an approval reference, named approver and authority, approval timestamp, future expiry, and explicit holdout authorization only if holdout is approved. External calls, provider requests, staging deployments, and external spend remain zero for this selected scope.

Even after G0, this approval would cover only the offline synthetic scope it names. Interactive/participant/cloud demos, physical devices, telephony tests, provider use, payments, customer data, or deployment require separate D-03 review/authorization. See [D-03 authorization packet](../compliance/d03-test-authorization.md) and the [D-04 plan](d04-implementation-plan.md).
