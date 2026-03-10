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

## Alias And Config Usage

```bash
# Add aliases (underscore becomes dot in canonical form)
coop alias PM-USER-260310-AB12CD34 PAY_UPI FOOD_RECEP-1

# List aliases (supports wildcard)
coop list alias PAY*

# Resolve by alias in existing commands
coop show task PAY_UPI
coop transition task PAY_UPI in_progress

# Control alias index data format
coop config index.data yaml
coop config index.data json

# Customize ID naming template
coop config id.naming "<TYPE>-<USER>-<YYMMDD>-<RAND>"
coop config id.naming "<TRACK>-<SEQ>"

# Phase 2 planning/view commands
coop create track --name "Backend" --profiles backend_team --max-wip 6
coop create delivery --name MVP --scope PM-100,PM-101 --target-date 2026-06-01
coop plan delivery MVP
coop plan capacity backend
coop graph critical-path MVP
coop view kanban
coop view timeline --delivery MVP
coop migrate --dry-run --to 2
```

## Specifications

See the `docs/` directory for implementation specs:

- `docs/coop_architecture_v2.md`
- `docs/coop_task_schema_v2.md`
- `docs/coop_scheduler_spec_v2.md`
- `docs/aliasing.md`

