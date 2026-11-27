# Mandatory Multi-Agent Engineering Protocol

The primary agent is responsible for coordinating implementation and verification.

For every nontrivial implementation task:

1. Delegate requirements analysis and architectural investigation to the `architect` agent.
2. Implement the complete specification using the `implementer` agent or the primary agent.
3. Delegate an independent implementation audit to the `reviewer` agent.
4. Delegate executable acceptance testing to the `verifier` agent.
5. Wait for all required agents to complete their assigned responsibilities.
6. Resolve every valid critical or high-severity finding.
7. Repeat independent review and verification after corrections.

For architectural decisions requiring empirical evidence, invoke the `benchmark` agent before selecting an implementation.

The implementation agent must not be the sole authority determining whether its own implementation is complete.

Do not skip required agents to save time, tokens, or computational resources.

Do not substitute a self-review for an independent review.

A task must not be marked complete unless all applicable quality gates pass.

When verification is impossible because of missing hardware, credentials, permissions, or infrastructure, report the task as BLOCKED or PARTIALLY VERIFIED.

Never interpret passing existing tests as sufficient proof of specification completeness.


## 1. Golden rules (non-negotiable)

1. **No stubs. No mocks. No placeholders. No `TODO`.** Production code must be fully implemented and working. If a dependency isn't ready, the work is **blocked** — never faked. "I'll wire this later" is forbidden; ship it real or don't ship it.
2. **DRY across apps.** All domain logic, DB access, auth, i18n, UI, server functions, and integrations live **once** in `libs/*` and are consumed by all apps. Duplication between `apps/ui`, `apps/dashboard`, `apps/admin` is a defect.
3. **Strict one-directional data flow.** Dashboard and Mobile → typed API client → Hono API routes → auth/domain services → D1 repositories → D1. Enforced by Nx tags + lint (§4). No layer skips.
4. **Security by default.** Validate every Hono API input (Zod) and authorize every protected route. Rate-limit every state-changing endpoint; anonymous/public state-changing operations also require Turnstile. Authenticated session mutations rely on the session, centralized authorization, and rate limiting without rendering or requiring a browser challenge. Secrets only in local ignored development config, protected GitHub secret storage, or Cloudflare Secrets Store.
5. **Type safety end-to-end.** Zod is the single source of truth; types are inferred. No `any`. Strict TS everywhere.
6. **Real platform in tests.** Test against **Miniflare** (real local D1/R2/KV/Queues/AI/Vectorize). Never mock Cloudflare bindings. E2E via Playwright against local Workers.
7. **Production-grade from ticket #1.** Observability, error handling, validation, and tests are part of each feature — never a "later phase."
8. **Ask before expanding scope.** Before adding any new dependency, Cloudflare service, or external integration, **surface it and ask**. Do not silently introduce vendors or libraries.


## 2. Repository layout (where things go)

```
libs/
  core/            # env, config, Money, Result/Error, feature-flags, ids
  api-client/      # typed client shared by Dashboard and Mobile for the Hono API
  db/              # Drizzle schema (ALL tables), migrations, repositories, D1 helpers
  domain/          # PURE business logic per domain (no I/O imports)
  auth/            # Better Auth server + client + RBAC
  server-fns/      # only for approved TanStack Start server functions; never bypass Hono for shared product APIs
  i18n/            # locales, RTL, fallback, money/date formatting
  ui/              # Tailwind v4 + DaisyUI design system, shared components
  notifications/   # notification delivery providers (PWA push + SMS fallback)
  payments/        # dormant future PaymentProvider foundation; not current-release scope
  email/           # Cloudflare Email + React Email templates
  observability/   # logger, Analytics Engine metrics, error reporting
  infra/           # wrangler configs, typed Env (wrangler types), resource names, Nx tags

libs/core/src/ai/  # server-only Workers AI + Vectorize ports and clients
```

### Per-app internal structure (mandatory)

```
apps/<app>/src/
  routes/              # TanStack Router file-based routes — thin (layout + wiring only)
  features/
    <domain>/          # events/ now; future domains only after explicit roadmap approval
      api.ts           # typed API-client composition for the domain
      hooks.ts         # TanStack Query hooks — ONLY thing components call for data
      components/      # domain components
      types.ts         # local view types (inferred from Zod where possible)
  components/          # app-level cross-domain shared components (Layout, Nav)
  lib/                 # app bootstrap (query client, router context, providers)
```

**Domain folders are the unit of organization.** A feature's components, hooks, and api live together; cross-feature reuse goes through `libs/ui` or `libs/domain`.

---

## 3. Architecture & data-flow contract (enforced)

```
Dashboard/Mobile component → hook (TanStack Query) → typed API client → Hono route → libs/auth + libs/domain → libs/db repository → D1
```

**Nx project tags** classify projects (`type:app|lib|experiment`, `domain:*`, `layer:app-ui|api-client|ui|server|domain|data|shared`). **`@nx/eslint-plugin` dependency rules** enforce:

