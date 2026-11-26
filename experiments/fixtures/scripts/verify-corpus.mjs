import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertCorpusVersions, assertSplitManifest, buildCorpusLock, buildSplitManifest, compareCanonical, readCorpusInputs } from '../src/corpus.mjs';
import { validateCorpus } from '../src/validation.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inputs = await readCorpusInputs();
const errors = validateCorpus(inputs.ordersCollection, inputs.scenarioCollection);
if (errors.length > 0) throw new Error(`Corpus validation failed:\n- ${errors.join('\n- ')}`);
const splitManifest = JSON.parse(await readFile(resolve(root, 'split-manifest.json'), 'utf8'));
const lock = JSON.parse(await readFile(resolve(root, 'corpus-lock.json'), 'utf8'));
assertCorpusVersions({ ...inputs, splitManifest, corpusLock: lock });
assertSplitManifest(splitManifest, inputs.scenarioCollection);
const expected = await buildCorpusLock({ ...inputs, splitManifest: buildSplitManifest(inputs.scenarioCollection.scenarios) });
if (!compareCanonical(splitManifest, expected.splitManifest)) throw new Error('Split manifest differs from deterministic assignment');
if (!compareCanonical(lock, expected.lock)) throw new Error('Corpus lock mismatch; review changes, bump version, and regenerate intentionally');
process.stdout.write(`Verified ${inputs.scenarioCollection.scenarios.length} scenarios, ${inputs.ordersCollection.orders.length} orders, and ${inputs.audioManifest.fixtures.length} deterministic PCM assets. Speech fixtures remain BLOCKED.\n`);
