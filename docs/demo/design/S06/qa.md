# S06 implementation QA

## Automated checks

- Final verifier run after the version guard and inset corrections: mobile tests passed 29/29, i18n tests passed 8/8, and API-client tests passed 8/8. Mobile, i18n, and API-client type checks and lint passed; `git diff --check` passed. Coverage includes the unsupported order-template version rejection, Arabic digit normalization, and integer-safe money formatting.
- The first i18n test run caught that this Node runtime selects Latin digits for `ar`; normalization was expanded to Arabic-Indic and extended Arabic-Indic numerals, and the full i18n test target then passed.
- `ANDROID_HOME=/Users/workstation/Library/Android/sdk ANDROID_SDK_ROOT=/Users/workstation/Library/Android/sdk CI=true pnpm --dir apps/mobile run build:android:debug` — Android debug APK build passed. It required the installed SDK path and the existing Gradle cache.
- Reviewer correction: sample-fill and validation require `order-confirmation` version 1. The version 2 regression assertion passed in the final mobile test run (29/29).
- Reviewer correction: fixed bottom padding is replaced by an Android bridge query for the navigation-bar inset, converted from px to dp. Missing Activity/window insets return `null`, allowing the visible fallback; a measured zero remains a valid zero. The focused native contract verifies API 30+ versus legacy inset selection, px-to-dp conversion, zero, missing insets, and invalid density.

## Native visual checks

- The existing `minhajna-api35` AVD booted (Android API 35, 720 × 1600 px at 320 dpi, 360 × 800 dp). The debug APK installed and launched; Metro bundled `apps/mobile/index.ts` with no JS error.
- The app reached S05 using the existing S02 path and the local Miniflare-backed API. The order-confirmation card opened despite its unavailable status. The API returned the actual W03 catalog sample; no offline or UI fixture path was used by the app.
- After rebuilding the corrected debug APK, sample-fill showed `SAMPLE-204`, `Linen tablecloth`, `3250.00`, quantity `2`, and `Bir Mourad Rais`. Tapping **Check details** displayed “The details meet the input rules. Nothing was sent and no call was started.” The final capture includes this success state and the Android navigation bar; UI hierarchy bounds put the success message at y=1392–1472 px and navigation at y=1504–1600 px, leaving 32 px (16 dp at the AVD's 2x density) between them. The native bridge contract and APK were built after the correction. No mutation or call was observed.
- The final API 35 capture is [validation-api35-debug.png](screenshots/validation-api35-debug.png). It visibly includes the successful local validation message and Android navigation icons. The view hierarchy reports success text at y=1392–1472 px and the navigation region at y=1504–1600 px, a 32 px (16 dp) gap at 2x density. The Expo development launcher gear remains visible in this debug build; it is developer tooling and is not part of the product UI.
- The earlier screenshot is retained as [superseded API 35 debug evidence](screenshots/validation-api35-debug-before-native-insets.png); it predates native inset querying and is not evidence for the current inset implementation.
- The worker was started locally with the repository’s E2E Wrangler config and Miniflare D1 binding, serving the actual `apps/api/src/index.ts` route on localhost. ADB reverse and localhost-only Metro provided emulator access. The unrelated E2E Turnstile adapter was not invoked.

## Limits

- Screen-reader announcements, keyboard traversal/overlap, larger font scale, light mode, and Arabic RTL form visuals were not independently exercised on the emulator. Focused tests and code inspection do not prove these native behaviors; verifier should retain them as partial until checked.
- No physical phone was attached. The screenshot proves the API 35 emulator path only, not device-specific behavior.
- The corrected native inset contract passed with `ANDROID_HOME=/Users/workstation/Library/Android/sdk ANDROID_SDK_ROOT=/Users/workstation/Library/Android/sdk ./gradlew --no-daemon :djaveb-bridge:verifyM10InsetContract --console=plain`. The corrected Android debug APK built with `ANDROID_HOME=/Users/workstation/Library/Android/sdk ANDROID_SDK_ROOT=/Users/workstation/Library/Android/sdk ./gradlew --no-daemon :app:assembleDebug --console=plain -PreactNativeArchitectures=arm64-v8a` and was installed on the API 35 AVD. An additional independent Gradle rerun by the verifier was blocked by sandbox permissions; the original corrected native contract and APK build remain passed evidence.
- Independent screen-reader, keyboard, larger-font, light-mode, and Arabic RTL form checks remain partial. No physical phone was attached. The Expo dev launcher overlay is present in the debug evidence.
- No browser was opened or used. The user prefers browser UI checks.
