# Djaveb shared product design brief

## Purpose

Set one premium visual system for the Android product and landing experience. The user should understand device prerequisites, prepare Shizuku, select a workflow, make an explicitly authorized test call, and read its actual outcome without being pushed into an account or web dashboard.

## Audience and surfaces

- Algerian small-business owners and operators evaluating AI voice workflows.
- Android app across welcome, compatibility, setup, readiness, templates, call review, live call, results, history, feedback, settings, and recovery.
- Arabic RTL first, with French and English. A saved in-app language choice wins; on a fresh install, treat a supported Android system locale as the user's initial language preference, then fall back to the market default and Arabic. Provide an explicit language switch and do not infer language from identity or browser `Accept-Language`.
- Mobile-first landing pages use the same brand colors and typography principles while adapting layout to web.

## Selected visual target

The selected direction is the guided setup-sheet concept, revised with purple accents at the user's request. The preview uses the S05 home/template-catalog context to show the shared glass surfaces, bottom navigation dock, contextual hint, and partial bottom sheet. It guides the shared system; it is not an approved final S05 screen or final copy.

![Selected Djaveb visual direction](selected-visual-target.png)

## Existing context and assumptions

- Product Design saved user context was not present during the local preflight.
- The mobile app had no existing product screen or token library. The dashboard's old green/neutral CSS palette is an existing reference, but the user selected purple as the product accent for this design system.
- The generated wordmark mark is illustrative only. Use an approved brand asset if one becomes available; do not treat the generated mark as a final logo.
- Preview text is concept copy. Final strings belong in `libs/i18n` and require localization review.
- Screen-specific structure, copy, and material states remain design gates under their implementation tickets.

## Product and safety constraints

- State device, Shizuku, test-number, AI, operator-charge, and call-mode prerequisites truthfully.
- A live call requires an explicit, authorized action; no automatic dialing, fake connected state, fabricated result, or unsupported-device guarantee.
- Keep templates simple and data-driven. Do not turn the app into a generic analytics dashboard.
- Use one primary action per screen, progressive disclosure, accessible contrast, 48dp touch targets, RTL-aware layout, and no raw transcript by default.
- No screen implementation is included in M04. S01 and other screens need their own design target and approval before code.
