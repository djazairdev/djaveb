# ADR-008: Expo development build for the initial Android scaffold

- **Status:** accepted
- **Date:** 2026-11-26
- **Decision owner:** Product owner
- **Scope:** initial React Native/Kotlin Android scaffold in `apps/mobile`

## Context

The PRD chooses React Native with TypeScript for the user interface and Kotlin/Gradle for native Android responsibilities. It requires a small native bridge spike to decide between Bare React Native and an Expo development build; Expo Go cannot load an app-local Kotlin module. The first scaffold must build a real Android APK, exercise a local native bridge, avoid product behavior, and add a pull-request APK build with a reviewed merged-permission allowlist.

## Alternatives considered

1. **Bare React Native:** direct Gradle and manifest control; it would need its own integration spike and Expo-module configuration if reusing the selected local Kotlin Expo-module shape.
2. **Expo development build:** Expo prebuild generates the Android project, a development client supplies the custom app runtime, and local Kotlin modules are auto-linked by Expo Modules.

## Evidence

- The product owner reports that the authorized Ittro reference checkout completed a fresh Expo prebuild, compiled its local Kotlin module into an Android APK without release credentials, and passed its merged-permission allowlist. The inspected checkout is `/Users/workstation/ittro-project` at commit `bec0d32d4bc5fbcddec52f08c9dc5b9fed0f725f`; the reusable references are its `.github/actions/apk/action.yml`, `.github/workflows/ci.yml`, `modules/ittro-sensors/android/build.gradle`, and Expo module registration layout. Djaveb reuses the build and review patterns only; it does not copy Ittro application behavior.
- Expo SDK 58 documents React Native 0.88 and React 19.3 compatibility. Expo's SDK 58 development-client documentation recommends `expo-dev-client` `~58.0.21`. Exact app package versions are pinned in `apps/mobile/package.json`; `@nx/expo` is not used because ordinary Nx command targets can run the Expo and Gradle toolchain without adding another plugin.
- Expo's local module documentation confirms that an app-local module under `modules/` can register an Android Kotlin module through `expo-module.config.json` and the Expo Modules Gradle plugin.
- No Bare React Native head-to-head was available. This is a starting-path selection supported by positive Expo build/reuse evidence, not a comparative performance result.

## Decision

Use an Expo development build with a local Android-only Kotlin Expo module for the initial scaffold. Pin Expo SDK 58.0.26, Expo Dev Client 58.0.21, Expo Modules Core 58.1.0, React Native 0.88.1, and React 19.3.1. The sole native operation is a user-triggered `ping()` smoke that returns a fixed module marker and displays it in the scaffold screen.

## Constraints

- Do not add Shizuku, call/SIM/phone-state permissions, microphone or audio capture, carrier operations, provider/model requests, product API requests, or call flows in this scaffold.
- Keep the app manifest permission list empty. Block Expo-added `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, and `VIBRATE` permissions through `android.blockedPermissions`. Audit the merged APK and permit only the minimum Expo development-client and Android-generated baseline recorded in `apps/mobile/android-permissions-allowlist.json`. The development client uses local Metro connectivity; this is not a product network integration.
- Generate Android project files with `expo prebuild --clean`; do not hand-edit generated native files. Keep the Kotlin bridge app-local and Android-only.
- The APK is an engineering development artifact, not a production release or store-ready build. No release secret or signing key is used in CI.

## Consequences and limitations

- The initial Android scaffold now has a reproducible Expo/prebuild/Gradle route and one native bridge smoke point. Expo Go is not a supported test runtime for this native module.
- The selected scaffold does not implement Shizuku or prove any Shizuku-mediated call-control or audio capability. The Djaveb native module still requires its own built-APK and physical-device smoke verification; this record does not claim that test has passed.
- The Ittro evidence demonstrates reuse/buildability in that project only. On 2026-11-26, a clean Djaveb Expo prebuild and release-variant APK build succeeded; `aapt2 dump permissions` showed only declarations in the reviewed allowlist, with the three blocked permissions absent. This verifies build and permission policy only; the Djaveb native bridge still needs a physical-device smoke test.
- `device-gateway`, `call-jobs`, and `voice-agent` remain private TypeScript package boundaries, not independent Workers. Their implementation gates remain D-19/D-24 and G2.

## Fallback and migration

If the pinned Expo development-build path cannot generate a fresh APK or register the local bridge under the checked-in permission allowlist, record the reproducible failure and revisit ADR-008 before adding another native toolchain. A Bare React Native spike is the fallback comparison; do not silently switch frameworks.

## References

- [PRD native architecture and framework spike](../AI-Voice-Platform-PRD.md)
- [Expo SDK 58 compatibility reference](https://docs.expo.dev/versions/v58.0.0/)
- [Expo Dev Client SDK 58 reference](https://docs.expo.dev/versions/v58.0.0/sdk/dev-client/)
- [Expo local native module guide](https://docs.expo.dev/modules/get-started/)
- [Expo local module configuration](https://docs.expo.dev/modules/module-config/)
- [npm Expo package versions](https://www.npmjs.com/package/expo?activeTab=versions)
- [npm Expo Dev Client package versions](https://www.npmjs.com/package/expo-dev-client?activeTab=versions)
- [npm React Native package versions](https://www.npmjs.com/package/react-native?activeTab=versions)
- Ittro CI and module reference at commit `bec0d32d4bc5fbcddec52f08c9dc5b9fed0f725f` (local checkout path above).
