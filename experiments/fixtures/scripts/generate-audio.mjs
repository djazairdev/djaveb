import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateAudioFixtures, SAMPLE_RATE_HZ } from '../src/audio.mjs';
import { CORPUS_VERSION } from '../src/corpus.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const audioDir = resolve(root, 'audio');
const generated = generateAudioFixtures();
await mkdir(audioDir, { recursive: true });
for (const fixture of generated) await writeFile(resolve(audioDir, fixture.metadata.path.slice('audio/'.length)), fixture.bytes);
const manifest = {
  schemaVersion: 1,
  corpusVersion: CORPUS_VERSION,
  speechStatus: 'BLOCKED',
  fixtures: generated.map((fixture) => fixture.metadata),
};
await writeFile(resolve(audioDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
process.stdout.write(`Generated ${generated.length} deterministic non-speech PCM fixtures at ${SAMPLE_RATE_HZ} Hz.\n`);
