# S07 unavailable-branch QA

## Automated checks

- `CI=true pnpm --dir apps/mobile test` — passed 31/31, including success gating, valid unavailable API state, available/unknown/malformed rejection, payload-free route state, safe return, and the single allowed action.
- `node --test libs/i18n/test/*.test.mjs` — passed 9/9, including every S07 message in Arabic, French, and English and Arabic RTL direction.
- `CI=true pnpm --dir apps/mobile typecheck` and `CI=true pnpm --dir libs/i18n exec tsc --noEmit --project tsconfig.json` — passed.
- `CI=true pnpm --dir apps/mobile exec eslint .` and `CI=true pnpm --dir libs/i18n exec eslint .` — passed.
- `git diff --check` — passed.
- Android debug build `ANDROID_HOME=/Users/workstation/Library/Android/sdk ANDROID_SDK_ROOT=/Users/workstation/Library/Android/sdk ./gradlew --no-daemon :app:assembleDebug --console=plain -PreactNativeArchitectures=arm64-v8a` — passed. No packages were installed or changed.
- `CI=true npm run ui:dev` started Vite 8.4.0 on `127.0.0.1:3000`; startup logs were clean after local-listen permission was granted. No browser was opened.

## Scope and limitations

- Only the unavailable branch is implemented. This does not implement full M11 destination entry, consent, authorization, masking, or call initiation.
- No physical device or call-route integration is required for this unavailable-only UI slice. No browser or native screenshot review was performed; native visual and broader accessibility inspection remain pending.
- The navigation contract tests use the catalog availability response shape but do not make a Miniflare/API request or capture the full Worker-to-S07 flow. The app's existing catalog hook remains the source of runtime availability.
- No order input, destination, consent, call request, run, API mutation, or simulated outcome is created by this screen.
