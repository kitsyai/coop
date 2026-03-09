# COOP Monorepo

COOP is a Git-native engineering orchestration toolkit that models work as files and task graphs, then derives planning and execution workflows from that single source of truth.

## Packages

- `packages/core` (`@kitsy/coop-core`): core models, parsing, validation, graph, and planning logic.
- `packages/cli` (`@kitsy/coop`): command-line interface and published `coop` binary.
- `packages/ai` (`@kitsy/coop-ai`): agent runtime shell (to be implemented in later phases).
- `packages/ui` (`@kitsy/coop-ui`): dashboard shell (to be implemented in later phases).
- `packages/mcp` (`@kitsy/coop-mcp`): MCP server shell (to be implemented in later phases).

## Install And Build

```bash
pnpm install
pnpm build
```

## Tests

```bash
pnpm test
```

## Specifications

See the `docs/` directory for implementation specs:

- `docs/coop_architecture_v2.md`
- `docs/coop_task_schema_v2.md`
- `docs/coop_scheduler_spec_v2.md`

