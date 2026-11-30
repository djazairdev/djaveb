# D-04 synthetic fixture corpus

**Version:** `0.3.0-provisional` (spoken-language portion is incomplete)

This directory contains locally authored synthetic COD order facts, scripted scenarios, and deterministic PCM fixtures. It contains no customer-derived order data, phone numbers, participant recordings, or external-provider content.

## D-03 boundary

D-03 authorizes the exact offline synthetic development scope recorded in [G0 approval](../../docs/benchmark/g0-approval.md), including local harness execution through 2026-12-10. Holdout, participant input/audio, provider use, calls, staging, deployments, and external spend remain unauthorized. The audio generator and corpus-lock commands below create or verify fixtures; they do not run the benchmark. Do not use Apple system voices for committed/shared output. The spoken Darija and French clips required by D-04 task 6 are **BLOCKED** pending a rights-cleared local TTS engine/voice, documented redistribution/commercial-use rights, and an empirical reproducibility and language-intelligibility check. Tone, noise, and silence fixtures are not speech clips.

## Contents and commands

- `schemas/` — language-neutral JSON Schemas for order, scenario, and expected outcome records.
- `data/orders.json`, `data/scenarios.json` — stable synthetic fixture inputs (70 scripted scenarios).
- `audio/` — generated 16 kHz mono signed 16-bit PCM signals, silence, seeded noise, and timing markers, with source, duration, markers, and SHA-256 in `audio/manifest.json`.
- `split-manifest.json` and `corpus-lock.json` — provisional development/holdout partition and integrity hashes. Holdout scenarios are excluded from the harness's default development split.
- `scripts/generate-scenarios.mjs` — regenerate the static synthetic scenarios and orders.
- `scripts/generate-audio.mjs` — regenerate deterministic PCM assets using Node built-ins only.
- `scripts/lock-corpus.mjs` — intentionally update the provisional lock after reviewed fixture changes; bump `corpusVersion` first for any content change.

From the repository root:

```sh
pnpm exec nx run experiment-fixtures:generate-scenarios
pnpm exec nx run experiment-fixtures:generate-audio
pnpm exec nx run experiment-fixtures:verify
```

Generation commands are authoring operations; `verify` is a read-only integrity check. A changed hash is not an access-control mechanism and does not establish that fixtures were approved. Keep holdout out of normal development and do not tune against it.

## Status

The order, scenario, and non-speech PCM corpus is locked provisionally at `0.3.0-provisional`. Its order/scenario collections, audio manifest, split, and lock must carry the same version and fail verification if they differ. It is not a complete D-04 corpus freeze because the 10 shared development Darija/French speech clips are blocked. The deterministic split assigns each whole `familyId` to exactly one split; family variants never cross between development and holdout. After a rights-cleared voice source is approved and tested, add clip provenance, format, duration, scenario/tool-outcome mapping, utterance/interruption timing markers, and hashes; bump the corpus version and regenerate the lock. Keep any consented speech holdout separate under D-03 and D-16 approvals.
