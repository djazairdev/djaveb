# Demo implementation progress

## M01 — Android workspace scaffold

- **Status:** VERIFIED — fresh install, Nx targets, Android debug build, mobile checks, emulator launch, and Kotlin bridge smoke passed; independent review and verification passed. A physical handset was not tested.
- **Scope:** Reuse the existing Nx + pnpm workspace and Expo Android application with its local Kotlin module. No new app, dependency, product UI, or native permission was added.
- **Implementation:** Existing setup is in `apps/mobile/`, the Kotlin Expo module is `apps/mobile/modules/djaveb-bridge/`, and the selected scaffold path is recorded in [ADR-008](../adr/ADR-008-expo-development-build.md). Generated Android files remain ignored and are regenerated with Expo prebuild.
- **Environment:** macOS arm64; Node `v26.13.0`; pnpm `11.25.0`; Expo `58.0.26`; React Native `0.88.1`; Android SDK build tools `37.0.0`; Gradle `9.4.1`; AVD `minhajna-api35` (API 35, arm64).

### Acceptance evidence

| Requirement | Command / evidence | Result |
|---|---|---|
| Fresh frozen-lockfile install | Disposable archive of tracked `HEAD` at `/private/tmp/djaveb-m01-clean.D8rdau` (empty `node_modules`); `CI=true pnpm install --frozen-lockfile` | PASS, independently verified; 857 packages linked and lockfile resolution was unchanged. Cold offline install could not find cached `@nx/eslint-plugin-24.0.7.tgz`; the frozen-lockfile install passed with scoped network access. |
| Nx workspace and mobile targets | `NX_DAEMON=false pnpm exec nx show projects --json`; `NX_DAEMON=false NX_SOCKET_DIR=/private/tmp/djaveb-nx-sockets pnpm exec nx show project mobile --json`; repeated in the disposable checkout | PASS; `mobile` was discovered among all 18 Nx projects and exposes build, typecheck, test, and lint targets. Nx plugin workers could not create sandbox Unix sockets and fell back to in-process execution. |
| Typecheck, tests, lint | `pnpm --filter @djaveb/mobile run typecheck`; `pnpm --filter @djaveb/mobile test`; `pnpm exec eslint apps/mobile`; repeated independently in the disposable checkout | PASS; typecheck and lint passed; mobile tests passed 2/2. |
| Expo Android prebuild and debug APK | `ANDROID_HOME=/Users/workstation/Library/Android/sdk ANDROID_SDK_ROOT=/Users/workstation/Library/Android/sdk pnpm --filter @djaveb/mobile run build:android:debug`; repeated in the disposable checkout | PASS; Expo prebuild succeeded and Gradle reported `BUILD SUCCESSFUL` (475 tasks). The fresh-checkout build used scoped access to the existing `~/.gradle` cache. APK: `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` (generated, ignored). |
| Nx debug-build target | `ANDROID_HOME=/Users/workstation/Library/Android/sdk ANDROID_SDK_ROOT=/Users/workstation/Library/Android/sdk NX_DAEMON=false pnpm exec nx run mobile:build:android:debug`; repeated independently | PASS; Nx reported one successful task. The verifier had to pass the Android SDK environment variables to Nx. |
| Emulator install and launch | `adb -s emulator-5554 install -r apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk`; `adb -s emulator-5554 shell monkey -p dev.djaveb.app 1`; `adb -s emulator-5554 shell dumpsys activity activities`; repeated with the fresh-checkout APK | PASS; both installs returned `Success`; Android reported `dev.djaveb.app/.MainActivity` resumed on the `minhajna-api35` API 35 arm64 AVD. |
| Kotlin bridge smoke | Started Expo Metro in dev-client mode, reversed port 8081, launched the `exp+djaveb` development-client URL, then pressed the existing **Run Kotlin bridge smoke** control. Read the resulting Android UI hierarchy with `uiautomator dump`. | PASS; rendered native result was `djaveb-native-bridge-ok`. This verifies only the existing local bridge ping, not Shizuku, call control, audio, or product behavior. |

### Limitations and next action

- No physical Android device was attached to ADB during this run; verification used an API 35 arm64 emulator. The first sandboxed ADB daemon start was denied (`Operation not permitted`); the scoped ADB command succeeded after permission escalation.
- Expo emitted a warning that it could not resolve manifest assets; the app bundle loaded and the scaffold screen and Kotlin ping rendered successfully. Gradle also emitted existing upstream deprecation/configuration warnings; they did not fail the build.
- **Next at M01 completion:** proceed to M02, then M03; both are now recorded below.

## M02 — Shared analytics contract and local mobile sink

