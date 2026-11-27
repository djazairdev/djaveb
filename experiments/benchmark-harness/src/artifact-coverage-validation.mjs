import { canonicalJson } from '@djaveb/experiment-fixtures/corpus';
import { isRecord, measurementKey, plannedMeasurementKeys } from './artifact-manifest-validation.mjs';

export function validateCoverageRows(runManifest, metricRows, scenarioCatalog) {
  const errors = [];
  const plan = runManifest?.coveragePlan;
  if (!isRecord(plan) || !Array.isArray(plan.plannedFixtureIds) || plan.plannedFixtureIds.length > 100 || !Number.isInteger(plan.repeatsPerFixture) || plan.repeatsPerFixture < 1 || plan.repeatsPerFixture > 1000) return errors;
  if (!isRecord(scenarioCatalog) || !Array.isArray(scenarioCatalog.scenarios) || !Array.isArray(scenarioCatalog.splitRecords)) return errors;

  const scenarioIds = new Set(scenarioCatalog.scenarios.map((scenario) => scenario.id));
  const splitById = new Map(scenarioCatalog.splitRecords.map((record) => [record.id, record.split]));
  for (const fixtureId of plan.plannedFixtureIds) {
    if (!scenarioIds.has(fixtureId) || !splitById.has(fixtureId)) errors.push(`runManifest.coveragePlan.plannedFixtureIds: ${fixtureId} is absent from the verified corpus catalog`);
    else if (splitById.get(fixtureId) !== runManifest.split) errors.push(`runManifest.coveragePlan.plannedFixtureIds: ${fixtureId} is outside the run manifest split`);
  }
  if (plan.planType === 'finalist') {
    const holdoutCount = scenarioCatalog.splitRecords.filter((record) => record.split === 'holdout').length;
    if (holdoutCount < 60) errors.push(`runManifest.coveragePlan: finalist unavailable; verified corpus has ${holdoutCount} holdout fixtures and requires 60 (add ${60 - holdoutCount} additional holdout fixtures)`);
  }

  const expectedKeys = plannedMeasurementKeys(plan);
  const expectedByKey = new Map(expectedKeys.map((key) => [measurementKey(key.fixtureId, key.repeatIndex), key]));
  const observedByKey = new Map();
  for (const [index, row] of metricRows.entries()) {
    const key = measurementKey(row.fixtureId, row.repeatIndex);
    if (observedByKey.has(key)) errors.push(`metrics[${index}]: duplicate fixture/repeat measurement key ${key}`);
    else observedByKey.set(key, row);
    if (!expectedByKey.has(key)) errors.push(`metrics[${index}]: fixture/repeat key ${key} is outside the run coverage plan`);
  }
  const missing = expectedKeys.filter((key) => !observedByKey.has(measurementKey(key.fixtureId, key.repeatIndex)));
  const sortKeys = (keys) => [...keys].sort((left, right) => left.fixtureId.localeCompare(right.fixtureId) || left.repeatIndex - right.repeatIndex);
  const declaredMissing = Array.isArray(runManifest.missingMeasurements) ? runManifest.missingMeasurements : [];
  if (canonicalJson(sortKeys(declaredMissing)) !== canonicalJson(sortKeys(missing))) errors.push('runManifest.missingMeasurements: must exactly list each unobserved fixture/repeat key and no observed key');

  const completedFixtures = plan.plannedFixtureIds.filter((fixtureId) => Array.from(
    { length: plan.repeatsPerFixture },
    (_, index) => observedByKey.has(measurementKey(fixtureId, index + 1)),
  ).every(Boolean));
  if (runManifest.expectedFixtureCount !== plan.plannedFixtureIds.length) errors.push('runManifest.expectedFixtureCount: must equal the coverage plan fixture count');
  if (runManifest.completedFixtureCount !== completedFixtures.length) errors.push('runManifest.completedFixtureCount: must equal fixtures with every planned repeat observed');
  if (runManifest.expectedMeasurementCount !== expectedKeys.length) errors.push('runManifest.expectedMeasurementCount: must equal the coverage plan measurement count');
  if (runManifest.completedMeasurementCount !== metricRows.length) errors.push('runManifest.completedMeasurementCount: must equal the number of metric rows');
  if (runManifest.runStatus === 'complete' && (missing.length > 0 || metricRows.length !== expectedKeys.length || observedByKey.size !== expectedKeys.length)) errors.push('runManifest.runStatus: complete runs must contain each planned fixture/repeat exactly once');
  return errors;
}
