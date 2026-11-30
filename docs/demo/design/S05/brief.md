# S05 — Template catalog

## Purpose

Give a small-business operator a real, API-backed list of the four versioned outbound workflow templates from W03. The catalog is browseable after the S02 native and API checks finish or reach their bounded deadlines. Browsing does not imply that the phone, call route, workflow executors, or trial quota are ready.

## Source and visual direction

- **Approved target:** [source.png](source.png), the user's selected option 2.
- **Direction:** preserve the approved dark surface (`#0B0D10`), restrained translucency, hairline borders, strong editorial title, purple accents, one featured Order confirmation card, then the other templates as grouped rows with lightweight separators.
- **Adaptations:** use the M04 solid purple treatment without the generated gradient or illustrative logo; keep the app's actual wordmark; use outlined Material Design icons; omit any inactive bottom navigation or call controls.
- **Responsive behavior:** one-column scroll layout; content remains readable on narrow screens and with longer Arabic copy. Arabic uses RTL; French and English use LTR.

## Required behavior

- Load the catalog from the public Hono route through the typed API client and feature hook.
- Render names and descriptions from localized W03 message keys. List only the four approved outbound templates; never include a receptionist template.
- Derive availability from server-reported route, executor, and capability evidence. Unknown/unverified requirements remain unavailable.
- Display a real trial allowance only when the API has a quota source. Until then, show the localized “Trial allowance unavailable” state without inventing a balance.
- Provide loading, populated, empty, error/retry, and back-to-setup states. No row or call action pretends to launch work.
- Do not block catalog browsing because setup checks report errors or time out; live-call readiness stays separate.

## Exit and verification

The screen is implemented and its API, localization, navigation, type, lint, and Android debug-build checks pass. Physical visual comparison is recorded in [qa.md](qa.md); any unavailable device, staging, or screenshot evidence is explicitly marked there.
