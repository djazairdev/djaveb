# G0 approval record — D-04 offline synthetic validation demo

**Status: APPROVED for the exact development-only scope below.** Approval was recorded by the Founder/Product Owner on 2026-11-26. It does not authorize activity outside this scope.

The approved scope permits local D-04 harness execution and offline, non-interactive demos using generated synthetic orders, scripts, and non-speech PCM. Limits: at most 5 observers per demo, 3 demos total, and 20 minutes per demo. Approval expires 2026-12-10 at 23:59 Africa/Algiers time. Development split only; holdout is not authorized.

No microphone, participant input, recording, transcription, data collection, physical device, phone call, external provider request, staging deployment, network service, or external spend is authorized. Local compute is unmetered. Payment acceptance and live customer activity remain outside this scope. Any change requires a separate written review and approval before execution.

The approval reference records the written decision in this workspace. A manifest reference or passing test is not itself authorization. The smoke-command gate checks the structured record below before selecting fixtures or writing artifacts.

```json
{
  "schemaVersion": 1,
  "status": "APPROVED",
  "scopeId": "offline-noninteractive-synthetic",
  "founderScopeDecisionDate": "2026-11-25",
  "approvalReference": "G0-D04-2026-11-26-01",
  "approver": "Yagoub Amine",
  "authority": "Founder and Product Owner",
  "approvedAt": "2026-11-26T09:58:12+01:00",
  "expiresAt": "2026-12-10T23:59:00+01:00",
  "approvedSplit": "development",
  "localHarnessRunAuthorized": true,
  "holdoutAuthorized": false,
  "limits": {
    "attendeeCap": 5,
    "demoCountCap": 3,
    "durationMinutesCap": 20,
    "externalCalls": 0,
    "providerRequests": 0,
    "stagingDeployments": 0,
    "externalSpendUsd": 0,
    "localComputeCost": "unmetered"
  }
}
```

## Scope extensions still pending

This G0 decision covers only the offline synthetic development scope. Interactive or feedback-collecting demos, participant speech, microphone use, provider requests, cloud or staging deployment, physical devices, telephony, holdout fixtures, customer data, and payments each require separate review and written authorization. See the [D-03 authorization packet](../compliance/d03-test-authorization.md) and [D-04 plan](d04-implementation-plan.md).
