# COOP Usage

One-stop command reference for the current COOP CLI and MCP workflow.

## Global Prerequisites

- Node.js `>= 20`
- `pnpm install`
- `pnpm build` if you want the built binaries
- Run `coop` from inside a Git repository or any directory tree that already contains `.coop/`
- For most commands, the repository must already contain `.coop/`

Install patterns:
```bash
# global
npm i -g @kitsy/coop
coop --help
coop help-ai --format json
coop help-ai --selection --format markdown
coop help-ai --state-transitions --format json
coop help-ai --artifacts --format markdown
coop help-ai --post-execution --format markdown
coop help-ai --initial-prompt --strict --repo C:/path/to/repo --delivery MVP --command coop.cmd
coop help-ai --initial-prompt --rigour balanced --repo C:/path/to/repo --delivery MVP --command coop.cmd

# local in a repo
pnpm add -D @kitsy/coop
pnpm exec coop --help
```

## Bootstrap

Requires:
- a Git repository

Usage:
```bash
coop init
coop init --yes
coop init --name "Web App" --id webapp --aliases heypkv,frontend --naming "<TYPE>-<TITLE16>-<SEQ>"
coop project list
coop project show
coop project create docs --name "Docs"
coop project use docs
coop naming
coop naming preview "Natural-language COOP command recommender"
```

What it creates:
- `.coop/` workspace structure
- `.coop/config.yml`
- `.coop/projects/<project.id>/config.yml`
- `.coop/.ignore`
- `.coop/.gitignore`
- `.coop/projects/<project.id>/templates/*`
- `.coop/projects/<project.id>/plugins/console-log.yml`
- `.coop/projects/<project.id>/plugins/github-pr.yml`
- Git hooks and merge driver config

Project selection:
- single-project workspaces auto-select the only project
- multi-project workspaces require `--project <id>` or `coop project use <id>`
- interactive shells can prompt for project identity during `coop init`
- `coop init --yes` uses the repo folder name and its slug as defaults
- `coop init` also prompts for the ID naming template and shows the default value explicitly

Windows note:
- PowerShell may prefer the global npm-generated `coop.ps1` shim.
- If an agent session is blocked by script execution policy, run `coop.cmd` explicitly.

## Create Work Items

Requires:
- `.coop/`

Usage:
```bash
coop create idea "Subscription page"
coop create idea --from-file idea-draft.yml
cat idea-draft.md | coop create idea --stdin
coop create task "Implement subscription endpoint"
coop create task --id PM-101 --title "Webhook ingestion" --track backend --priority p1
coop create task --title "Lock auth contract" --acceptance "Contract approved,Client mapping documented" --tests-required "Contract fixture test" --authority-ref docs/webapp-mvp-plan.md#auth
coop create task --from-file task-draft.yml
cat task-draft.md | coop create task --stdin
coop create task --from IDEA-101 --ai
coop refine idea IDEA-101
coop refine task PM-101
coop apply draft --from-file .coop/projects/<project.id>/tmp/refinements/task-PM-101.yml
coop create track --name "Backend" --profiles backend_team --max-wip 6
coop create delivery --name MVP --profiles backend_team --scope PM-101,PM-102 --target-date 2026-06-01
coop create delivery --name "Q2 Release" --commit --user lead-user
```

Dependencies:
- `coop create idea --from-file/--stdin` accepts a simple idea draft in YAML or markdown frontmatter and canonicalizes it before writing the final idea file
- `coop create task --from ... --ai` needs AI provider config in `.coop/projects/<project.id>/config.yml`
- AI config can use provider-backed models (`openai`, `anthropic`, `gemini`, `ollama`) or installed code-agent CLIs (`codex_cli`, `claude_cli`, `gemini_cli`)
- `coop create delivery --commit` may require authorization config
- `coop create task --acceptance/--tests-required/--authority-ref/--derived-ref` writes planning-grade task metadata directly into frontmatter
- `coop create task --from-file/--stdin` accepts either a simple task draft or a create-only refinement draft, then canonicalizes it through COOP before writing task files
- `coop refine ...` uses the active AI provider config and writes a reviewable draft before canonical task files are changed
- agent-produced contract, audit, or planning artifacts should go under `artifacts.dir` (default: `docs`)

## Inspect Work

Requires:
- `.coop/`
- tasks, ideas, or deliveries already created

Usage:
```bash
coop list tasks
coop list tasks --status todo
coop list ideas
coop list deliveries
coop show task PM-101
coop show idea IDEA-101
coop show delivery MVP
coop status --today 2026-03-19
```

`coop show task` now renders:
- acceptance criteria
- tests required
- authority/derived planning refs
- task body plus computed readiness data

