# Workspace smoke check

This local check verifies that Nx discovers the project, TypeScript emits an ES module, and Node loads the emitted module. Use the Node and pnpm versions in the root README.

From the repository root, run `pnpm exec nx run workspace-smoke:test`. Nx runs `workspace-smoke:build` first. The check uses one synthetic fixture and requires no service credentials.