- `layer:app-ui` may import only `layer:ui|api-client|shared`; routes and features use the typed API client and do not import server or data code.
- `layer:ui` may import only `layer:ui|shared` (the shared design system cannot reach server, domain, or data layers).
- `layer:server` may import only `layer:server|domain|data|shared` (Workers cannot reach UI or API-client layers).
- `layer:domain` may import only `layer:domain|shared`.
- `layer:data` may import only `layer:data|shared`.
- `layer:shared` may import only `layer:shared`.
- Apps depend only on `libs/*`, **never** on sibling `apps/*`.
- Boundary violations are **build-breaking lint errors**, not warnings.

If you need data in a component that the current hook doesn't provide → add/extend the hook. Product API access goes through `libs/api-client`; the Hono API owns server-side orchestration.

`libs/domain` is pure and may be imported by Hono routes/services and typed client validation where sharing a contract is necessary. UI components do not import `libs/domain`, `libs/db`, or `libs/auth`; all product data access uses hooks backed by `libs/api-client`. `libs/db` is confined to server-side repositories and services.

### Deferred app boundaries

`apps/device-gateway`, `apps/call-jobs`, and `apps/voice-agent` are buildable/packageable code boundaries only. They are not independent Wrangler deployables. Device-gateway and call-jobs deployment/runtime behavior remains gated on D-19/D-24 decisions; voice-agent runtime remains gated on G2. Do not add deploy targets or claim the whole product is deployable until those gates and implementation work are complete. Mobile is an Expo Android app and consumes the Hono API through `libs/api-client`.

---

## 4. Code-quality bar

- **Strict TypeScript.** No `any`. No `@ts-ignore`/`@ts-expect-error` without an inline justification comment. `noUnusedLocals`, `noImplicitReturns`, strict null checks — on.
- **Naming:** clear, domain-aligned, no abbreviations except well-known ones (`id`, `url`). Boolean props prefixed `is`/`has`/`can`. **All functions and methods use camelCase** — no exceptions.
- **Functions:** small, single-purpose, pure where possible. Side effects live in Hono API services / repositories, not in components or domain logic.
- **Files cap at 300 lines.** Enforced as a build-breaking lint error (`max-lines`), counting blank and comment lines so the number matches `wc -l`. A file over the cap is doing more than one job — **split it by responsibility**, never reformat it under the limit. The only exemptions are files another rule requires to be single (`libs/db/src/schema.ts` per §11, the versioned geo datasets); they are enumerated in `tools/eslint/file-globs.mjs`, never disabled inline. The cap binds the toolchain too: `eslint.config.mjs`, `vitest.workspace.ts`, and `tools/` are linted by the `workspace-root` project, so a root file cannot outgrow the rule it enforces.
- **Route files are thin.** Route files (`routes/*.tsx`) contain **only** layout + wiring (auth guard, data loading, hooks). **Zero component logic** in route files — all UI components live in `components/` or `features/<domain>/components/`.
- **Component naming = file name.** The exported component name must exactly match the file name in PascalCase: `DatetimePicker.tsx` exports `DatetimePicker`, `HostMap.tsx` exports `HostMap`. No mismatches.
- **Arrow functions only.** Declare all functions, methods, and components as arrow functions (`const f = () => {}`), including object-literal methods and class methods (use arrow class fields so `this` binds to the instance). Exceptions: generator functions (`function*`) and any case where arrow syntax would change `this` binding.
- **Comments.** Names and structure are the documentation. Enforced as build-breaking lint errors (`local/comment-policy`, `local/require-spdx-for-provenance`). Remove disallowed comments deliberately while preserving required notices.
  - **`.tsx` carries no comments at all.** Not JSDoc, not block, not `//`, not `{/* */}`. If a component needs explaining, the fix is a clearer name or a smaller component.
  - **`.ts` carries only JSDoc (`/** */`) documenting a function.** No file headers, no narrative block comments, no JSDoc on types, interfaces, or plain constants. A JSDoc block counts as a function's when it leads the function or any declaration wrapping it.
  - **Toolchain directive comments are exempt everywhere** (`eslint-disable`, `@ts-*`, `prettier-`, `globals`, `istanbul`) — the toolchain cannot work without them. Put the `@ts-expect-error` justification §5 requires inside the directive itself.
  - **Config files carry no comments at all** (`*.config.*`, `vitest.workspace.ts`, `eslint.config.mjs`), enforced by `local/no-comments`. A config file is wiring — which plugin, which glob, which path — and prose beside a setting drifts from the setting. Rationale for a lint rule lives beside the rule in `tools/eslint/`; rationale for a decision lives in `docs/` and the commit that made it.
  - **Other non-TypeScript files** (`.js`, `.mjs`, `.cjs`) keep the looser rule: no `//` line comments, block comments allowed. `tools/eslint/` is deliberately in this tier — a lint rule's semantics need explaining where they are implemented.
  - An intentionally empty block cannot be annotated with a comment, so give it a real statement (`return;`) or an expression body (`() => undefined`) instead.
  - Legal notice exceptions are mandatory: allow a leading `SPDX-License-Identifier` line and concise source/provenance notice comments required for directly adapted/copied third-party files. Every adapted file records its upstream and source commit; the applicable third-party license text and attribution live under `licenses/third-party/`. These narrow exceptions do not permit ordinary narrative comments or a repository-wide licensing claim.
  - Tool-generated, vendored, or legal notice files may use their upstream-required notice format; enumerate file-level exceptions in the lint configuration, never with inline rule disables. Do not remove a required license or provenance notice to satisfy the comment rule.
