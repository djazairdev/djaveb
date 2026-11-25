# djaveb

Experimental workspace for the [Algerian AI Voice Automation Platform](docs/AI-Voice-Platform-PRD.md).

## Local setup

Use Node.js 26.13.0 (`nvm use` with `.nvmrc`) and pnpm 11.25.0.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
```

`pnpm exec nx show projects` lists the projects Nx discovers. The [workspace smoke check](experiments/workspace-smoke/README.md) compiles a small TypeScript fixture and tests the emitted module. Independently runnable experiments belong under `experiments/`, and architecture decisions belong under [`docs/adr/`](docs/adr/README.md).
