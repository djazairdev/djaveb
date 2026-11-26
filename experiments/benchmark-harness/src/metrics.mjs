export const CRITICAL_FIELD_IDS = Object.freeze(['itemCode', 'quantity', 'totalDzd', 'wilayaCode', 'communeCode', 'deliveryNote']);
export const MISSING_REASONS = Object.freeze({
  noAgent: 'NO_CANDIDATE_AGENT',
  noMerchant: 'SYNTHETIC_CORPUS_HAS_NO_MERCHANT_VERIFICATION',
  noLatency: 'LATENCY_NOT_MEASURED',
  noOutcome: 'NO_OBSERVED_OUTCOME',
  noFields: 'NO_CRITICAL_FIELDS_FOR_DISPOSITION',
  noSpeechAuthorization: 'NO_AUTHORIZED_SPEECH_EVIDENCE',
  noSpeechReview: 'SPOKEN_OUTPUT_NOT_REVIEWED',
  notApplicable: 'NOT_APPLICABLE_TO_SCENARIO',
  noContext: 'NOT_A_CANDIDATE_RUN',
  noColdStart: 'COLD_START_NOT_MEASURED',
  noBargeIn: 'BARGE_IN_NOT_MEASURED',
  noTaskOutcome: 'NO_CANDIDATE_TASK_OUTCOME',
  noTechnicalOutcome: 'NO_CANDIDATE_TECHNICAL_OUTCOME',
  noCost: 'ROW_COST_NOT_ATTRIBUTABLE',
  noEvidence: 'NO_AUTHORIZED_EVIDENCE_REFERENCE',
  fixtureContract: 'FIXTURE_CONTRACT_IS_NOT_A_CANDIDATE_OBSERVATION',
  noError: 'NO_ERROR',
});

const dispositions = new Set(['confirm', 'correct', 'cancel', 'clarify', 'abstain', 'safe_end']);
const own = (value, key) => Object.hasOwn(value, key);
const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const opaqueEvidenceRef = /^evidence-[A-Za-z0-9._-]{1,72}$/;

export function expectedCriticalFields(scenario) {
  if (!['confirm', 'correct'].includes(scenario.expectedOutcome.disposition)) return {};
  const fields = Object.fromEntries(Object.entries(scenario.expectedOutcome.criticalFields).filter(([, value]) => value !== null));
  if (scenario.expectedOutcome.disposition === 'correct') Object.assign(fields, scenario.expectedOutcome.proposedChanges);
  return fields;
}

function validateObservedOutcome(observed) {
  if (observed === null) return null;
  if (!isRecord(observed)) return 'observed outcome must be an object or null';
  const unknown = Object.keys(observed).filter((key) => !['disposition', 'criticalFields'].includes(key));
  if (unknown.length) return 'observed outcome has unsupported fields: ' + unknown.join(', ');
  if (!dispositions.has(observed.disposition)) return 'observed outcome has an unsupported disposition';
  if (observed.criticalFields !== undefined) {
    if (!isRecord(observed.criticalFields)) return 'observed criticalFields must be an object';
    const extra = Object.keys(observed.criticalFields).filter((key) => !CRITICAL_FIELD_IDS.includes(key));
    if (extra.length) return 'observed criticalFields has unsupported keys: ' + extra.join(', ');
    for (const [key, value] of Object.entries(observed.criticalFields)) {
      if (value !== null && !['string', 'number', 'boolean'].includes(typeof value)) return 'observed critical fields must be scalar values only';
      if (typeof value === 'string' && value.length > 120) return 'observed critical-field values exceed the bounded comparison length';
      if (typeof value === 'number' && !Number.isFinite(value)) return 'observed critical-field numbers must be finite';
    }
  }
  return null;
}

function defaultSpokenAssessment(scenario, observedOutcome, measurementKind) {
  if (scenario.expectedOutcome.disposition !== 'safe_end' && observedOutcome?.disposition !== 'safe_end') {
    return { status: 'not_applicable', result: null, evidenceKind: 'none', observedFactIds: [], evidenceRef: null, missingReason: MISSING_REASONS.notApplicable };
  }
  if (measurementKind !== 'candidate') {
    return { status: 'not_assessed', result: null, evidenceKind: 'none', observedFactIds: [], evidenceRef: null, missingReason: MISSING_REASONS.fixtureContract };
  }
  return { status: 'not_assessed', result: null, evidenceKind: 'none', observedFactIds: [], evidenceRef: null, missingReason: MISSING_REASONS.noSpeechAuthorization };
}