- **`libs/domain` is pure:** no Drizzle, no `Env`, no `fetch`. It takes inputs and returns outputs. I/O stays in `libs/db` repositories and Hono API services.
- **Error handling:** `libs/domain` returns the `Result` envelope; Hono services map its errors to typed API errors at the route boundary, never raw/untyped errors. See §7.
- **No dead code, no commented-out code, no `console.log`** in committed code. Use the structured logger (`libs/observability`).
- **Imports:** ordered (external → `libs/*` → relative), no unused, no circular (enforced by lint).
- **Readability over cleverness.** Code is read 10× more than written. Optimize for the reader.

---

## 5. Domain modeling rules

- **Money:** ALWAYS the `Money` value object from `libs/core` — `{ amount_minor: number (integer), currency: string (ISO 4217) }`. **Never** a bare number. **Never** floating-point math on money. All arithmetic in integer minor units.
- **Schemas first:** define a Zod schema for every entity/command; infer TS types (`z.infer`). Shared primitives (Money, id, pagination, market code) live in [`libs/core/src/validation.ts`](libs/core/src/validation.ts); per-domain schemas live in `libs/domain/src/<domain>/schemas.ts`. The schema is the single contract shared by `libs/api-client`, Hono routes, and forms (DRY). Hono routes validate every input before dispatching domain behavior.
- **Time:** store UTC; render in the city/market timezone via `libs/i18n`. Never store localized times.
- **IDs:** from the `libs/core` id factory — consistent format, no ad-hoc UUIDs in different styles.
- **Enums/status:** as string union types backed by Zod enums; status transitions live in `libs/domain` (e.g., Order: `pending → paid → refunded`).

---

## 6. i18n & RTL rules

- **Zero hardcoded user-facing strings.** All copy in `libs/i18n` locale resources.
- **Every screen must work in both RTL and LTR.** Direction is driven by the active locale/market. Test both.
- **Supported locales:** `ar`, `fr`, and `en`, with `ar` as the final fallback. Locale resolution is user preference/cookie → market default → `ar`; do not override it with browser `Accept-Language`.
- **User-generated content is not auto-translated.** Tag it with a language code; render as authored. Profile introductions and meetup chat messages are the explicit exceptions: do not collect or infer a language code; render unchanged with automatic text direction.
- **Format** dates, times, numbers, and currency per active locale + market timezone.

---

## 7. NEVER (the hard fence)

- **NEVER** ship stubs, mocks, placeholders, `TODO`, or fake data in production code.
- **NEVER** let a component import `libs/auth`, `libs/db`, `libs/domain`, or Drizzle; components access product data through hooks backed by `libs/api-client`.
- **NEVER** represent money as a bare number or float.
- **NEVER** hardcode user-facing strings.
- **NEVER** add a dependency, Cloudflare service, or external integration without surfacing it and asking first.
- **NEVER** use a Node-only library without verifying Workers/`nodejs_compat` compatibility.
- **NEVER** throw an _untyped_ error past the Hono API boundary; map failures to the typed API error response.
- **NEVER** skip authorization on a protected Hono API route.
- **NEVER** store secrets in code or commit `.env`.
- Local ignored `apps/**/.dev.vars` and `apps/**/.env*` files may hold developer-only secrets for local development; examples must use placeholders, and ignore rules must keep real values out of Git. CI secrets belong only in protected GitHub environment/repository secret storage with least privilege; workflows expose them only to the step that needs them. Production Cloudflare secrets are configured through Wrangler secrets/Cloudflare Secrets Store, never checked-in config.
- **NEVER** use `any`, or `@ts-ignore`/`@ts-expect-error` without justification.
- **NEVER** mock Cloudflare bindings in tests — use Miniflare.
- **NEVER** use KV for rate-limiting, sessions, or any read-after-write that must be consistent (KV is eventually consistent).
- **NEVER** write interactive read→write transaction logic on D1 (it is not atomic) — use atomic single-statement SQL or `db.batch()`.
- **NEVER** gate `apps/admin` on Cloudflare Access alone — always verify `Cf-Access-Jwt-Assertion` in-Worker and disable the `workers.dev` route.
- **NEVER** change the DB schema without a migration.
- **NEVER** merge with failing typecheck/lint/boundary/tests.

---

## 8. UI verification workflow

- The user prefers to perform browser and UI checks themselves. For UI work, start the dev server with `npm run ui:dev` on port 3000 and monitor its logs for errors; do not open or operate the browser unless the user explicitly asks.
