# V2 DX To V3 Reconciliation

## Purpose

`v2.2.0` adds a substantial day-to-day CLI DX slice:

- user-local working context via `coop use`
- noun-optional task mutation commands
- filtered `list` surfaces
- `coop current`
- `coop deps`
- deterministic `search --open`
- prompt saving
- task metadata additions for versions, story points, time logging, comments, and track-scoped priority
- verbose reporting when command scope is resolved from `coop use` or config defaults

These changes should not be copied into `v3` blindly. `v3` has a different architecture, task schema, and records/identity direction. This document defines what should be forward-ported directly and what must be reconciled first.

## Why Reconciliation Is Required

The `v2` DX slice touches both:

1. CLI ergonomics that are portable into `v3`
2. task schema fields that may overlap with `v3` records, execution summaries, and identity/action surfaces

The risky mistake would be a broad cherry-pick from `v2` into `main`. The correct move is to split the change set into:

- direct CLI forward-ports
- schema-aware `v3` adaptations

## Direct Forward-Ports

These are safe to port with minimal change:

- `coop use show|track|delivery|version|clear`
- `coop current`
- `coop deps <id>`
- noun-optional command forms:
  - `coop update <id>`
  - `coop comment <id>`
  - `coop log-time <id>`
  - `coop promote <id>`
  - `coop prompt <id>`
- `coop list tasks` filters and `--ready`
- `coop search --open`
- `coop prompt --save`
- verbose context-source reporting for commands that consume `coop use`
- help-ai updates for the above

## Schema Changes That Must Be Reconciled Against V3

These require an explicit `v3` decision before implementation:

- `delivery_tracks`
- `priority_context`
- `fix_versions`
- `released_in`
- `story_points`
- `time`
- `comments`

## Naming Changes That Must Be Reconciled Against V3

These were added after the original `v2.2.0` DX slice and should also be treated as explicit carry-forward work, not a blind merge:

- structured per-entity `id.naming` config
- custom naming token registry under `id.tokens`
- explicit `--id` precedence on create
- tokenized create/preview surfaces such as `--proj UX --feat AUTH`
- interactive prompting for required naming tokens during create flows
- slug-of-name defaults for track and delivery IDs
- generic `TITLE##` title-width tokens including `TITLE8` / `TITLE08`
- `short_id` on task, idea, track, and delivery
- short-id and unique-name resolution for track and delivery references
- case-insensitive entity-name matching with duplicate-name prevention

## Lifecycle And Workflow Changes That Must Be Reconciled Against V3

These were added after the earlier DX/naming slices and should be carried into `v3` deliberately:

- universal recovery/end states by default:
  - `todo`
  - `blocked`
  - `canceled`
- direct `blocked -> in_progress` resume support
- explicit `coop workflow transitions show|set|add|remove|reset` CLI surface
- continued raw config compatibility via `workflow.task-transitions.<status>`
- hard validation that transition overrides cannot create dead-end states
- recovery-only auto-hop behavior for lifecycle verbs such as `block`, `unblock`, `cancel`, and `reopen`
- lightweight persisted transition-audit artifacts for actual multi-step auto-hop flows

### Reconciliation Questions

#### 1. V3 lifecycle defaults

Questions:

- Does `v3` keep the `v2` universal recovery-state model as-is?
- Does `v3` introduce any additional non-universal review/approval states that should sit between `in_review` and `done`?

#### 2. Direct resume vs records model

Questions:

- Does `blocked -> in_progress` remain a direct task-state transition in `v3`?
- Should direct resume remain audit-free in `v3`, with audit reserved only for multi-step auto-hop flows?

#### 3. Transition policy storage

Questions:

- Does `v3` keep workspace-scoped `workflow.task_transitions`?
- When `v3` grows richer track/delivery policies, does `workflow.track_overrides` become the right first-class location?

#### 4. Audit artifact destination

Questions:

- Should the `v2` transition-audit artifact remain a standalone operational surface in `v3`?
- Or should these recovery hops become proper v3 records/actions instead of file-based audit artifacts?

### Reconciliation Questions

#### 1. Naming authority in v3

Questions:

- Does `v3` keep the `v2` structured naming model as-is?
- Are there any `v3` entities beyond task/idea/track/delivery/run that need first-class naming templates?

#### 2. Short IDs and records/identity surfaces

Questions:

- Should `short_id` remain a generic entity-level affordance across `v3`?
- Do records, principals, or actions need the same short-id treatment, or should this remain scoped to the current entity set?

#### 3. Track and delivery identity semantics

Questions:

