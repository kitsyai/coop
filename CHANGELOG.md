# Changelog

## 2.3.0

- fixed promoted-task persistence so `coop promote <id>` now survives task writes and actually affects `coop next task` and score-sorted task lists in the active track lens
- expanded the task lifecycle defaults around universal recovery states: `todo`, `blocked`, and `canceled` are now broadly reachable by default while `blocked -> in_progress` supports direct resume of interrupted work
- added `coop workflow transitions show|set|add|remove|reset` as a first-class CLI surface for transition policy instead of forcing users to edit raw config
- kept raw config compatibility via `workflow.task-transitions.<status>` while adding validation that rejects unknown statuses and dead-end transition maps
- added persisted transition-audit artifacts for actual multi-step recovery auto-hop flows while keeping ordinary direct transitions, including `blocked -> in_progress`, audit-free
- expanded task-first CLI ergonomics with noun-optional taskflow and lifecycle shorthands such as `coop next`, `coop pick [id]`, `coop start [id]`, and `coop review|complete|block|unblock|cancel|reopen <id>` while keeping the explicit `... task ...` forms valid
- documented and enforced the command-shape rule that entity nouns are optional when a command already takes an entity reference, while no-ref workflow commands remain task-first surfaces
- added safe alias-based task and idea renaming via `coop rename <id> <alias>`, keeping canonical ids stable so existing references do not break
- extended naming tokens with stored defaults through `coop naming token default show|set|clear`, so auto-naming now resolves token values from CLI args first and naming defaults second before erroring
- added task-list convenience filters `--completed`, `--todo`, `--blocked`, and `--all`, where `--all` temporarily ignores current `coop use` task-scope defaults for full-backlog browsing
- tightened human and agent help so lifecycle behavior, recovery semantics, direct blocked resume, transition customization, naming defaults, rename aliases, and task-first shorthand are explicit

## 2.2.5

- made draft ingestion schema-filtered and warning-aware: `create ... --from-file|--stdin` and `apply draft` now keep recognized fields, synthesize canonical metadata, and warn on ignored unknown fields
- extended list-field repair ergonomics with repeatable full-replace `--...-set` options on `coop update` for acceptance, tests_required, refs, dependencies, delivery tracks, tags, versions, and idea linked tasks
- tightened creation ergonomics for free-text list fields so repeated `--acceptance`, `--tests-required`, `--authority-ref`, and `--derived-ref` preserve commas instead of CSV-splitting
- changed task promotion into a real scheduler override scoped to the active track lens, so a promoted task rises to the top of `next task` and score-sorted task lists in that context
- updated human and agent help surfaces to explain schema-filtered draft ingestion, full-list replacement flags, and the track-lens behavior of promotion

## 2.2.4

- expanded COOP naming into a config-backed per-entity model with explicit `--id` overrides, tokenized templates, and `coop naming` token/template management
- added stable generated `short_id` values for tasks, ideas, tracks, and deliveries, plus short-id and unique-name resolution in command surfaces
- changed default track and delivery ID generation to slug-of-name while keeping entity-name resolution case-insensitive, resolving unique names in a case-insensitive way, and preventing duplicate names that differ only by case
- extended naming DX with `coop naming reset <entity>`, `coop naming token remove <token>`, interactive prompting for required naming tokens during create flows, and generic `TITLE##` support including `TITLE8` and `TITLE08`
- improved semantic title packing so shorter title caps yield more natural IDs such as `AUTH-USER` instead of overly clipped forms
- added singular `list` aliases (`task`, `idea`, `delivery`), included both `track` and `delivery` in default task list columns, added `coop use reset`, and added readable `coop alias remove ...` support alongside `rm`
- fixed table formatting so truncation happens safely with colored output and no longer leaves PowerShell in a broken color state

## 2.2.3

- expanded COOP naming into a config-backed per-entity model with explicit `--id` overrides, tokenized templates, and `coop naming` token/template management
- added stable generated `short_id` values for tasks, ideas, tracks, and deliveries, plus short-id and unique-name resolution in command surfaces
- changed default track and delivery ID generation to slug-of-name while keeping entity-name resolution case-insensitive and preventing duplicate names that differ only by case
- added singular `list` aliases (`task`, `idea`, `delivery`), included both `track` and `delivery` in default task list columns, and added `coop use reset`
- fixed table formatting so truncation happens safely with colored output and no longer leaves PowerShell in a broken color state

## 2.2.2

- fixed interactive preset selection in `coop init` so arrow-key navigation works reliably in PowerShell and other TTY sessions
- tightened `list` rendering with capped columns, middle truncation for file paths, and coverage for long-title/task-path formatting
- added `coop list tracks` plus delivery listing aliases, so valid named planning entities are easier to inspect before assignment
- made task writes and working-context selection validate named `track` and `delivery` references while still normalizing explicit ids to canonical values
- updated human and agent help surfaces to teach create/list flows for tracks and deliveries before tasks reference them

## 2.2.1

- tightened human and agent help surfaces with clearer `track` vs `delivery` guidance, common day-to-day commands, and explicit AI bootstrap handoff examples
- improved `coop init` DX with interactive preset selection for naming templates and clearer next-step guidance for handing the repo to an AI agent
- extended task authoring and maintenance flows with `create task --delivery`, configurable `list` columns, richer dependency output, and compact task display support
- improved operator-facing task views by adding selection rationale to `coop current` and better defaults for ready-list output
- fixed CLI logging fallback behavior outside a workspace so global `COOP_HOME` state no longer incorrectly shadows non-repo runs