- **Status:** VERIFIED — independent review passed with no remaining critical, high, or medium findings; executable acceptance checks passed on the API 35 arm64 emulator.
- **Scope:** Shared strict Zod catalog, privacy guard, and bounded local-development queue consumed by mobile. No app startup event is emitted, no product UI was added, and there is no remote sender or external analytics integration.
- **Persistence:** Queue state, event-ID deduplication, and first-open marker are persisted together in app-private Android `SharedPreferences` by one synchronized native append operation and one `commit()`. Independent TypeScript sinks sharing that store cannot both accept first-open. Native reads also prune expired event and event-ID rows with a commit while preserving first-open markers. The native methods use Expo `AsyncFunction`; the TypeScript boundary validates events before persistence and revalidates them on read. Local records expire after 24 hours by default and are capped at 100 events/64 KiB.
- **Catalog corrections:** Event sources are constrained to the authoritative source(s) in §6.2; CTA `location` is a placement enum; live call aggregates require `trialId` and only accept `technicalStatus: completed`; workflow outcomes require a matching technical status; compatibility and device readiness use separate status schemas; raw `deviceModel` is not collected.
- **Local inspection:** In debug builds, `globalThis.__djavebAnalytics` exposes `getInstallationId()`, `record(event)`, and `inspect()` plus local concurrency/expiry checks for Hermes/Metro debugging. It is guarded by `__DEV__`; it does not create a screen, make requests, or emit an event automatically.

### Acceptance evidence

| Requirement | Command / evidence | Result |
|---|---|---|
| Strict known event catalog and redaction | `node --test test/*.test.mjs` from `libs/observability/` | PASS, 11/11; covered catalog shapes, authoritative source rejection, CTA placement semantics, trial IDs, failed live calls rejected as completions, technical-status consistency, mutually exclusive compatibility/device states, and sensitive/unknown-field rejection. |
| Local queue bounds, expiry, and deduplication | Same shared analytics tests | PASS; event size/count bounds, expiry pruning on read, event-ID dedup, separate sinks concurrently sharing one atomic storage contract, preserved first-open marker after expiry, no marker consumption after failed append, and immutable snapshots are covered. |
| No external tracking path | `node --test test/*.test.mjs` from `apps/mobile/` | PASS, 4/4 mobile tests total; static boundary assertions cover no network/console path and the development-only inspector. |
| Type safety and lint | From `apps/mobile/`: `../../node_modules/.bin/tsc --noEmit --project tsconfig.json` and `../../node_modules/.bin/eslint src/lib/analytics.ts modules/djaveb-bridge/index.ts index.ts test`; from `libs/observability/`: `../../node_modules/.bin/tsc --noEmit --project tsconfig.json` and `../../node_modules/.bin/eslint .` | PASS; mobile and observability typechecks and lint succeeded. |
| Android debug and release builds | From `apps/mobile/android/`, offline Gradle `assembleDebug` and `assembleRelease` for `arm64-v8a` | PASS; both builds succeeded, including Kotlin compile of `djaveb-bridge` and `AnalyticsPreferenceStore`. The release Hermes bundle omits `__djavebAnalytics`, `recordConcurrently`, and `verifyExpiryAfterNativeRead`. |
| Native atomic append and concurrent first-open on emulator | Installed rebuilt debug APK on `emulator-5554` (API 35), started Metro, then used Hermes/CDP `__djavebAnalytics.recordConcurrently` to invoke two distinct sinks over the same native store with different first-open event IDs. | PASS; results were `accepted` and `duplicate_first_open`; inspection found exactly one event. Native append prunes expired queue/dedup entries, checks dedup and bounds, and commits event plus marker in one synchronized preference write. |
| Native persistence across process restart | Force-stopped/relaunched the app, inspected through Hermes/CDP, and retried first-open with another event ID. | PASS; snapshot returned `available: true` and one queued event; retry returned `duplicate_first_open`. Test state was stored in emulator-private preferences, not a physical device. |
| Native expiry deletion on read | Through Hermes/CDP, appended a first-open with a 10 ms TTL, waited 50 ms, invoked native-backed inspection, then read persisted SharedPreferences state. | PASS; visible and persisted event counts were 0, persisted event-ID count was 0, first-open marker remained present, and a retry returned `duplicate_first_open`. |
| Native queue capacity | On the API 35 emulator, sent 110 valid events through Hermes/CDP in 11 awaited batches, then inspected the native-backed queue. | PASS; exactly 100 events were accepted and queued; the remaining 10 returned `queue_full`. |
| Dependency/lockfile integrity | Compared the `apps/mobile` and `libs/observability` manifest entries with their `pnpm-lock.yaml` importers; `git diff --check` | PASS; mobile resolves `@djaveb/observability` as `link:../../libs/observability`, which reuses pinned Zod `4.6.7`. No package-manager install was run for M02. |

### Limitations and next action

- The sink is debug-only and local. M02 does not implement transport, remote ingestion, backoff, marketing consent, or production retention; these remain separate planned work and no analytics event is sent externally.
- Emulator validation used a synthetic event on the API 35 arm64 AVD; a physical handset was not tested.
- **Next:** M03 follows this milestone; after M03, proceed to M04 Product Design before implementing product screens.

## M03 — Mobile shell, headless route state, and startup instrumentation

