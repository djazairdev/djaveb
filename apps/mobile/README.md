# Android mobile app

The app is an Expo development build with a local Kotlin module; Expo Go cannot load the native gateway. SDK and React Native versions are pinned as described in [ADR-008](../../docs/adr/ADR-008-expo-development-build.md). `android/` and `ios/` are generated from app config and native plugins; do not hand-edit them.

## Managed SMS gateway

The setup screen pairs an owner-managed phone with a one-time pairing token. Enrollment sends the token and device metadata to the API without a user session; the returned device credential is encrypted with Android Keystore. The owner starts and stops a visible foreground service from setup or its notification. It connects to the authenticated device control socket, reports SIM/SMS readiness and heartbeats, and accepts only scoped OTP send commands.

SMS submission uses Android `SmsManager` in the regular app process, bound to the active Djezzy subscription in SIM slot 1. Shizuku is not used to send SMS. The Android sent callback is the only success receipt. A claimed job is not sent twice; after submission, a missing callback remains ambiguous and is not retried. Calls and live participant speech are disabled.

Android hard-restricts `SEND_SMS`. For the managed OPPO installation, the installer must allowlist that restricted permission at package installation time; the in-app permission prompt alone is insufficient, and an ordinary APK install may remain unable to send. The phone also needs `READ_PHONE_STATE` and notifications enabled so the app can verify SIM 1 and show its running service. Setup must show a ready Djezzy SIM in slot 1 before sending is enabled.

Android's normal `SmsManager` path saves sent messages in the phone's SMS history, which may be included in the phone's configured message backup or sync. The trial sends only owner-approved OTPs, at the approved rate of 5 DZD per SMS. Review these disclosures before enabling the gateway.

## Build and verification

From the repository root, run `pnpm --filter @djaveb/mobile run prebuild:android`, then `pnpm --filter @djaveb/mobile run build:android:debug`. Install `apps/mobile/android/app/build/outputs/apk/debug/app-debug.apk` only through the managed installation process described above. The generated APK is a debug build, not a release or deployment artifact.

Run `pnpm --filter @djaveb/mobile test` and `pnpm --filter @djaveb/mobile run typecheck` for the mobile checks. From `apps/mobile/android`, run `./gradlew :djaveb-bridge:verifyM25GatewayContract :app:assembleDebug` with `ANDROID_HOME` set to the installed Android SDK.

The native contract test covers command shape and expiry, permission/SIM policy, callback result mapping, duplicate receipt policy, and ambiguous recovery policy. `GatewayJobLedgerInstrumentationTest` uses the SDK's platform test runner to exercise SQLite claims across reopen, callback receipt persistence, claimed-to-failed recovery, and submitted-to-ambiguous recovery in an isolated test database. Its source compiles without a Maven test dependency. All four SQLite tests passed on the connected OPPO CPH2203/API 33 using `am instrument`; the test APK had no SMS, phone-state, notification, or gateway foreground-service permissions and was uninstalled after the run. **PARTIALLY VERIFIED overall:** Djezzy SIM 1, installer allowlisting, foreground-service lifecycle, and an actual SMS callback remain physical-device gates. No real SMS was sent.
