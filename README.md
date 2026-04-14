# COOP Monorepo

COOP is a Git-native engineering orchestration toolkit that models work as files and task graphs, then derives planning and execution workflows from that single source of truth.

## Packages

- `packages/core` (`@kitsy/coop-core`): core models, parsing, validation, graph, and planning logic.
- `packages/cli` (`@kitsy/coop`): command-line interface and published `coop` binary.
- `packages/docs` (`@kitsy/coop-docs`): publishable framework-agnostic documentation content for Astro Starlight and other static docs consumers.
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
coop help-ai --format json

# local install inside another repo
pnpm add -D @kitsy/coop
pnpm exec coop --help
```

For published docs content usage:

```bash
pnpm add @kitsy/coop-docs
```

Both local and global installs operate on the nearest parent workspace containing `.coop/` or `.git/`.

Command shape rule:
- When a command accepts an entity reference, the entity noun is optional. For example, `coop show PM-100` and `coop show task PM-100` are equivalent.
- Commands without an entity reference, such as `coop next`, remain task-first workflow surfaces.

AI backends now support both direct API providers and installed code-agent CLIs:
- API/LLM: `openai`, `anthropic`, `gemini`, `ollama`, `mock`
- CLI/code-agent: `codex_cli`, `claude_cli`, `gemini_cli`

For AI-oriented capability discovery:

```bash
coop help-ai
coop help-ai --format json
coop help-ai --format markdown
coop help-ai --selection --format markdown
coop help-ai --state-transitions --format json
coop help-ai --artifacts --format markdown
coop help-ai --post-execution --format markdown
coop help-ai --initial-prompt --strict --repo C:/path/to/repo --delivery MVP --command coop.cmd
coop help-ai --initial-prompt --rigour balanced --repo C:/path/to/repo --delivery MVP --command coop.cmd
coop config artifacts.dir docs/agent-artifacts
```

Agent workflow notes:
- `coop complete <id>` / `coop complete task <id>` is not a shortcut from `in_progress`; agents should move a task through `coop review <id>` / `coop review task <id>` first.
- `coop start <id>` / `coop start task <id>` can resume blocked work directly when `blocked -> in_progress` is allowed by the effective workflow map.
- `coop unblock <id>` / `coop unblock task <id>` always returns a task to `todo`; it does not restore a previous status.
- `coop workflow transitions show|set|add|remove|reset` is the operator-facing surface for lifecycle policy.
- only actual multi-step recovery auto-hops create transition-audit artifacts; direct transitions do not.
- balanced initial prompts are the recommended default for normal implementation sessions.
- when an agent is unsure about selection, lifecycle, artifact placement, or what to do after finishing a task, it should call the focused `help-ai` topic command instead of guessing.
- strict initial prompts now instruct agents to stop after finishing the selected task and wait instead of auto-picking follow-up work.

Windows note:
- PowerShell may resolve global npm CLIs to the generated `.ps1` shim first.
- If automation or agent sessions hit execution-policy issues, use `coop.cmd` explicitly.

## Workspace Layout

COOP v2 uses one workspace model for both repo-local and global installs:

```text
.coop/
  config.yml
  projects/
    <project.id>/
      config.yml
      tasks/
      ideas/
      tracks/
      deliveries/
      resources/
      templates/
      plugins/
      hooks/
      runs/
      decisions/
      history/
      .index/
```

- `.coop/config.yml` is workspace config
- `.coop/projects/<project.id>/config.yml` is project config
- commands auto-select the only project in a single-project workspace
- in multi-project workspaces, use `--project <id>` or `coop project use <id>`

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
coop init --yes
coop init --name "Web App" --id webapp --aliases heypkv,frontend --naming "<TYPE>-<TITLE16>-<SEQ>"
coop project list
coop project show
coop project create docs --name "Docs"
coop project use docs
coop naming
coop naming preview "Natural-language COOP command recommender"

# Create entities
coop create task "Implement webhook pipeline"
coop create task --title "Lock auth contract" --acceptance "Contract approved,Client mapping documented" --tests-required "Contract fixture test" --authority-ref docs/webapp-mvp-plan.md#auth
coop create task --from-file task-draft.yml
cat task-draft.md | coop create task --stdin
coop create task --from IDEA-101 --ai
coop config ai.provider codex_cli
coop create idea --from-file idea-draft.yml
cat idea-draft.md | coop create idea --stdin
coop refine idea IDEA-101
coop refine task PM-100
coop apply draft --from-file .coop/projects/<project.id>/tmp/refinements/task-PM-100.yml
coop create idea "Subscription page"
coop create track --name "Backend" --profiles backend_team --max-wip 6
coop create delivery --name MVP --scope PM-100,PM-101 --target-date 2026-06-01

# Query and inspect
coop list tasks --status todo
coop list ideas
coop show task PM-100
coop show idea IDEA-100

# Workflow and graph
coop next
coop pick --track backend --claim --actor dev1
coop start PM-100 --claim --actor dev1
coop review PM-100
coop complete PM-100
coop block PM-100
coop unblock PM-100
coop cancel PM-100
coop reopen PM-100
coop workflow transitions show
coop workflow transitions add in_review blocked
coop transition task PM-100 in_progress
coop transition task PM-100 done --user contrib-user --force
# Plugin trigger example (from .coop/projects/<project.id>/plugins/console-log.yml)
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
coop help-ai --selection --format markdown
coop help-ai --state-transitions --format json
coop help-ai --artifacts --format markdown
coop help-ai --post-execution --format markdown
coop help-ai --initial-prompt --rigour balanced --repo C:/path/to/repo --delivery MVP --command coop.cmd
cat refinement.yml | coop apply draft --stdin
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
coop migrate workspace-layout --to v2 --yes
coop migrate workspace-layout --to v2 --name "Web App" --id webapp --aliases heypkv,frontend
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

# Inspect and customize ID naming
coop naming
coop naming preview "Natural-language COOP command recommender"
coop config id.naming "<TYPE>-<TITLE16>-<SEQ>"
coop config id.naming "<TYPE>-<TITLE24>"
coop config id.naming "<TRACK>-<SEQ>"
coop config project.name "Payments Platform"
coop config project.id payments-platform
coop config project.aliases pay,ledger.master
coop config artifacts.dir docs/agent-artifacts
coop config ai.provider openai
coop config ai.model gpt-5-mini
coop config workflow.task-transitions.in_review done,todo,blocked,canceled

# Provider env vars (depending on ai.provider)
# OPENAI_API_KEY | ANTHROPIC_API_KEY | GEMINI_API_KEY

# Example provider config in .coop/projects/<project.id>/config.yml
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

# GitHub config in .coop/projects/<project.id>/config.yml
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
- `docs/coop_v1_to_v2_migration.md`

## Known Limitations

- `coop run task` still uses a guarded local runtime and does not yet cover the full production agent lifecycle implied by the UI/MCP roadmap.
- `coop ui` is a local dev server and read-only viewer. It does not support write operations or auth.
- GitHub sync currently covers pull request lifecycle only; issue sync and richer repo automation remain future work.
- Cross-repo dependencies resolve through the read-only API server, but the main interactive CLI planning path is still local-first.
- Global config-home support is currently limited to CLI logs under `~/.coop/`; the global multi-project workspace manager is not yet fully built out beyond the shared v2 layout.

