# Public landing site

The TanStack Start public app serves the unauthenticated Djaveb landing and about pages. It presents AI voice automation for Algerian cash-on-delivery order confirmation in Darija and French, explains that calls run from merchant-owned Android devices, and states that ambiguous outcomes go to human review.

All user-facing copy comes from `libs/i18n` in Arabic, French, and English, with Arabic as the fallback and direction driven by the active locale. The app renders the locale resolved on the server from the `djaveb.locale` and `djaveb.market-default` cookies. It calls no authenticated endpoint and holds no API service binding; staging deployment still requires an approved hostname and route, which this scaffold does not record.

Run the app checks from the repository root after installing the frozen workspace dependencies:

- `nx run public:build` builds the Worker and asserts the build output is safe.
- `nx run public:typecheck` typechecks the app after building the generated route tree.
- `nx run public:test` runs the Node contract tests for the public i18n surface.
- `nx run public:lint` runs ESLint with the workspace boundary and comment rules.
- `nx run public:e2e` runs the Playwright landing checks against local Workers (API plus public app) via `e2e/local-workers.mjs`; see `e2e/README.md` for the topology and blocked coverage.