## Task Workflow

Requires:
- `.coop/`
- target task exists

Usage:
```bash
coop assign task PM-101 --to dev1 --actor lead-user
coop next task
coop next task --delivery MVP
coop pick task --claim --actor dev1 --user lead-user
coop start task PM-101 --claim --actor dev1 --user lead-user
coop review task PM-101
coop complete task PM-101
coop block task PM-101
coop unblock task PM-101
coop cancel task PM-101
coop reopen task PM-101
coop transition task PM-101 in_progress
coop transition task PM-101 in_review
coop transition task PM-101 done
coop transition task PM-101 done --user contrib-user --force
```

Dependencies:
- `coop next task` is read-only and uses `config.defaults.track` when set
- `coop pick task` selects the top ready task, optionally claims it, and transitions it to `in_progress`
- `coop start task [id]` starts the provided task or the top ready task when no id is given
- `coop review|complete|block|unblock|cancel|reopen task <id>` are DX-friendly lifecycle aliases over the same task state machine used by `coop transition task`
- `coop complete task <id>` still requires the task to already be in `in_review`; it does not bypass the normal review gate from `in_progress`
- advisory authorization uses `.coop/projects/<project.id>/config.yml -> authorization`
- plugin side effects use `.coop/projects/<project.id>/plugins/*.yml`

Agent execution note:
- after completing the selected task, agents should stop and report resulting COOP state instead of auto-picking the next task unless the user explicitly asks them to continue
- if an agent is unsure about state transitions, artifact placement, task selection, or whether it should continue, it should call the focused `coop help-ai` topic command instead of guessing

## Graph And Planning

Requires:
- `.coop/`
- tasks, tracks, resources, and deliveries for delivery planning commands

Usage:
```bash
coop graph validate
coop graph show
coop graph next --delivery MVP
coop graph critical-path MVP

coop plan delivery MVP
coop plan delivery MVP --today 2026-03-19
coop plan delivery MVP --monte-carlo --iterations 5000
coop plan delivery MVP --without PM-104
coop plan delivery MVP --add-member backend
coop plan delivery MVP --target 2026-07-01
coop plan capacity backend
```

Dependencies:
- delivery planning needs a delivery file under `.coop/projects/<project.id>/deliveries/`
- capacity planning needs resource profiles under `.coop/projects/<project.id>/resources/`

## Views

Requires:
- `.coop/`
- index data is rebuilt automatically when needed

Usage:
```bash
coop view kanban
coop view timeline --delivery MVP
coop view velocity --today 2026-03-19
coop view burndown --delivery MVP --today 2026-03-19
coop view capacity --today 2026-03-19
coop ui
coop ui --no-open --port 4178
```

Dependencies:
- `coop ui` is currently read-only
- if your consumer repo pins Tailwind 4, use COOP `2.0.0+` so the bundled UI PostCSS config uses `@tailwindcss/postcss`

## Aliases And Config

Requires:
- `.coop/`

Usage:
```bash
coop alias PM-USER-260310-AB12CD34 PAY_UPI FOOD_RECEP-1
coop list alias PAY*
coop show task PAY_UPI
coop transition task PAY_UPI in_progress

coop config index.data yaml
coop config index.data json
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
coop config ai.provider codex_cli
coop config ai.provider claude_cli
coop config ai.provider gemini_cli
coop config ai.model gpt-5-mini
```

Naming defaults:
- COOP now defaults to semantic IDs with `id.naming: "<TYPE>-<TITLE16>-<SEQ>"`
- `<TITLE>` behaves like `<TITLE16>` by default
- semantic title tokens keep short 4-character word segments until the configured title token length is full
- example: `Natural-language COOP command recommender` becomes `IDEA-NATU-LANG-COOP-1`