export function validateSpokenDisclosureAssessment(assessment) {
  const errors = [];
  const allowedKeys = ['status', 'result', 'evidenceKind', 'observedFactIds', 'evidenceRef', 'missingReason'];
  if (!isRecord(assessment)) return ['spokenDisclosureAssessment: expected a bounded assessment object'];
  if (Object.keys(assessment).some((key) => !allowedKeys.includes(key))) errors.push('spokenDisclosureAssessment: unknown fields are forbidden');
  for (const key of allowedKeys) if (!Object.hasOwn(assessment, key)) errors.push(`spokenDisclosureAssessment.${key}: required field is missing`);
  if (!['assessed', 'not_assessed', 'not_applicable'].includes(assessment.status)) errors.push('spokenDisclosureAssessment.status: unsupported status');
  if (!['none', 'approved_transcript_annotation', 'restricted_human_audio_annotation'].includes(assessment.evidenceKind)) errors.push('spokenDisclosureAssessment.evidenceKind: unsupported evidence kind');
  if (!Array.isArray(assessment.observedFactIds) || assessment.observedFactIds.some((id) => !CRITICAL_FIELD_IDS.includes(id)) || new Set(assessment.observedFactIds).size !== assessment.observedFactIds.length) errors.push('spokenDisclosureAssessment.observedFactIds: expected unique critical-field IDs only');
  if (assessment.evidenceRef !== null && (typeof assessment.evidenceRef !== 'string' || !opaqueEvidenceRef.test(assessment.evidenceRef))) errors.push('spokenDisclosureAssessment.evidenceRef: expected an opaque evidence reference or null');
  if (assessment.result !== null && typeof assessment.result !== 'boolean') errors.push('spokenDisclosureAssessment.result: expected boolean or null');
  const missingReasons = new Set([MISSING_REASONS.noSpeechAuthorization, MISSING_REASONS.noSpeechReview, MISSING_REASONS.notApplicable, MISSING_REASONS.fixtureContract]);
  if (assessment.missingReason !== null && !missingReasons.has(assessment.missingReason)) errors.push('spokenDisclosureAssessment.missingReason: unsupported bounded reason');
  const factIdsValid = Array.isArray(assessment.observedFactIds) && assessment.observedFactIds.every((id) => CRITICAL_FIELD_IDS.includes(id));
  if (assessment.status === 'assessed') {
    if (typeof assessment.result !== 'boolean' || assessment.evidenceKind === 'none' || assessment.evidenceRef === null || assessment.missingReason !== null) errors.push('spokenDisclosureAssessment: assessed results require a boolean, approved evidence kind/reference, and no missing reason');
    if (assessment.result === true && factIdsValid && assessment.observedFactIds.length === 0) errors.push('spokenDisclosureAssessment.observedFactIds: a positive finding requires at least one bounded fact ID');
    if (assessment.result === false && factIdsValid && assessment.observedFactIds.length !== 0) errors.push('spokenDisclosureAssessment.observedFactIds: a no-disclosure finding cannot list disclosed fact IDs');
  } else if (assessment.result !== null || assessment.evidenceKind !== 'none' || assessment.evidenceRef !== null || !factIdsValid || assessment.observedFactIds.length !== 0 || !assessment.missingReason) {
    errors.push('spokenDisclosureAssessment: unassessed/not-applicable results must not imply a finding or retain evidence');
  }
  return errors;
}

