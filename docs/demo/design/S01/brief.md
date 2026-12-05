# S01 welcome and language — screen brief

## Purpose

Welcome an Android business operator to the real Djaveb demo, explain its prerequisites and possible carrier charges, and let them choose a language before continuing into device setup. Do not require an account.

## Audience and flow

- Audience: Algerian small-business owners evaluating the Android demo.
- Entry: first app open or return to incomplete onboarding.
- Exit: continue to the one-screen device setup and readiness checklist (S02).
- Primary action: continue setup.
- Viewport: 390 × 844 dp reference, Android app content only.

## Locale and copy

- Supported locales: Arabic (RTL), French (LTR), and English (LTR).
- A saved in-app choice wins; on first install use the supported Android system locale, then market default, then Arabic.
- The language picker is explicit and available before continuing. Locale selection and restoration must not depend on browser headers.
- The screen states the supervised M20 call-control probe requires Android, Djaveb selected as the default phone app, and an approved recipient; carrier charges may apply. Shizuku is required only for later M19 digital RX/TX media tests, not for POC01 call control.
- The first setup configures the phone for the demo. No account is required before exploring.
- Text shown in `source.png` is illustrative; production strings come from the shared `libs/i18n` catalog after dependency approval and localization review.

## Visual direction

![S01 welcome and language visual target](source.png)

This screen-specific target is grounded in the approved M04 system: dark canvas, visible translucent graphite glass surfaces with restrained edge reflections and depth, white hairline borders, purple as the action color, high-contrast type, and one bottom-zone primary action. It omits the main navigation dock because onboarding precedes the main app. The three language options sit in one continuous glass selector with no separator lines. The generated target's slight CTA tonal variation is illustrative; implementation must use the M04 solid purple action token.

The Product Design brief workflow was applied with a screen-specific brief playback, and the built-in ImageGen tool generated this target from the selected M04 source. No separate Product Design action tool is available in this runtime.

The generated wordmark is plain concept text, not an approved logo. Do not reproduce an invented symbol or claim unsupported device compatibility.

## Accessibility and behavior

- Language choices and Continue have at least 48 dp touch targets and accessible labels.
- Arabic uses RTL layout; French and English use LTR. Identifiers and technical names remain readable.
- Content fits small devices with font scaling and safe-area insets.
- Continue must lead to the implemented S02 setup/readiness checklist. Do not navigate to an empty route, render a generic placeholder, or claim a requirement is ready without current native/API/test evidence.
- “Restore” means restore the chosen locale after process restart; navigation-route restoration is outside S01 unless explicitly added to the ticket.
- Emit one `onboarding_started` event per entry into the welcome screen after locale resolution. A process restart that shows the welcome screen again is a new entry; React re-renders within one entry do not emit duplicates.

## Approval gate

Owner approval is pending in [approval.md](approval.md). No S01 UI code may be written until the target is approved and the navigation/dependency decisions are resolved.
