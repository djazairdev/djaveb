# Founders Coffee source notice

The following Djaveb dashboard scaffold files are adapted from `djazairdev/founders.coffee`, source commit `4b3613c9f86793ef9d5d3cf79715cea2158a6d04`:

- `apps/dashboard/vite.config.ts`
- `apps/dashboard/src/router.tsx`
- `libs/auth/src/index.ts`
- `libs/db/src/schema.ts`

The source repository identifies its code as `AGPL-3.0-only`. The corresponding license text is preserved in [LICENSE-AGPL-3.0-only.txt](LICENSE-AGPL-3.0-only.txt). Each adapted source file also contains a provenance and license notice.

The dashboard Vite plugin wiring and router setup were reused. The auth factory and D1/Drizzle table definitions adapt the source project's Better Auth per-request setup, organization membership plugin, and auth table patterns. No provider integrations, phone authentication, product flows, or source migrations were copied; the Djaveb migration and all other application behavior were written for this project.

This notice records provenance; it is not a legal conclusion about distribution or deployment. The D-03 packet's LEG-08 review remains open for the exact application and distribution model.