## 2.2.0

- added user-local working context via `coop use show|track|delivery|version|clear`, so day-to-day commands can resolve track and delivery scope without repeating flags
- added noun-optional task DX surfaces: `coop update <id>`, `coop comment <id>`, `coop log-time <id>`, `coop promote <id>`, and `coop prompt <id>` while still supporting explicit entity forms
- added `coop current`, `coop deps <id>`, filtered `coop list tasks`, `coop list tasks --ready`, `coop search --open`, and `coop prompt --save`
- added task metadata for `delivery_tracks`, `priority_context`, `fix_versions`, `released_in`, `story_points`, `time`, and `comments`
- updated task selection and ranking to respect contributing tracks and track-scoped priority overrides
- extended status and velocity reporting with story-point throughput and planned-vs-worked effort visibility
- updated `help-ai` so agents learn the new working-context, update, search, prompt, list, and promote surfaces
- added verbose context-origin reporting when commands consume values from `coop use` or shared defaults

## 2.1.2

- added focused `help-ai` topic surfaces for `selection`, `state-transitions`, `artifacts`, `post-execution`, and `naming`
- strengthened `help-ai --initial-prompt` so agents are directed to the focused help surfaces when confused mid-session
- made the balanced initial prompt the recommended default for routine implementation sessions
- added explicit bootstrap guidance that agents must not edit files directly inside `.coop/`
- updated human-facing usage docs to mirror the same focused `help-ai` surfaces and agent workflow rules

## 2.1.1

- added DX-oriented lifecycle task verbs: `coop review task`, `coop complete task`, `coop block task`, `coop unblock task`, `coop cancel task`, and `coop reopen task`
- expanded `coop help-ai` with agent bootstrap prompt generation via `--initial-prompt`, repo/delivery/track embedding, explicit command-name selection, and rigour levels (`strict`, `balanced`, `light`)
- made `coop help-ai --format json` more schema-like for weaker agents by exposing explicit allowed lifecycle commands, unsupported/invented-command warnings, and artifact policy
- added `coop config artifacts.dir <path>` so agent-produced contract reviews, audit notes, and planning artifacts land in a configured directory instead of guessed paths
- documented the Windows PowerShell global npm shim behavior and the recommendation to use `coop.cmd` in agent/automation sessions when `coop.ps1` is blocked by execution policy

## 2.1.0

- added first-class planning discipline fields on tasks: `acceptance`, `tests_required`, and `origin`
- updated task parsing, writing, validation, `show`, and GitHub integration to preserve and surface planning-grade context
- added provider-backed refinement workflows with `coop refine idea`, `coop refine task`, and canonical draft application via `coop apply draft`
- added structured ingestion for tasks and ideas from files or stdin with `coop create task --from-file|--stdin` and `coop create idea --from-file|--stdin`
- added workflow commands for deterministic execution handoff: `coop next task`, `coop pick task`, and `coop start task`
- added CLI-backed AI adapters for `codex`, `claude`, and `gemini`, so COOP can refine and run tasks through installed agent CLIs in addition to API-key providers
- added `coop help-ai` with `text`, `json`, and `markdown` output so agents can discover COOP capabilities and command usage without scraping generic help output
- expanded planning and workflow docs to support Git-first, agent-assisted backlog authoring and execution

## 2.0.0

- introduced the COOP v2 multi-project workspace layout under `.coop/projects/<project.id>/...`
- added workspace-level config with `current_project` selection and automatic single-project resolution
- added `coop project list|create|use|show` for managing multiple COOP projects in one workspace
- added explicit v1 -> v2 migration via `coop migrate workspace-layout --to v2`
- added explicit project identity flags to `coop init`: `--name`, `--id`, `--aliases`, `--yes`, and `--interactive`
- made `coop init --yes` use the repo folder name and its slugified id by default
- added the same explicit identity surface to `coop migrate workspace-layout --to v2`
- improved v2 migration ergonomics so project naming is explicit during upgrade, not only during fresh init
- updated CLI, UI, MCP, API, hooks, and index handling to resolve the active project instead of assuming a flat `.coop/*` layout
- preserved legacy flat-layout detection only for migration and compatibility reads
- updated the test suite and operator docs for the v2 layout

## 1.1.0

- fixed Windows/local-installed `coop` launcher behavior by shipping a dedicated bin wrapper
- kept both local and global `coop` usage workspace-local by resolving the nearest parent `.coop/` as well as `.git/`
- added `.coop/.ignore` and `.coop/.gitignore` during `coop init` so logs and temp files stay out of git by default
- moved non-workspace CLI error logs to `~/.coop/logs/cli.log` (or `COOP_HOME/logs/cli.log`)
- fixed `coop ui` for Tailwind 4 / PostCSS by switching to `@tailwindcss/postcss`

## 1.0.0

Initial production-grade COOP release.

Included:
- core task, idea, delivery, track, resource, parser, validator, graph, and planning engine
- CLI workflow for creation, graph operations, planning, status, config, aliases, AI execution scaffolding, GitHub sync, webhook receiver, and read-only API server
- Monte Carlo forecasting, what-if analysis, velocity/risk views
- read-only UI
- MCP server with task/planning tools and workspace resource
- cross-repo dependency resolution through the COOP API server
- workspace identity via `project.name`, `project.id`, and `project.aliases`
