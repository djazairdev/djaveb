# S05 visual QA

## Reference and viewport

- **Reference:** [source.png](source.png), user-selected option 2.
- **Target:** Android API 35 emulator, `minhajna-api35`, 780 × 1688 px at 320 dpi (390 × 844 dp).
- **Observed state:** populated response from the local Cloudflare Worker route in English dark mode.

## Checks completed

- The selected hierarchy is rendered: one featured Order confirmation card followed by three unboxed catalog rows separated by inset hairlines. All four entries fit in the target viewport without scrolling; secondary descriptions wrap to multiple readable lines and are not clipped.
- The design uses the approved M04 dark canvas (`#0B0D10`) and solid purple accent without the source gradient, illustrative logo, or inactive bottom navigation.
- Arabic/French/English copy is present for template names, descriptions, and screen states. Direction follows the shared locale helper.
- Accessibility labels, status text, loading/error recovery, back navigation, and 48 dp interactive back/retry targets remain in place. Catalog rows are informational and have no call action.
- Mobile tests, TypeScript, ESLint, Android debug build, and Android release build plus Android lint passed after the layout change.

## Screenshot comparison

**PASS for the S05 content layout at 390 × 844 dp.** The updated screenshot shows the selected featured-plus-grouped-list composition and all four API entries inside the target viewport. It was captured from the installed Android debug app after navigating from S01 through S02. The app loaded the real local Worker catalog response; a direct `GET http://127.0.0.1:8787/api/v1/workflow-templates` returned HTTP 200 with four unavailable templates and an unavailable quota state. No fixture or offline fallback was used.

The debug screenshot includes Expo's developer-tools floating control at the upper right. This is build tooling, not part of the S05 UI, and slightly overlaps the wordmark area. The previous clean 720 × 1600 emulator captures remain available for English and Arabic comparison; the new target-size capture verifies row fit and separator styling.

## Evidence and remaining work

- Updated target viewport: [English dark 390 × 844 dp debug screenshot](screenshots/dark-en-390x844-debug.png) (780 × 1688 px).
- Earlier comparison captures: [English dark top](screenshots/dark-en-top.png), [English dark bottom](screenshots/dark-en-bottom.png), and [Arabic dark RTL](screenshots/dark-ar-top.png).
- S02 action hierarchy: [Arabic dark screenshot](../../evidence/M09-s02-action-priority-dark-ar.png) confirms Browse templates is primary after both checks resolve, Recheck is secondary, and the inline API retry remains usable.
- `CI=true pnpm --dir apps/mobile test` — passed, 24/24.
- `CI=true pnpm --dir apps/mobile run typecheck` — passed.
- `CI=true pnpm exec eslint apps/mobile/src/features/catalog/components/TemplateCatalogScreen.tsx apps/mobile/src/features/catalog/components/WorkflowTemplateRow.tsx` — passed.
- `ANDROID_HOME=/Users/workstation/Library/Android/sdk CI=true pnpm run build:android:debug` — passed.
- `ANDROID_HOME=/Users/workstation/Library/Android/sdk EXPO_PUBLIC_API_BASE_URL=http://127.0.0.1:8787 CI=true pnpm run build:android:release` — release assembly and Android lint passed. An installed release build could not call the local HTTP Worker because Android release blocks cleartext traffic; no product networking policy was changed for this screenshot task.
- Local Worker route probe — HTTP 200 with four unavailable outbound templates and `trialAllowance.status: unavailable`.
- Staging probe `curl -fsS --max-time 10 https://staging.ksarjs.com/api/v1/workflow-templates` — blocked by DNS resolution (`Could not resolve host: staging.ksarjs.com`).
- The emulator is available; no physical Android device was attached during this check.

M09 remains **PARTIALLY VERIFIED** because staging reachability and physical-device validation remain outstanding, and A07 has not implemented a quota source. All call capabilities remain honestly unavailable. The local Worker and emulator verify the catalog UI and response handling only.
