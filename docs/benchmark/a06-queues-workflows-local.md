# A06 local Queue and Workflows benchmark

**Date:** 2026-12-01
**Status:** Local mechanism comparison complete; E18 production comparison blocked pending staging baseline and staged experiments.

## Decision

Implement A06 with a D1 transactional outbox and Cloudflare Queues, with the consumer in the API Worker. Keep W11/D1 as the durable business state and idempotency ledger; a Queue message is a wake-up signal, never authorization to dial. This is an implementation choice based on the plan's outbox ownership and the observed integration behavior below, not a claim that Queues outperform Workflows. Revisit after E18 staging evidence.

Cloudflare documents Queues as at-least-once: a message can be delivered more than once, so consumers need idempotency keys. The local test retried a transient Queue delivery and wrote one D1 result row. The matching Workflow step also retried and wrote one row. Reusing the same Workflow instance ID, however, returned a 500 from the unhandled `instance.already_exists` error; the A08 API must deduplicate before creating an instance if that option is used. The D1 outbox and W11 event ledger provide the appropriate idempotency boundary for the selected Queue path.

## Hypothesis and acceptance criteria

The initial hypothesis was that both local candidates can durably process short tasks when coupled to the same D1 ledger and per-device Durable Object fence. The measured local completion latency was descriptive only; it was not a selection criterion for Cloudflare production performance.

The benchmark required 100 unique tasks per candidate to complete within 30 seconds for serial and concurrency-10 workloads, one result row per task, successful recovery from one injected first-attempt failure, and p50/p95/p99 completion latency. Both candidates met these local criteria.

## Controlled workload and environment

- One temporary Worker exposed Queue and Workflows candidates in the same configuration.
- Both candidates used the same local D1 database and SQLite-backed Durable Object. Each task first called the same per-device `issueFence()` RPC, then used its transport to persist a completion row in D1.
- Payload: a unique task ID and integer submission timestamp. No user or customer data.
- Workloads: 100 unique tasks per candidate, submitted one at a time and in batches of 10. The candidates ran sequentially; results are one run per workload, not repeated-run estimates.
- Failure check: one first-attempt transient error per candidate. Queue used `message.retry({ delaySeconds: 0 })`; Workflow used one `step.do` retry with a 50 ms constant delay.
- Runtime: macOS arm64, Node v26.13.0, Wrangler 4.168.0, Miniflare 5.20261123.1-beta. No dependency was added. Wrangler ran locally in workerd with D1, Queue, Workflow, and Durable Object bindings simulated locally.
- The raw completion rows are in [a06-queues-workflows-local-raw.json](./a06-queues-workflows-local-raw.json).

## Results

| Candidate | Workload | Completed | Elapsed (ms) | Completion latency p50 / p95 / p99 (ms) | Delivery count |
|---|---:|---:|---:|---:|---:|
| Queue | 100 serial | 100/100 | 312.23 | 16 / 30 / 35 | 1 each |
| Workflow | 100 serial | 100/100 | 775.52 | 5 / 7 / 9 | 1 each |
| Queue | 100, concurrency 10 | 100/100 | 195.79 | 23 / 30 / 32 | 1 each |
| Workflow | 100, concurrency 10 | 100/100 | 566.53 | 39 / 46 / 46 | 1 each |

The latency samples are local wall-clock timestamps with millisecond resolution. Queue had lower total elapsed time in these single runs; Workflows had lower per-task latency in the serial run and higher per-task latency at concurrency 10. The mixed results, emulator scheduling and lack of repeated trials do not establish a performance winner.

On the injected transient failure, both candidates delivered the task twice and produced one unique D1 result. On a repeated same-ID HTTP submission, Queue returned 200 twice and produced one unique result row; Workflow returned 200 then 500 for the duplicate instance ID and produced one result row. This exposes an API idempotency requirement, not a production reliability comparison.

## Limitations and blocked E18 evidence

- No D1-outbox publication/reconciliation prototype was measured; this report does not test the atomic commit-to-dispatch crash window.
- No remote Queue or Workflow resource was created, deployed, or exercised. Current staging has no successful baseline deployment, and the existing local-only authorization record does not establish production service behavior.
- No Worker process was killed with an in-flight task. Local transient failures exercise retry code, not remote service replay, eviction, fencing after DO restart, or D1/Queue cross-service crash recovery.
- No DLQ exhaustion test, reorder test, staged duplicate delivery, concurrency scale test, billed CPU/storage measurement, or pricing calculation was performed.
- The local timing sample is not representative of production latency. Cloudflare's local development guide explicitly distinguishes local Miniflare resources from remote platform resources.

Therefore the following remain **BLOCKED** for E18: staged DO eviction/fencing, staged Queue/DLQ retry and replay, outbox recovery after Worker restart, production resource usage/cost, and a comparative Workflows test under the same staged failure workload.

## Reproduction

The prototype is temporary and was kept outside the repository at `/private/tmp/djaveb-a06-bench.Ln2cUl/` (`wrangler.jsonc`, `src/index.mjs`, and `run.mjs`). It made no repository code changes and no remote Cloudflare writes.

From that temporary directory, the server was run with:

```sh
WRANGLER_LOG_PATH=/private/tmp/djaveb-a06-bench.Ln2cUl/logs \
WRANGLER_LOG=error \
node /Users/workstation/djaveb/node_modules/.pnpm/wrangler@4.168.0_@cloudflare+workers-types@5.20261125.1_vitest@5.1.2_vite@8.4.0_esbuild_e6a8f75de25f6cb6353b86a9aeebb938/node_modules/wrangler/bin/wrangler.js \
  dev --config /private/tmp/djaveb-a06-bench.Ln2cUl/wrangler.jsonc \
  --local --port 8798 \
  --persist-to /private/tmp/djaveb-a06-bench.Ln2cUl/.wrangler/state
```

Then `node /private/tmp/djaveb-a06-bench.Ln2cUl/run.mjs` ran the four workload cases. A separate temporary Node script submitted duplicate IDs and a `failFirst` task. The first sandboxed server attempt failed to write Wrangler logs and bind loopback; the successful run used the task-specific log path and local loopback permission.

## Primary references

- [Queues delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/)
- [Queue batching, retries, and delays](https://developers.cloudflare.com/queues/configuration/batching-retries/)
- [Workflows local development](https://developers.cloudflare.com/workflows/build/local-development/)
- [Workflows retries and sleeping](https://developers.cloudflare.com/workflows/build/sleeping-and-retrying/)
- [Durable Object lifecycle](https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/)
- [Workers local development](https://developers.cloudflare.com/workers/local-development/)
