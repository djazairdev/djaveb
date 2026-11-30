import { createHash } from 'node:crypto';

export const SAMPLE_RATE_HZ = 16_000;
const SAMPLE_COUNT = SAMPLE_RATE_HZ;
const AMPLITUDE = 0.32;

function makeWave(samples) {
  const dataBytes = samples.length * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0, 'ascii');
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8, 'ascii');
  wav.write('fmt ', 12, 'ascii');
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(SAMPLE_RATE_HZ, 24);
  wav.writeUInt32LE(SAMPLE_RATE_HZ * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36, 'ascii');
  wav.writeUInt32LE(dataBytes, 40);
  samples.forEach((sample, index) => {
    const bounded = Math.max(-1, Math.min(1, sample));
    wav.writeInt16LE(Math.round(bounded * 32767), 44 + (index * 2));
  });
  return wav;
}

function tone(frequencyHz, length, phaseOffset = 0, targetAmplitude = AMPLITUDE) {
  const count = Math.round(SAMPLE_RATE_HZ * length);
  const fadeFrames = Math.min(Math.round(SAMPLE_RATE_HZ * 0.01), Math.floor(count / 2));
  return Float64Array.from({ length: count }, (_, index) => {
    const fade = Math.min(1, (index + 1) / Math.max(1, fadeFrames), (count - index) / Math.max(1, fadeFrames));
    return targetAmplitude * fade * Math.sin((2 * Math.PI * frequencyHz * index / SAMPLE_RATE_HZ) + phaseOffset);
  });
}

function seededNoise(count, seed) {
  let state = seed >>> 0;
  return Float64Array.from({ length: count }, () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return ((state >>> 0) / 0xffffffff * 2 - 1) * 0.18;
  });
}

export function generateAudioFixtures() {
  const markers = [
    { label: 'marker-1', startSeconds: 0.15, endSeconds: 0.35, frequencyHz: 1000 },
    { label: 'marker-2', startSeconds: 0.75, endSeconds: 0.95, frequencyHz: 1000 },
    { label: 'marker-3', startSeconds: 1.35, endSeconds: 1.55, frequencyHz: 1000 },
  ];
  const timingSamples = new Float64Array(SAMPLE_RATE_HZ * 2);
  for (const marker of markers) {
    const start = Math.round(marker.startSeconds * SAMPLE_RATE_HZ);
    const end = Math.round(marker.endSeconds * SAMPLE_RATE_HZ);
    for (let index = start; index < end; index += 1) {
      const envelope = Math.min(1, (index - start + 1) / 80, (end - index) / 80);
      timingSamples[index] = 0.25 * envelope * Math.sin((2 * Math.PI * marker.frequencyHz * (index - start)) / SAMPLE_RATE_HZ);
    }
  }
  const definitions = [
    { id: 'pcm-signal-440hz-1s', file: 'signal-440hz-1s.wav', kind: 'sine-signal', seconds: 1, samples: tone(440, 1), markers: [{ label: 'signal', startSeconds: 0, endSeconds: 1, frequencyHz: 440 }] },
    { id: 'pcm-silence-1s', file: 'silence-1s.wav', kind: 'silence', seconds: 1, samples: new Float64Array(SAMPLE_COUNT), markers: [] },
    { id: 'pcm-seeded-noise-1s', file: 'noise-seed-d04a11ce-1s.wav', kind: 'seeded-white-noise', seconds: 1, samples: seededNoise(SAMPLE_COUNT, 0xD04A11CE), seed: '0xD04A11CE', markers: [] },
    { id: 'pcm-timing-markers-2s', file: 'timing-markers-2s.wav', kind: 'timing-markers', seconds: 2, samples: timingSamples, markers },
  ];
  return definitions.map((definition) => {
    const bytes = makeWave(definition.samples);
    return {
      metadata: {
        id: definition.id,
        path: `audio/${definition.file}`,
        kind: definition.kind,
        source: 'generated locally by experiments/fixtures/scripts/generate-audio.mjs; no TTS or external service',
        format: 'WAV PCM signed 16-bit little-endian, mono',
        sampleRateHz: SAMPLE_RATE_HZ,
        durationSeconds: definition.seconds,
        ...(definition.seed ? { seed: definition.seed } : {}),
        markers: definition.markers,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      },
      bytes,
    };
  });
}
