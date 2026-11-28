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
- **Next:** proceed to M02 (shared analytics event schema and local sink), followed by M03, without adding product screens before the design gate.