- Does `v3` continue the `slug-of-name` default for tracks and deliveries?
- Should command surfaces continue to resolve tracks and deliveries by unique case-insensitive name in addition to canonical ID and short ID?

#### 4. Help and agent guidance

Questions:

- Should `help-ai` in `v3` explicitly teach naming-token workflows and short-id lookup?
- Which naming/token management commands should be included in the standard agent bootstrap?

### Reconciliation Questions

#### 1. Task metadata vs records

`v2` stores comments and time logs directly on the task. In `v3`, this overlaps with the execution-truth direction.

Questions:

- Should `comments` stay on the task in `v3`, or should reviewed comments become records?
- Should `time.logs` remain task-local, or should time/effort observations be reflected in records or future metrics surfaces?

#### 2. Release targeting

`fix_versions` and `released_in` are pragmatic `v2` arrays. In `v3`, they may need a more explicit relationship to future release or delivery concepts.

Questions:

- Are `fix_versions` and `released_in` sufficient in `v3` as simple strings?
- Do they later become references to first-class release entities?

#### 3. Track-scoped scheduling

`delivery_tracks` and `priority_context` are the `v2` compromise that keeps `track` stable while allowing tasks to contribute into another track or delivery lens.

Questions:

- Does this remain the right model in `v3`, or does `v3` want a different scheduling lens for track/module/system summaries?
- Should track-scoped priority remain on tasks, or move into a derived selection model later?

#### 4. Effort analytics

`story_points` and `time.planned_hours/logs` were added in `v2` for practical velocity and variance reporting.

Questions:

- Are these task fields still the right place in `v3`?
- Should `v3` keep them on-task and later derive health/metrics surfaces from them?

## Proposed V3 Backlog Items

These items should be created on `main` under the `V3` track after `v2.2.0` is published.

### PM-V3-DX-1

**Title**: Forward-port user-local working context and noun-optional command surfaces

**Scope**

- port `coop use ...`
- port noun-optional command parsing for update/comment/log-time/promote/prompt
- port verbose context-source reporting
- port `coop current`

**Acceptance**

- `v3` CLI supports the same working-context surface as `v2`
- commands can consume `coop use` defaults where appropriate
- `--verbose` shows when track/delivery/version came from working context or config defaults

### PM-V3-DX-2

**Title**: Forward-port daily navigation surfaces

**Scope**

- port `coop deps`
- port filtered `coop list tasks`
- port `coop list tasks --ready`
- port `coop search --open`
- port `coop prompt --save`

**Acceptance**

- day-to-day navigation in `v3` is at least parity with `v2.2.0`
- search remains deterministic and explicit-only for narrowing filters
- list surfaces respect the intended context/default rules

### PM-V3-SCHEMA-1

**Title**: Reconcile v2 task metadata additions with v3 task schema and records model

**Scope**

- reconcile `delivery_tracks`
- reconcile `priority_context`
- reconcile `fix_versions`
- reconcile `released_in`
- reconcile `story_points`
- reconcile `time`
- reconcile `comments`

**Authority Refs**

- `docs/coop_architecture_v3.md`
- `docs/coop_task_schema_v3.md`
- `docs/coop_records.md`
- `docs/coop_identity_actions.md`

**Acceptance**

- each `v2` metadata field is either:
  - accepted into `v3` as-is
  - adapted for `v3`
  - replaced by a `v3`-native construct
- no silent carry-over from `v2`

### PM-V3-HELP-1

**Title**: Forward-port help-ai guidance for the new DX surfaces

**Scope**

- update `help-ai` catalog
- update initial prompt generation
- include `current`, `use`, `list` filters, `deps`, `prompt --save`, `search --open`
- teach noun-optional forms and verbose context reporting
- teach naming templates, tokenized creation, short IDs, and case-insensitive track/delivery lookup

**Acceptance**

- `help-ai` reflects the actual supported v3 DX surface
- agent guidance does not continue to teach stale `v2` command shapes

## Suggested Implementation Order On Main

1. `PM-V3-DX-1`
2. `PM-V3-DX-2`
3. `PM-V3-SCHEMA-1`
4. naming-model reconciliation from this document
5. `PM-V3-HELP-1`

Reason:

- forward-port CLI ergonomics first
- reconcile schema consciously before carrying task metadata forward
- refresh help-ai after command shape and schema decisions stabilize

## Notes For The Port

- Do not cherry-pick the whole `v2` DX commit set into `main`.
- Treat `search` as discovery-oriented; do not auto-apply `coop use` filters unless `v3` explicitly decides otherwise.
- Keep `track` stable unless `v3` has already replaced that concept explicitly in the schema.
- Preserve the `v2` lesson that verbose context-origin output improves trust in implicit defaults.
