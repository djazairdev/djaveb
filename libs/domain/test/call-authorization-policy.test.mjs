import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateCallAuthorizationPolicy, getUnavailableQuota } from '../src/workflows/index.ts';

test('A07a denies calls until every owner policy and live capability gate is resolved', () => {
  assert.deepEqual(evaluateCallAuthorizationPolicy(), {
    authorized: false,
    reasons: [
      'OWNER_POLICY_UNAPPROVED',
      'DESTINATION_ELIGIBILITY_UNAVAILABLE',
      'CONSENT_EVIDENCE_MISSING',
      'QUIET_HOURS_POLICY_UNAPPROVED',
      'LOCAL_INTENT_REQUIRED',
      'DEVICE_CAPABILITY_UNVERIFIED',
      'CALL_ROUTE_UNAVAILABLE',
      'QUOTA_UNAVAILABLE',
    ],
  });
});

test('A07 exposes no call allowance or spend while no quota policy is approved', () => {
  assert.deepEqual(getUnavailableQuota(), {
    status: 'unavailable',
    availableUnits: 0,
    reason: 'QUOTA_UNAVAILABLE',
  });
});