- **Status:** VERIFIED — independent review found no remaining findings, and executable acceptance checks passed on the API 35 arm64 emulator.
- **Shell and route state:** `App` consumes the immutable initial `welcome` route state and returns no product UI. The prior scaffold/bridge-smoke surface was removed; M01's smoke result remains historical evidence. No screen or navigation dependency was added.
- **Startup events:** The Expo entrypoint starts analytics asynchronously before root registration, outside React effects. A per-runtime initializer promise makes repeated calls idempotent; one cold JS-runtime launch is one session, and foreground/resume does not emit a session. Startup telemetry is limited to `__DEV__` because M02 has no remote transport; locale uses the current `ar` fallback.
- **IDs and privacy:** Event and session UUIDs use `libs/core/src/ids.ts`'s validating factory with the existing Kotlin bridge's `UUID.randomUUID()` source. Installation identity remains the app-private M02 ID. Startup events pass the M02 schema and local sink; no external request or startup UI is introduced.

### Acceptance evidence

| Requirement | Command / evidence | Result |
|---|---|---|
| Headless initial route and no product UI | `node --test test/*.test.mjs` from `apps/mobile/`; app source and route-state assertions | PASS; 8/8 mobile tests; `App.tsx` uses the `welcome` route and returns `null` without product components. |
| Startup event semantics and runtime idempotency | Same mobile suite; `mobile-startup.test.mjs` validates events with the shared `AnalyticsEventSchema` and invokes the initializer concurrently and again in a new runtime instance | PASS; first runtime records one first-open and one session; repeated calls in that runtime return one initialization; simulated next runtime deduplicates first-open and records a fresh session. |
| UUID factory | `node --test test/*.test.mjs` from `libs/core/` and core typecheck | PASS; 6/6 core tests, including valid UUID acceptance and malformed provider rejection. |
| TypeScript and lint | Direct `tsc --noEmit` for `apps/mobile` and `libs/core`; ESLint on changed mobile and core files | PASS; all commands exited 0. |
| Android native debug build | `./gradlew --no-daemon assembleDebug -PreactNativeArchitectures=arm64-v8a` with Android SDK variables | PASS; Kotlin bridge compiled and Gradle reported `BUILD SUCCESSFUL`. |
| Metro path alias and real startup persistence | Started offline Metro in Expo dev-client mode; it bundled `apps/mobile/index.ts` (807 modules). Cleared only emulator app data, cold-launched, force-stopped, and cold-launched again on `minhajna-api35` (API 35 arm64); parsed app-private `SharedPreferences` through `run-as` and validated records against `AnalyticsEventSchema`. | PASS; exactly one `app_first_opened`, two `app_session_started` events with distinct valid session UUIDs, event/session IDs distinct, and all events had `mobile` / `development` / `not_applicable` / `ar` metadata plus `appVersion: 0.1.0`. Metro resolved `@djaveb/core/ids`; no manifest or lockfile dependency was added. |

### Limitations and next action

- Verification used the API 35 arm64 emulator; no physical handset was tested. Startup instrumentation is debug-only/local until a real ingestion path is implemented.
- **Next:** proceed to M04 Product Design before implementing product screens.

## M04 — Shared product design system

- **Status:** VERIFIED — the user selected the setup-sheet visual direction and requested purple instead of green; independent review and executable artifact checks passed, with no findings.
- **Scope:** Establishes a shared direction for Android screens S01–S13 and landing pages L01–L06. No UI code or screen implementation was added.
- **Selected direction:** Adaptive system theme with dark target `#0B0D10`, purple accent, restrained Liquid Glass surfaces and white/10 hairlines, bento only for dense metrics, bottom-zone floating dock, partial bottom sheets, inline contextual AI nudges, and purposeful 200–300ms spring interactions.
- **Artifacts:** [Design brief](design/system/brief.md), [shared tokens](design/system/tokens.md), [state inventory](design/system/states.md), [owner selection](design/system/approval.md), and [selected visual target](design/system/selected-visual-target.png).

### Acceptance evidence

| Requirement | Evidence | Result |
|---|---|---|
| Three distinct visual directions and owner selection | Product Design ideation generated three independent mobile directions; user selected direction 3 and specified purple instead of green. The selected concept was revised before being recorded. | PASS; selected target preserves the bottom sheet/dock layout with purple controls and restrained dark glass. |
| Shared design tokens | `docs/demo/design/system/tokens.md` | PASS; records adaptive light/dark palette, purple brand accent, glass/depth, typography, spacing, bento, dock/sheet, AI nudge, motion, accessibility, and landing continuity. |
| S01–S13 and L01–L06 state inventory | `docs/demo/design/system/states.md` | PASS; records audience/purpose, entry/exit, primary action, material states, and acceptance constraints for all planned screen/page families. |
| Selection and approval traceability | `docs/demo/design/system/approval.md` and `brief.md` | PASS; records the selected direction and purple change, clarifies that concept logo/copy are illustrative, and retains screen-specific approval gates. |
| No UI before visual approval | Repository diff and artifact scope | PASS; M04 adds only design documentation, the selected concept image, and this progress entry. |

### Limitations and next action

- The generated wordmark/icon and visible copy are concept-only, not approved brand assets or final localized strings. Screen-specific design, interaction, accessibility, and rendered QA remain required in each owning ticket.
- **Next:** M05 designs S01 against the approved shared system, records its screen-specific states and approval, then implements the welcome/language flow.