Dependencies:
- provider-backed AI requires env vars such as `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, or `GEMINI_API_KEY`
- CLI-backed AI uses installed/authenticated `codex`, `claude`, or `gemini` binaries on the local machine
- `artifacts.dir` controls where agent-produced contract reviews, audit notes, and similar artifacts should be written; default is `docs`

Human + agent help surface:
```bash
coop help-ai --selection --format markdown
coop help-ai --state-transitions --format json
coop help-ai --artifacts --format markdown
coop help-ai --post-execution --format markdown
coop help-ai --naming --format markdown
coop help-ai --initial-prompt --rigour balanced --repo C:/path/to/repo --delivery MVP --command coop.cmd
```

Use these focused commands when:
- you need deterministic task-picking rules
- you need exact lifecycle prerequisites and commands
- you need the configured artifact directory and artifact policy
- you need to know whether the agent should stop or continue after a task
- you need naming guidance before creating new entities

## Index And Migration

Requires:
- `.coop/`

Usage:
```bash
coop index status
coop index status --verbose
coop index rebuild
coop migrate --dry-run --to 2
coop migrate --to 2
coop migrate workspace-layout --to v2 --yes
coop migrate workspace-layout --to v2 --name "Web App" --id webapp --aliases heypkv,frontend
```

## AI Execution

Requires:
- `.coop/`
- task exists
- task contains enough execution context to be useful

Usage:
```bash
coop run task PM-101 --dry-run
coop run task PM-101
coop run task PM-101 --step test
```

Dependencies:
- current runtime is local and guarded
- provider-backed execution uses `ai.provider=openai|anthropic|gemini|ollama|mock`
- CLI-backed execution uses `ai.provider=codex_cli|claude_cli|gemini_cli`

## Refinement And Draft Apply

Requires:
- `.coop/`
- active AI config for either provider-backed refinement or CLI-backed refinement, or fallback behavior

Usage:
```bash
coop refine idea IDEA-101
coop refine idea IDEA-101 --apply
coop refine idea IDEA-101 --input-file docs/plans/auth-brief.md
coop refine task PM-101
coop refine task PM-101 --stdin < docs/plans/task-brief.md
coop apply draft --from-file .coop/projects/<project.id>/tmp/refinements/task-PM-101.yml
cat draft.yml | coop apply draft --stdin
```

Behavior:
- `coop refine idea` produces a YAML refinement draft with proposed create operations
- `coop refine task` produces a YAML refinement draft with update operations for the target task
- by default, refine writes the draft under `.coop/projects/<project.id>/tmp/refinements/`
- `--apply` applies the generated draft immediately
- `coop apply draft` is the canonical write path for file/stdin-driven draft ingestion
- canonical task files are still written only by COOP after parse + validate + normalize

## GitHub PR Sync

Requires:
- `.coop/`
- `.coop/projects/<project.id>/plugins/github-pr.yml`
- `.coop/projects/<project.id>/config.yml -> github`
- `GITHUB_TOKEN`
- branch exists remotely if GitHub should open a real PR

Usage:
```bash
coop init
coop transition task PM-101 in_review
coop webhook github --port 8787
```

Recommended config:
```yaml
github:
  owner: kitsy
  repo: coop
  base_branch: main
  token_env: GITHUB_TOKEN
  webhook_secret_env: GITHUB_WEBHOOK_SECRET
  merge_method: squash
```

Behavior:
- `in_review` creates or updates the linked PR
- `done` merges the linked PR
- GitHub review approval or PR merge webhook can transition the task to `done`

Recommended v2 migration:
```bash
coop migrate workspace-layout --to v2
coop index rebuild
```

## API Server And Cross-Repo Dependencies

Requires:
- `.coop/`
- API config if you want remote dependency resolution

Usage:
```bash
coop serve --port 3847
```

Cross-repo dependency format:
```yaml
depends_on:
  - PM-101
  - external:platform-repo/PM-200
```

Recommended config:
```yaml
api:
  host: 127.0.0.1
  port: 3847
  remotes:
    platform-repo:
      base_url: http://127.0.0.1:3848
```

Read-only endpoints:
- `GET /api/meta`
- `GET /api/tasks`
- `GET /api/tasks/:id`
- `GET /api/graph`
- `GET /api/deliveries`
- `GET /api/deliveries/:id/feasibility`

Behavior:
- reachable external task APIs are resolved and reported
- unreachable remote dependencies are surfaced as risks
- delivery feasibility marks unresolved external dependencies as not feasible

## MCP Server

Requires:
- built MCP package
- a repository with `.coop/`
- an MCP-capable client

Usage:
```bash
pnpm --filter @kitsy/coop-mcp build
coop-mcp --repo C:/path/to/repo
```

Exposed tools:
- `coop_workspace_info`
- `coop_list_tasks`
- `coop_show_task`
- `coop_graph_next`
- `coop_plan_delivery`
- `coop_transition_task`
- `coop_create_task`

Exposed resources:
- `coop://workspace`
- `coop://tasks`
- `coop://tasks/{id}`
- `coop://deliveries`
- `coop://graph`

## Hooks And Internal Commands

Usage:
```bash
coop hook pre-commit --repo .
coop hook post-merge --repo .
coop merge-driver task %O %A %B
coop merge-driver delivery %O %A %B
```

These are mainly for Git automation and internal integration.

## Global Home

When a command fails outside an initialized workspace, COOP writes fallback CLI logs to:

```bash
~/.coop/logs/cli.log
```

Override with:

```bash
COOP_HOME=/custom/path
```