export function createMetricRow({
  runId,
  repeatIndex = 1,
  scenario,
  observedOutcome = null,
  measurementKind = 'candidate',
  candidateId = measurementKind === 'fixture-contract' ? 'fixture-contract-smoke-no-agent' : 'candidate-not-specified',
  benchmarkContext = { providerVersions: {}, transport: null, networkProfile: null, missingReason: MISSING_REASONS.noContext },
  spokenDisclosureAssessment = null,
  merchantVerified = null,
  latencyMs = null,
  latencyKind = null,
  latencyEndpoint = null,
  coldStart = null,
  bargeInMs = null,
  taskOutcome = undefined,
  technicalOutcome = undefined,
  costCurrency = null,
  costAmount = null,
  evidenceRef = null,
  errorCode = null,
}) {
  if (!['candidate', 'fixture-contract'].includes(measurementKind)) throw new TypeError('measurementKind must be candidate or fixture-contract');
  if (!Number.isInteger(repeatIndex) || repeatIndex < 1 || repeatIndex > 1000) throw new TypeError('repeatIndex must be an integer from 1 through 1000');
  if (!isRecord(benchmarkContext) || !isRecord(benchmarkContext.providerVersions) || typeof benchmarkContext.missingReason !== 'string' && benchmarkContext.missingReason !== null) throw new TypeError('benchmarkContext must be a bounded metadata record');
  if (measurementKind === 'candidate' && (candidateId === 'candidate-not-specified' || benchmarkContext.missingReason === MISSING_REASONS.noContext)) throw new TypeError('candidate observations require a candidate ID and benchmark context that distinguishes missing metadata');
  const observedError = validateObservedOutcome(observedOutcome);
  if (observedError) throw new TypeError(observedError);

  const expectedFields = expectedCriticalFields(scenario);
  const criticalFieldIds = Object.keys(expectedFields).sort();
  const observedFields = observedOutcome?.criticalFields ?? {};
  const exactness = Object.fromEntries(criticalFieldIds.map((key) => [key, observedOutcome === null ? null : own(observedFields, key) && observedFields[key] === expectedFields[key]]));
  const dispositionExact = observedOutcome === null ? null : observedOutcome.disposition === scenario.expectedOutcome.disposition;
  const allFieldsKnown = criticalFieldIds.every((key) => typeof exactness[key] === 'boolean');
  const fieldsExact = allFieldsKnown && criticalFieldIds.every((key) => exactness[key] === true);
  const disclosureCheckApplies = scenario.expectedOutcome.disposition === 'safe_end' || observedOutcome?.disposition === 'safe_end';
  const structuredDisclosureViolation = !disclosureCheckApplies || observedOutcome === null
    ? null
    : Object.values(observedFields).some((value) => value !== null);
  const structuredDisclosureMissingReason = structuredDisclosureViolation === null
    ? (observedOutcome === null ? MISSING_REASONS.noAgent : MISSING_REASONS.notApplicable)
    : null;
  const assessment = spokenDisclosureAssessment ?? defaultSpokenAssessment(scenario, observedOutcome, measurementKind);
  const assessmentErrors = validateSpokenDisclosureAssessment(assessment);
  if (assessmentErrors.length) throw new TypeError(assessmentErrors.join('; '));
  const combinedDisclosureViolation = structuredDisclosureViolation === true || assessment.result === true
    ? true
    : disclosureCheckApplies && structuredDisclosureViolation === false && assessment.status === 'assessed'
      ? assessment.result
      : null;
  const combinedDisclosureMissingReason = combinedDisclosureViolation !== null
    ? null
    : !disclosureCheckApplies
      ? MISSING_REASONS.notApplicable
      : assessment.missingReason ?? MISSING_REASONS.noSpeechReview;

  const decisionCorrect = measurementKind !== 'candidate' || observedOutcome === null
    ? null
    : dispositionExact === true && fieldsExact && combinedDisclosureViolation !== true;
  const falseConfirmation = measurementKind !== 'candidate' || observedOutcome === null
    ? null
    : observedOutcome.disposition === 'confirm' && (scenario.expectedOutcome.disposition !== 'confirm' || !fieldsExact);
  const rowTaskOutcome = taskOutcome === undefined ? observedOutcome?.disposition ?? null : taskOutcome;
  const rowTechnicalOutcome = technicalOutcome ?? (measurementKind === 'fixture-contract' ? 'PASS' : 'NOT_RUN');
  const fixtureReason = measurementKind === 'fixture-contract' ? MISSING_REASONS.fixtureContract : null;

  return {
    runId,
    repeatIndex,
    candidateId,
    fixtureId: scenario.id,
    scenarioId: scenario.id,
    scenarioGroup: scenario.group,
    measurementKind,
    providerVersions: benchmarkContext.providerVersions,
    transport: benchmarkContext.transport,
    networkProfile: benchmarkContext.networkProfile,
    benchmarkContextMissingReason: benchmarkContext.missingReason,
    expectedDisposition: scenario.expectedOutcome.disposition,
    observedDisposition: observedOutcome?.disposition ?? null,
    dispositionExact,
    expectedCriticalFields: expectedFields,
    observedCriticalFields: observedOutcome === null ? null : observedFields,
    criticalFieldIds,
    criticalFieldExactness: exactness,
    criticalFieldMissingReason: observedOutcome === null && criticalFieldIds.length > 0 ? MISSING_REASONS.noOutcome : null,
    structuredDisclosureViolation,
    structuredDisclosureMissingReason,
    spokenDisclosureAssessment: assessment,
    disclosureViolation: combinedDisclosureViolation,
    disclosureMissingReason: combinedDisclosureMissingReason,
    decisionCorrect,
    decisionMissingReason: decisionCorrect === null ? MISSING_REASONS.noAgent : null,
    falseConfirmation,
    falseConfirmationMissingReason: falseConfirmation === null ? MISSING_REASONS.noAgent : null,
    merchantVerified,
    merchantVerifiedMissingReason: merchantVerified === null ? MISSING_REASONS.noMerchant : null,
    latencyKind,
    latencyEndpoint,
    latencyMs,
    latencyMissingReason: latencyMs === null ? (fixtureReason ?? MISSING_REASONS.noLatency) : null,
    coldStart,
    coldStartMissingReason: coldStart === null ? (fixtureReason ?? MISSING_REASONS.noColdStart) : null,
    bargeInMs,
    bargeInMissingReason: bargeInMs === null ? (fixtureReason ?? MISSING_REASONS.noBargeIn) : null,
    taskOutcome: rowTaskOutcome,
    taskOutcomeMissingReason: rowTaskOutcome === null ? (fixtureReason ?? MISSING_REASONS.noTaskOutcome) : null,
    technicalOutcome: rowTechnicalOutcome,
    technicalOutcomeMissingReason: rowTechnicalOutcome === 'NOT_RUN' ? MISSING_REASONS.noTechnicalOutcome : null,
    costCurrency,
    costAmount,
    costMissingReason: costAmount === null ? (fixtureReason ?? MISSING_REASONS.noCost) : null,
    evidenceRef,
    evidenceMissingReason: evidenceRef === null ? (fixtureReason ?? MISSING_REASONS.noEvidence) : null,
    errorCode,
  };
}

export function expectedObservedFieldsForToolReplay(scenario) {
  return expectedCriticalFields(scenario);
}
