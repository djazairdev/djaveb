import { test } from 'node:test';
import { root, scenarioCollection, developmentFixtureIds, coverageMetadata, buildArtifacts, validManifest, costRecord, syntheticProviderAuthorization, candidateRow, assert, readFile, resolve, assertCanRunG0, parseG0Record, validateG0Record, validateRunManifest } from './d04-contract-support.mjs';

test('G0 approval gate accepts the recorded development scope and rejects holdout', async () => {
  const g0Markdown = await readFile(resolve(root, 'docs/benchmark/g0-approval.md'), 'utf8');
  const approved = parseG0Record(g0Markdown);
  const approvedNow = Date.parse('2026-11-26T12:00:00+01:00');
  assert.deepEqual(validateG0Record(approved, { now: approvedNow }), []);
  assert.equal(approved.status, 'APPROVED');
  assert.equal(approved.approvedSplit, 'development');
  assert.equal(assertCanRunG0(approved, 'development', { now: approvedNow }), true);
  assert.throws(() => assertCanRunG0(approved, 'holdout', { now: approvedNow }), /outside the approved split/);

  const pending = {
    ...approved,
    status: 'PENDING',
    approvalReference: null,
    approver: null,
    authority: null,
    approvedAt: null,
    expiresAt: null,
    approvedSplit: null,
    localHarnessRunAuthorized: false,
  };
  assert.deepEqual(validateG0Record(pending, { now: approvedNow }), []);
  assert.throws(() => assertCanRunG0(pending, 'development', { now: approvedNow }), /status is PENDING/);

  const hypotheticalApproval = {
    ...approved,
    status: 'APPROVED',
    approvalReference: 'TEST-ONLY-NOT-A-REAL-APPROVAL',
    approver: 'Unit test actor',
    authority: 'Unit test only',
    approvedAt: '2099-01-01T00:00:00.000Z',
    expiresAt: '2099-02-01T00:00:00.000Z',
    approvedSplit: 'development',
    localHarnessRunAuthorized: true,
    limits: { ...pending.limits, attendeeCap: 1, demoCountCap: 1, durationMinutesCap: 5 },
  };
  const fixedNow = Date.parse('2099-01-15T12:00:00.000Z');
  assert.deepEqual(validateG0Record(hypotheticalApproval, { now: fixedNow }), []);
  assert.equal(assertCanRunG0(hypotheticalApproval, 'development', { now: fixedNow }), true);
  assert.throws(() => assertCanRunG0(hypotheticalApproval, 'holdout', { now: fixedNow }), /outside the approved split/);
  assert.deepEqual(validateG0Record(pending, { now: fixedNow }), []);

  assert.match(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-01T00:00:00.000' }, { now: fixedNow }).join('\n'), /timezone-bearing timestamp/);
  assert.match(validateG0Record({ ...hypotheticalApproval, expiresAt: '2099-02-30T00:00:00.000Z' }, { now: fixedNow }).join('\n'), /timezone-bearing timestamp/);
  assert.match(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-01T00:00:00+14:30' }, { now: fixedNow }).join('\n'), /timezone-bearing timestamp/);
  assert.match(validateG0Record(hypotheticalApproval, { now: Date.parse('2098-12-31T23:59:59.999Z') }).join('\n'), /approvedAt must not be in the future/);
  assert.match(validateG0Record(hypotheticalApproval, { now: Date.parse('2099-02-01T00:00:00.000Z') }).join('\n'), /now must be earlier than expiresAt/);
  assert.match(validateG0Record({ ...hypotheticalApproval, expiresAt: hypotheticalApproval.approvedAt }, { now: fixedNow }).join('\n'), /expiresAt must be later than approvedAt/);
  assert.match(validateG0Record(hypotheticalApproval, { now: Number.NaN }).join('\n'), /validation clock must be a finite/);
  assert.deepEqual(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-15T12:00:00.000Z', expiresAt: '2099-01-15T12:01:00.000Z' }, { now: fixedNow }), [], 'approval at the injected current instant is valid while before expiry');
  assert.equal(validateG0Record({ ...hypotheticalApproval, approvedAt: '2099-01-01T03:00:00+03:00' }, { now: fixedNow }).length, 0, 'an ISO timestamp with an explicit offset is accepted');
});


test('approval evidence metadata and observed usage are separate, bounded, and fail closed', () => {
  const baseline = validManifest();
  for (const field of ['externalCalls', 'providerRequests', 'stagingDeployments', 'externalSpendUsd']) {
    const unauthorizedUsage = { ...baseline.usage, [field]: 1 };
    assert.match(validateRunManifest(validManifest({ usage: unauthorizedUsage })).join('\n'), /nonzero usage requires separately documented activity-specific approval evidence/);
  }
  assert.match(validateRunManifest(validManifest({ usage: { ...baseline.usage, localComputeCostUsd: 0.25, localComputeCostMissingReason: null } })).join('\n'), /measured local usage requires separately documented activity-specific approval evidence/);

  const approvedUsage = { externalCalls: 1, providerRequests: 2, stagingDeployments: 1, externalSpendUsd: 1.25, externalSpendMissingReason: null, localComputeCostUsd: 0.25, localComputeCostMissingReason: null };
  const approvedManifest = validManifest({
    runKind: 'benchmark',
    approvalEvidence: syntheticProviderAuthorization(),
    usage: approvedUsage,
    benchmarkContext: { providerVersions: { voiceProvider: '2.4.1' }, transport: 'websocket', networkProfile: 'clean-reference', routeId: 'test-route', missingReason: null },
  });
  assert.deepEqual(validateRunManifest(approvedManifest), []);
  for (const badContext of [
    { ...approvedManifest.benchmarkContext, providerVersions: {} },
    { ...approvedManifest.benchmarkContext, transport: '  ' },
    { ...approvedManifest.benchmarkContext, networkProfile: null },
    { ...approvedManifest.benchmarkContext, missingReason: 'BENCHMARK_CONTEXT_NOT_RECORDED' },
  ]) {
    assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: approvedUsage, benchmarkContext: badContext })).join('\n'), /provider usage requires recorded provider versions, transport, and network profile/);
  }
  assert.match(validateRunManifest(validManifest({
    approvalEvidence: syntheticProviderAuthorization(),
    usage: { ...approvedUsage, externalCalls: 0 },
    benchmarkContext: { ...approvedManifest.benchmarkContext, routeId: null },
  })).join('\n'), /external\/provider usage requires an observed route identifier/);

  const scenario = scenarioCollection.scenarios.find((item) => item.expectedOutcome.disposition === 'confirm');
  const measuredRow = candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields }, {
    benchmarkContext: approvedManifest.benchmarkContext,
    costCurrency: 'USD',
    costAmount: 1.5,
  });
  const measuredCost = costRecord({
    externalSpend: { usd: 1.25, missingReason: null },
    localComputeCost: { usd: 0.25, missingReason: null },
    externalCalls: 1,
    providerRequests: 2,
    stagingDeployments: 1,
  });
  assert.equal(buildArtifacts({ runManifest: approvedManifest, metricRows: [measuredRow], costRecord: measuredCost }).summary.scenarioCount, 1);

  const unknownSpendUsage = { ...approvedUsage, externalSpendUsd: null, externalSpendMissingReason: 'PROVIDER_BILLING_PENDING' };
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: unknownSpendUsage })).join('\n'), /complete runs must have measured external spend/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: { ...unknownSpendUsage, externalSpendMissingReason: 'guess later' } })).join('\n'), /bounded reason when external spend is unknown/);
  const unknownSpendRow = candidateRow(scenario, { disposition: 'confirm', criticalFields: scenario.expectedOutcome.criticalFields }, { benchmarkContext: approvedManifest.benchmarkContext });
  const unknownSpendPlan = { schemaVersion: 1, planType: 'screening', plannedFixtureIds: [scenario.id, ...developmentFixtureIds.filter((id) => id !== scenario.id).slice(0, 9)], repeatsPerFixture: 3 };
  const incompleteUnknownSpend = validManifest({
    runStatus: 'incomplete',
    incompleteReason: 'provider billing is pending',
    approvalEvidence: syntheticProviderAuthorization(),
    benchmarkContext: approvedManifest.benchmarkContext,
    usage: unknownSpendUsage,
    ...coverageMetadata(unknownSpendPlan, [unknownSpendRow]),
  });
  assert.deepEqual(validateRunManifest(incompleteUnknownSpend), [], 'incomplete runs may report unknown spend without treating it as zero or cap-compliant');
  const unknownSpendArtifacts = buildArtifacts({
    runManifest: incompleteUnknownSpend,
    metricRows: [unknownSpendRow],
    costRecord: costRecord({ externalSpend: { usd: null, missingReason: 'PROVIDER_BILLING_PENDING' }, localComputeCost: { usd: 0.25, missingReason: null }, externalCalls: 1, providerRequests: 2, stagingDeployments: 1 }),
  });
  assert.match(unknownSpendArtifacts.costsCsv, /"","PROVIDER_BILLING_PENDING"/);

  for (const [field, value] of [['externalCalls', 3], ['providerRequests', 6], ['stagingDeployments', 2], ['externalSpendUsd', 2.01], ['localComputeCostUsd', 1.01]]) {
    assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization(), usage: { ...approvedUsage, [field]: value } })).join('\n'), /exceeds the recorded activity-specific approval cap/);
  }
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ expiresAt: '2026-11-25T11:00:00.000Z' }), usage: approvedUsage })).join('\n'), /approval evidence must be active at the observed run time/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ approvedSplit: 'holdout' }), usage: approvedUsage })).join('\n'), /approvedSplit: must match the run split/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ permittedProviders: ['otherProvider'] }), usage: approvedUsage, benchmarkContext: approvedManifest.benchmarkContext })).join('\n'), /provider is outside the recorded approval evidence scope/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ permittedRoutes: ['other-route'] }), usage: approvedUsage, benchmarkContext: approvedManifest.benchmarkContext })).join('\n'), /route is outside the recorded approval evidence scope/);
  assert.match(validateRunManifest(validManifest({ dataClassification: 'participant-audio', approvalEvidence: syntheticProviderAuthorization(), usage: approvedUsage })).join('\n'), /only synthetic fixture data is allowed/);
  assert.match(validateRunManifest(validManifest({ approvalEvidence: syntheticProviderAuthorization({ activityId: 'offline-noninteractive-synthetic' }), usage: approvedUsage })).join('\n'), /offline synthetic activity must retain zero external caps/);
});
