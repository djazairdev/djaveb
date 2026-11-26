import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildCorpusLock, buildSplitManifest, compareCanonical, readCorpusInputs } from '../src/corpus.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const inputs = await readCorpusInputs();
const splitManifest = buildSplitManifest(inputs.scenarioCollection.scenarios);
const { lock } = await buildCorpusLock({ ...inputs, splitManifest });
try {
  const previous = JSON.parse(await readFile(resolve(root, 'corpus-lock.json'), 'utf8'));
  if (previous.corpusVersion === lock.corpusVersion && !compareCanonical(previous, lock)) {
    throw new Error(`Corpus changed under ${lock.corpusVersion}; bump CORPUS_VERSION before regenerating the lock`);
  }
} catch (error) {
  if (error instanceof Error && !error.message.includes('ENOENT') && !error.message.includes('no such file')) throw error;
}
await writeFile(resolve(root, 'split-manifest.json'), `${JSON.stringify(splitManifest, null, 2)}\n`);
await writeFile(resolve(root, 'corpus-lock.json'), `${JSON.stringify(lock, null, 2)}\n`);
process.stdout.write(`Wrote provisional lock for ${lock.scenarioRecords.length} scenarios and ${lock.audioRecords.length} PCM assets; speech remains blocked.\n`);
