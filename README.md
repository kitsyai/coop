# COOP Monorepo

COOP is a Git-native engineering orchestration toolkit that models work as files and task graphs, then derives planning and execution workflows from that single source of truth.

## Packages

- `packages/core` (`@kitsy/coop-core`): core models, parsing, validation, graph, and planning logic.
- `packages/cli` (`@kitsy/coop`): command-line interface and published `coop` binary.
- `packages/ai` (`@kitsy/coop-ai`): agent contract, routing, sandbox, execution, and decomposition runtime.
- `packages/ui` (`@kitsy/coop-ui`): local read-only dashboard for status, delivery health, and graph views.
- `packages/mcp` (`@kitsy/coop-mcp`): MCP server for COOP tools and resources over `stdio`.

## Install And Build

```bash
pnpm install
pnpm build
```

For CLI usage:

```bash
# global install
npm i -g @kitsy/coop
coop --help

# local install inside another repo
pnpm add -D @kitsy/coop
pnpm exec coop --help
```

Both local and global installs operate on the nearest parent workspace containing `.coop/` or `.git/`.

## Tests

```bash
pnpm test
```

## Implementation Status

- Completed: Phase 0, Phase 1, Phase 2, Phase 3.1, Phase 3.2, Phase 3.3, Phase 3.4, Phase 3.5, Phase 3.6, Phase 4.1, Phase 4.2, Phase 4.3, Phase 5.1, Phase 5.2, Phase 5.3, Phase 5.4, Phase 6.1, Phase 6.2, Phase 6.3
- Quality gates completed: Q.1 (coverage audit), Q.2 (documentation sync), Q.3 (performance benchmark)
- Next: MCP/AI compliance hardening and the interactive UI foundation track

## Working Commands

```bash
# Workspace bootstrap
coop init

# Create entities
coop create task "Implement webhook pipeline"
coop create task --from IDEA-101 --ai
coop create idea "Subscription page"
coop create track --name "Backend" --profiles backend_team --max-wip 6
coop create delivery --name MVP --scope PM-100,PM-101 --target-date 2026-06-01

# Query and inspect
coop list tasks --status todo
coop list ideas
coop show task PM-100
coop show idea IDEA-100

# Workflow and graph
coop transition task PM-100 in_progress
coop transition task PM-100 done --user contrib-user --force
# Plugin trigger example (from .coop/plugins/console-log.yml)
coop transition task PM-100 in_review --actor prashant
coop assign task PM-100 --to prashant --actor lead-user
coop status
coop graph validate
coop graph next --delivery MVP
coop graph critical-path MVP

# Planning and views
coop plan delivery MVP
coop plan delivery MVP --monte-carlo --iterations 5000
coop plan capacity backend
coop view kanban
coop view timeline --delivery MVP
coop view velocity
coop view burndown --delivery MVP
coop view capacity
coop ui
coop run task PM-100 --dry-run
coop run task PM-100
coop serve --port 3847

# MCP
pnpm --filter @kitsy/coop-mcp build
coop-mcp --repo C:/path/to/repo

# GitHub PR sync
coop transition task PM-100 in_review
coop webhook github --port 8787

# Index management
coop index status --verbose
coop index rebuild

# Schema migration
coop migrate --dry-run --to 2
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
coop config project.name "Payments Platform"
coop config project.id payments-platform
coop config project.aliases pay,ledger.master
coop config ai.provider openai
coop config ai.model gpt-5-mini

# Provider env vars (depending on ai.provider)
# OPENAI_API_KEY | ANTHROPIC_API_KEY | GEMINI_API_KEY

# Example provider config in .coop/config.yml
# ai:
#   provider: openai   # openai | anthropic | gemini | ollama | mock
#   model: gpt-5-mini
#   timeout_ms: 60000
#   openai:
#     api_key_env: OPENAI_API_KEY
#   anthropic:
#     api_key_env: ANTHROPIC_API_KEY
#   gemini:
#     api_key_env: GEMINI_API_KEY
#   ollama:
#     base_url: http://localhost:11434

# Advisory authorization checks (config-driven)
coop create delivery --name "Q2 Release" --commit --user lead-user

# GitHub config in .coop/config.yml
# github:
#   owner: kitsy
#   repo: coop
#   base_branch: main
#   token_env: GITHUB_TOKEN
#   webhook_secret_env: GITHUB_WEBHOOK_SECRET
#   merge_method: squash

# Cross-repo API config
# api:
#   host: 127.0.0.1
#   port: 3847
#   remotes:
#     platform-repo:
#       base_url: http://127.0.0.1:3848
```

## Specifications

See the `docs/` directory for implementation specs:

- `docs/coop_architecture_v2.md`
- `docs/coop_task_schema_v2.md`
- `docs/coop_scheduler_spec_v2.md`
- `docs/aliasing.md`

Operator docs:

- `USAGE.md`
- `COMMON_ERRORS.md`
- `CHANGELOG.md`

## Known Limitations

- `coop run task` still uses a guarded local runtime and does not yet cover the full production agent lifecycle implied by the UI/MCP roadmap.
- `coop ui` is a local dev server and read-only viewer. It does not support write operations or auth.
- GitHub sync currently covers pull request lifecycle only; issue sync and richer repo automation remain future work.
- Cross-repo dependencies resolve through the read-only API server, but the main interactive CLI planning path is still local-first.
- Global config-home support is currently limited to CLI logs under `~/.coop/`; repo data still lives in the current workspace `.coop/`.

