# Djaveb shared visual tokens

These are the approved starting tokens from the selected M04 direction. Screen-specific designs may refine them while retaining the purple brand accent and dark glass visual language.

## Theme and color

The app follows the Android system theme. Dark mode is the selected visual target; M04 does not add an unapproved manual theme setting.

| Role | Dark | Light counterpart |
|---|---|---|
| Canvas | `#0B0D10` | `#F6F4FA` |
| Solid surface | `#11141A` | `#FFFFFF` |
| Raised surface | `rgba(255,255,255,0.08)` | `rgba(255,255,255,0.88)` |
| Glass surface | `rgba(255,255,255,0.06)` | `rgba(255,255,255,0.76)` |
| Hairline | `rgba(255,255,255,0.10)` | `rgba(31,26,42,0.12)` |
| Primary text | `#F5F3FA` | `#1F1A2A` |
| Secondary text | `#B9B5C4` | `#595466` |
| Muted text | `#918A9D` | `#716B7E` |
| Brand primary | `#7C3AED` | `#6D28D9` |
| Brand pressed | `#6D28D9` | `#5B21B6` |
| Brand highlight | `#C4B5FD` | `#6D28D9` |
| Success status | `#2DD4BF` | `#0F766E` |
| Text on primary | `#FFFFFF` | `#FFFFFF` |
| Focus ring | `#C4B5FD` | `#6D28D9` |

Use purple for brand actions and selected states; do not use the old green as a brand accent. Keep warning amber, error rose, and success teal semantically distinct from the brand color. Check text and icon contrast against the rendered glass composition for every screen; do not assume blur or transparency improves legibility.

## Surface and depth

- Use low-opacity glass layers with about 6% white fill and 10% white hairlines over `#0B0D10`.
- Reserve stronger translucency and optical depth for the floating dock and bottom sheets. Keep text on a stable, readable surface.
- Use backdrop blur sparingly and provide a solid-surface fallback when transparency is reduced or unsupported.
- Keep surfaces and actions flat by default; avoid decorative background gradients, neon glow, card stacks, and glass behind every component. The selected preview's subtle CTA tonal variation is illustrative; implementation should use the solid primary token.

## Layout and components

- Design reference viewport: 390 × 844. Content uses RTL-aware logical alignment and safe-area insets.
- Spacing scale: 4, 8, 12, 16, 24, 32, and 40dp; mobile side inset 20dp.
- Minimum interactive target: 48 × 48dp. Provide a visible focus state and screen-reader labels.
- Bento layout is for genuinely dense readiness or usage metrics only. Use grouped rows for template lists and other content.
- Floating glass navigation dock stays in the bottom thumb zone. Its current product areas are Home, Templates, History, and Settings; localize names and order with RTL.
- Use partial-height bottom sheets for contextual choices and details instead of full-screen modals. Preserve the user's place and keep the dock visible only when it remains unobscured and operable.
- Use one primary action per screen and disclose live-call prerequisites before the user reaches an authorized call action.

## Typography and localization

- Use platform system fonts; Arabic uses the platform Arabic fallback. The web surface may retain its existing Inter/system sans pairing for Latin text with an Arabic-capable fallback.
- Use bold, high-contrast editorial headings and readable 16sp body copy. Keep line lengths short and avoid dense paragraphs.
- Arabic is RTL; French and English are LTR. A saved in-app choice wins; on first install a supported Android system locale is the initial user preference, followed by market default and Arabic fallback. Never use browser `Accept-Language`. Numbers, UUIDs, and technical identifiers keep readable LTR direction inside RTL layouts.
- Final user-facing strings are stored in `libs/i18n`; generated preview text is not approved product copy.

## Contextual AI and motion

- Show AI guidance as a quiet inline suggestion tied to the current device or workflow state. It is not a chatbot bubble or a conversation feed.
- Suggestions must be actionable, bounded by observed state, and absent when the app lacks enough information. Never imply the model has completed an action it has not performed.
- Use purposeful 200–300ms spring transitions for tab changes, card state changes, and bottom-sheet motion. Avoid bounce for routine actions; honor reduced-motion settings with a short non-spring transition.

## Landing continuity

- Reuse the purple accent, dark/light surfaces, type hierarchy, and restrained glass treatment on the landing site.
- Adapt layout to web; do not copy the mobile dock to web or turn the landing page into a dashboard.
- Keep release state, tested-device claims, call proof, pricing, and consent language tied to verified product evidence.
