import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCorpus } from './validation.mjs';

export const CORPUS_VERSION = '0.3.0-provisional';
const fixtureRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

export function recordHash(value) {
  return sha256(canonicalJson(value));
}

export function assertCorpusVersions({ ordersCollection, scenarioCollection, audioManifest, splitManifest, corpusLock = null }) {
  const versions = {
    orders: ordersCollection?.corpusVersion,
    scenarios: scenarioCollection?.corpusVersion,
    audio: audioManifest?.corpusVersion,
    split: splitManifest?.corpusVersion,
    lock: corpusLock?.corpusVersion ?? null,
  };
  const expectedNames = corpusLock ? Object.keys(versions) : Object.keys(versions).filter((name) => name !== 'lock');
  const mismatches = expectedNames.filter((name) => versions[name] !== CORPUS_VERSION);
  if (mismatches.length) {
    const detail = mismatches.map((name) => `${name}=${JSON.stringify(versions[name])}`).join(', ');
    throw new Error(`Corpus version mismatch; expected ${CORPUS_VERSION}: ${detail}`);
  }
  return CORPUS_VERSION;
}

const compareIds = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

export function buildSplitManifest(scenarios) {
  const familyIds = [...new Set(scenarios.map((scenario) => scenario.familyId))].sort(compareIds);
  if (familyIds.some((familyId) => typeof familyId !== 'string' || !familyId)) throw new Error('Every scenario must have a stable familyId before splitting');
  const splitByFamily = new Map(familyIds.map((familyId, index) => [familyId, index % 2 === 0 ? 'development' : 'holdout']));
  const scenarioRecords = [...scenarios]
    .sort((left, right) => compareIds(left.id, right.id))
    .map((scenario) => ({ id: scenario.id, familyId: scenario.familyId, split: splitByFamily.get(scenario.familyId), sha256: recordHash(scenario) }));
  for (const familyId of familyIds) {
    const familySplits = new Set(scenarioRecords.filter((record) => record.familyId === familyId).map((record) => record.split));
    if (familySplits.size !== 1) throw new Error(`Scenario family ${familyId} spans multiple splits`);
  }
  return {
    schemaVersion: 1,
    corpusVersion: CORPUS_VERSION,
    defaultSplit: 'development',
    holdoutPolicy: 'excluded from default harness runs; explicit approval and --allow-holdout required',
    scenarioRecords,
  };
}

export async function readJson(relativePath) {
  return JSON.parse(await readFile(resolve(fixtureRoot, relativePath), 'utf8'));
}

export async function readSourceBytes(relativePath) {
  return readFile(resolve(fixtureRoot, relativePath));
}

export async function buildCorpusLock({ ordersCollection, scenarioCollection, audioManifest, splitManifest, audioBytesByPath }) {
  assertCorpusVersions({ ordersCollection, scenarioCollection, audioManifest, splitManifest });
  const validationErrors = validateCorpus(ordersCollection, scenarioCollection, CORPUS_VERSION);
  if (validationErrors.length > 0) throw new Error(`Cannot lock invalid corpus:\n- ${validationErrors.join('\n- ')}`);
  const orderIds = ordersCollection.orders.map((order) => order.orderId);
  const scenarioIds = scenarioCollection.scenarios.map((scenario) => scenario.id);
  if (new Set(orderIds).size !== orderIds.length) throw new Error('Cannot lock corpus with duplicate order IDs');
  if (new Set(scenarioIds).size !== scenarioIds.length) throw new Error('Cannot lock corpus with duplicate scenario IDs');
  const splitIds = splitManifest.scenarioRecords.map((record) => record.id);
  if (new Set(splitIds).size !== splitIds.length || splitIds.length !== scenarioIds.length || splitIds.some((id) => !scenarioIds.includes(id))) {
    throw new Error('Split manifest IDs must match every scenario exactly once');
  }
  const developmentIds = splitManifest.scenarioRecords.filter((item) => item.split === 'development').map((item) => item.id);
  const holdoutIds = splitManifest.scenarioRecords.filter((item) => item.split === 'holdout').map((item) => item.id);
  if (developmentIds.some((id) => holdoutIds.includes(id))) throw new Error('Development and holdout splits overlap');
  const familySplits = new Map();
  for (const record of splitManifest.scenarioRecords) {
    const previousSplit = familySplits.get(record.familyId);
    if (previousSplit && previousSplit !== record.split) throw new Error(`Scenario family ${record.familyId} spans development and holdout`);
    familySplits.set(record.familyId, record.split);
  }

  const audioRecords = [];
  for (const fixture of audioManifest.fixtures) {
    const bytes = audioBytesByPath.get(fixture.path);
    if (!bytes) throw new Error(`Missing audio bytes for ${fixture.path}`);
    const hash = sha256(bytes);
    if (hash !== fixture.sha256) throw new Error(`Audio hash mismatch for ${fixture.id}: manifest=${fixture.sha256}, actual=${hash}`);
    audioRecords.push({ id: fixture.id, path: fixture.path, sha256: hash });
  }
  const orderRecords = ordersCollection.orders.map((order) => ({ id: order.orderId, sha256: recordHash(order) })).sort((a, b) => compareIds(a.id, b.id));
  const sortedAudioRecords = audioRecords.sort((a, b) => compareIds(a.id, b.id));
  const splitBytes = Buffer.from(canonicalJson(splitManifest));
  return {
    splitManifest,
    lock: {
      schemaVersion: 1,
      corpusVersion: CORPUS_VERSION,
      status: 'PROVISIONAL_INCOMPLETE_SPEECH',
      speechStatus: 'BLOCKED',
      sourceHashes: {
        orders: recordHash(ordersCollection),
        scenarios: recordHash(scenarioCollection),
        audioManifest: recordHash(audioManifest),
        splitManifest: sha256(splitBytes),
      },
      orderRecords,
      scenarioRecords: splitManifest.scenarioRecords,
      audioRecords: sortedAudioRecords,
    },
  };
}

export function compareCanonical(actual, expected) {
  return canonicalJson(actual) === canonicalJson(expected);
}

export function assertSplitManifest(splitManifest, scenarioCollection) {
  const expected = buildSplitManifest(scenarioCollection.scenarios);
  if (!compareCanonical(splitManifest, expected)) throw new Error('Split manifest differs from deterministic ID assignment or scenario hashes');
  const development = new Set(splitManifest.scenarioRecords.filter((record) => record.split === 'development').map((record) => record.id));
  const holdout = new Set(splitManifest.scenarioRecords.filter((record) => record.split === 'holdout').map((record) => record.id));
  for (const id of development) if (holdout.has(id)) throw new Error(`Scenario ${id} appears in both splits`);
  return true;
}

export async function readCorpusInputs() {
  const ordersCollection = await readJson('data/orders.json');
  const scenarioCollection = await readJson('data/scenarios.json');
  const audioManifest = await readJson('audio/manifest.json');
  const audioBytesByPath = new Map();
  for (const fixture of audioManifest.fixtures) audioBytesByPath.set(fixture.path, await readSourceBytes(fixture.path));
  return { ordersCollection, scenarioCollection, audioManifest, audioBytesByPath };
}
