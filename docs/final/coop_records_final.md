# COOP Execution Records, Summary Diff, and Execution Truth Model

**Status:** Proposed implementation plan  
**Date:** 2026-03-22  
**Depends on:** `docs/coop_architecture_v3.md`, `docs/coop_task_schema_v3.md`

---

## 1. Purpose

COOP already stores planning-time truth well enough to create execution-ready tasks. It does not yet store execution-time truth well enough.

During implementation, review, testing, and integration, teams need to capture:

- what was implemented
- what was verified and how
- what deviations from the reference plan or spec were discovered
- what regressions or pre-existing limitations were found
- what additional work was discovered
- what the current implementation now looks like at task, track, and system scope

This document defines the recordkeeping and summary model that makes execution history first-class in COOP without collapsing planning state, runtime logs, and architectural understanding into one file type.

The record foundation defined here is not only for audit and visibility. It is the data substrate for future capabilities including automated drift detection, agent handoff context assembly, and regression provenance analysis. Schema and linkage decisions are made with these downstream capabilities in mind.

---

## 2. Design Principles

1. **Keep `runs` and `records` separate.**
   - `runs/` is low-level execution telemetry for `coop run ...`.
   - `records/` is the semantic SDLC ledger for humans, agents, and CI.

2. **Use append-only records.**
   - Detailed execution history should not be overwritten.
   - Resolution and supersession are explicit state changes.

3. **Keep task files compact.**
   - Task files expose only the latest truth summary.
   - Detailed history belongs in records.

4. **Support both derived and published summaries.**
   - COOP summarizes current truth on demand.
   - COOP also supports versioned published summaries for audit and traceability.

5. **Align with the real COOP workspace layout.**
   - All paths are project-scoped under `.coop/projects/<project.id>/...`.

6. **Do not invent a `module` entity.**
   - Summary scopes in the first release are `task`, `track`, and `system`.

7. **Design linkage for future intelligence.**
   - Record linking fields (`links.caused_by`, `decision_ref`, `related_tasks`, `reference_refs`) must be populated consistently from day one because drift detection, provenance, and handoff context depend on traversing these links.

---

## 3. Boundary Between Existing COOP Entities

### 3.1 Tasks

Tasks remain the canonical unit of planned work.

Tasks own:
- planning truth
- dependencies
- acceptance criteria
- tests required
- authority and derived refs
- current lifecycle state
- compact execution summary cache

Tasks do **not** own the full execution ledger.

### 3.2 Runs

Runs remain the canonical machine log for `coop run ...` execution.

Runs own:
- execution target metadata
- step-by-step execution telemetry
- step timings
- token usage
- exit codes
- raw step notes

Runs do **not** become the semantic task history model.

### 3.3 Records

Records are the semantic SDLC ledger.

Records own:
- implementation claims
- verification claims
- deviations
- regressions
- follow-up discoveries
- review findings
- reference changes discovered during execution
- published summaries and their provenance

Records may link to runs, but they do not replace them.

### 3.4 Summary artifacts

Summary artifacts are human-readable published outputs under `artifacts.dir`.

They are not the source of truth by themselves.
They are backed by summary records.

---

## 4. Storage Layout

All execution-truth data is project-scoped.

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
      runs/
      records/
      decisions/
      history/
        tasks/
        deliveries/
        records/
      .index/
```

New canonical store:
- `.coop/projects/<project.id>/records/`

Record files use Markdown with YAML frontmatter:
- `.coop/projects/<project.id>/records/REC-....md`

---

## 5. Record Identity and File Format

### 5.1 ID scheme

Add to project config:

```yaml
id_prefixes:
  record: "REC"
```

Default naming:
- `REC-<SEQ>`

Records are globally unique within a project.

### 5.2 File format

Records use the same human-friendly structure as tasks.

```markdown
---
id: REC-104
kind: implementation
scope: task
subject: PLATFORM-AUTH-1
task: PLATFORM-AUTH-1
related_tasks: []
created: 2026-03-21
updated: 2026-03-21
author: codex_impl
source: agent
status: open
summary: "Implemented hub-backed auth client and removed direct app-to-workd auth calls."
commit_sha: abcdef1234567890
branch: feat/platform-auth
decision_ref: null
reference_refs:
  - docs/webapp-mvp-plan.md#platform-auth
record_refs: []
run_refs:
  - RUN-20260321-014
artifacts:
  - docs/execution/PLATFORM-AUTH-1-implementation.md
commands_run:
  - pnpm --filter @heypkv/platform typecheck
tests_run:
  - packages/platform/src/auth/index.test.ts
changed_paths:
  - packages/platform/src/auth/index.tsx
links:
  supersedes: []
  caused_by: []
  promoted_to: []
---

## Details

Free-form narrative detail, rationale, exceptions, reviewer comments, or structured notes.
```

### 5.3 Field definition table

#### Core fields (all record kinds)

| Field | Type | Required | Validation / Notes |
|---|---|---|---|
| `id` | `string` | Yes | Pattern `^REC-` plus project-unique suffix |
| `kind` | `enum` | Yes | See Section 6 |
| `scope` | `enum` | Yes | `task`, `track`, `system` |
| `subject` | `string` | Yes | Task ID, track ID, or reserved system subject |
| `task` | `string` | No | Required when `scope=task`; primary task anchor |
| `related_tasks` | `string[]` | No | Optional secondary task links for cross-task impact |
| `created` | `date` | Yes | `YYYY-MM-DD` |
| `updated` | `date` | Yes | `YYYY-MM-DD` |
| `author` | `string` | Yes | Principal ID or actor ID |
| `source` | `enum` | Yes | `human`, `agent`, `ci` |
| `status` | `enum` | Yes | `open`, `resolved`, `promoted`, `superseded`, `published` |
| `summary` | `string` | Yes | Short summary, max 240 chars recommended |
| `commit_sha` | `string` | No | Git SHA of the code state the record describes (see Section 5.4) |
| `branch` | `string` | No | Branch or ref name active when record was created |
| `decision_ref` | `string` | No | Decision record ID authorizing this deviation or scope change (see Section 5.5) |
| `reference_refs` | `string[]` | No | Authority or derived refs relevant to the record |
| `record_refs` | `string[]` | No | Related records by ID |
| `run_refs` | `string[]` | No | Related runs by ID |
| `artifacts` | `string[]` | No | Paths under `artifacts.dir` by default |
| `commands_run` | `string[]` | No | Commands materially relevant to the claim |
| `tests_run` | `string[]` | No | Tests or suites materially relevant to the claim |
| `changed_paths` | `string[]` | No | Files or directories changed or inspected |
| `links.supersedes` | `string[]` | No | Records corrected by this record |
| `links.caused_by` | `string[]` | No | Causal parent records (see Section 5.6) |
| `links.promoted_to` | `string[]` | No | Created tasks, bugs, or ideas |

#### Additional fields for `kind: summary` records

| Field | Type | Required | Validation / Notes |
|---|---|---|---|
| `source_record_ids` | `string[]` | Yes | Record IDs this summary was derived from |
| `covers_through` | `string` | Yes | Latest record ID included in the summary |
| `content_hash` | `string` | Yes | SHA-256 hex digest of the published artifact content |

These fields are part of the YAML frontmatter on summary records. The validator must enforce their presence when `kind=summary`.

#### Defaults

- arrays default to `[]`
- `status` defaults to `open`
- `related_tasks` defaults to `[]`
- `links.*` defaults to `[]`
- `decision_ref` defaults to `null`

### 5.4 Commit semantics

`commit_sha` represents the code state described by the record, not the commit that first contains the record file itself.

That distinction matters because a record may be created after the code commit it is describing. An auditor should not expect the record file to be present at that SHA; the SHA identifies the code truth the record claims to describe.

### 5.5 Decision reference semantics

`decision_ref` links a record to a decision record that authorized the deviation, scope change, or intentional drift.

This field is most commonly used on deviation records. When present, it signals that the deviation is intentional and approved. When absent on a deviation record, the deviation is considered unresolved and will appear as accidental drift in summaries.

The `decision_ref` may also appear on followup or review_note records when a decision record is the basis for the finding.

Validation:
- when present, `decision_ref` must point to an existing decision record
- `coop doctor` should warn on deviation records without a `decision_ref` that are also not in `resolved` or `superseded` status

### 5.6 Causal link semantics

`links.caused_by` captures provenance: which prior record(s) caused the current record to exist.

Primary use case: a regression found in task B was introduced by the implementation described in a record on task A. The regression record on task B includes `links.caused_by: [REC-104]` pointing to task A's implementation record.

This link is critical for future regression provenance analysis and must be populated consistently by agents and humans when the causal relationship is known.

---

## 6. Record Kinds and Their Meaning

Allowed kinds in the first release:

- `implementation`
- `verification`
- `deviation`
- `regression`
- `followup`
- `block`
- `review_note`
- `reference_change`
- `summary`

### 6.1 Implementation
Captures what changed and how.

### 6.2 Verification
Captures tests, manual checks, integration checks, and coverage posture.

### 6.3 Deviation
Captures implementation drift relative to the current reference plan or spec.

When the deviation is intentional (scope cut, architectural pivot, accepted tech debt), the record should include a `decision_ref` pointing to the authorizing decision. Summaries use the presence or absence of `decision_ref` to distinguish intentional deviations from accidental drift.

### 6.4 Regression
Captures bugs, limitations, or broken behavior found during execution or verification, whether newly introduced or pre-existing.

When the regression is traceable to a specific implementation, the record should include `links.caused_by` pointing to the causal implementation record. This enables regression provenance analysis at track and system summary scope.

### 6.5 Followup
Captures newly discovered work that should be tracked now and promoted later if needed.

### 6.6 Block
Captures a concrete execution blocker discovered mid-task.

### 6.7 Review note
Captures human or agent review findings that materially affect execution or approval.

### 6.8 Reference change
Captures the case where the authority or reference document changed while work was in progress.

First release rule:
- `reference_change` records are manual
- later releases may let `coop doctor` or validation commands suggest them by comparing `origin.snapshot_sha256` to current referenced content

### 6.9 Summary
Captures a published summary artifact and the exact source records it was derived from.

Summary records must include the additional `kind: summary` fields defined in Section 5.3.

---

## 7. Task-Level Execution Summary Cache

Extend tasks with a compact summary block:

```yaml
execution_state:
  latest_implementation: REC-...
  latest_verification: REC-...
  verification_status: not_run | partial | passed | failed
  artifact_refs:
    - docs/...
  open_findings:
    - REC-...
  implementation_summary: "Short latest-truth summary"
```

### 7.1 Cache rules

`execution_state` is a derived cache with eager updates.

Rules:
- `coop record ...` updates it synchronously
- `coop run action ...` updates it when that action creates a record (see Section 8.4)
- `coop index rebuild` can recompute it from records
- `resolve record` and `supersede record` trigger recomputation
- `show task` may trust the stored cache unless index staleness requires recompute

### 7.2 Rework and review-rejection rules

If a task moves `in_review -> todo` or receives a new implementation record after a prior verification:
- `latest_implementation` updates to the new record
- `verification_status` resets to `not_run`
- `latest_verification` remains historical but is no longer current
- unresolved findings remain in `open_findings`

---

## 8. Record Creation Paths

Records can be created through two paths. Both follow the same schema and cache-update rules.

### 8.1 Manual record commands

The `coop record` command group is for explicit, human- or script-driven record creation:

- `coop record implementation <task>`
- `coop record verification <task>`
- `coop record deviation <task>`
- `coop record regression <task>`
- `coop record followup <task>`
- `coop record block <task>`
- `coop record review-note <task>`
- `coop record reference-change <task>`

Shared inputs:
- `--summary`
- `--artifact <path>` repeatable
- `--command <cmd>` repeatable
- `--test <n>` repeatable
- `--file <path>` repeatable
- `--ref <doc-or-section>` repeatable
- `--run <run-id>` repeatable
- `--related-task <id>` repeatable
- `--caused-by <record-id>` repeatable
- `--decision <decision-id>` sets `decision_ref`
- `--body-file <path>`
- `--stdin`
- `--actor <id>`
- `--source human|agent|ci`
- `--branch <branch>` optional override
- `--commit <sha>` optional override

### 8.2 Record management

- `coop list records`
- `coop show record <id>`
- `coop resolve record <id>`
- `coop supersede record <id> --by <record-id>`
- `coop promote record <id> --as task|bug|idea`

`coop list records` must support:
- `--task <id>`
- `--kind <kind>`
- `--status <status>`
- `--scope task|track|system`
- `--subject <id>`
- `--author <id>`
- `--source human|agent|ci`
- `--since <date>`
- `--until <date>`

### 8.3 Multi-task records

When an execution event spans multiple tasks, create one record per task with cross-linking via `record_refs` and `related_tasks`. The `task` field remains a single task ID. Track-scoped summary records can then aggregate across these linked records.

### 8.4 Automatic record creation via actions

Records may also be created automatically by `coop run action` when the action config declares `outputs.record_kind`. See identity and actions plan, Section 9.2 for the deterministic rule.

When an action creates a record automatically, it follows the same schema and the same `execution_state` cache-update rules as manual records. The `run_refs` field links the auto-created record to its parent run.

### 8.5 `coop run task` and records

`coop run task` does not auto-create records in the first release. Agents are expected to call `coop record` explicitly after task execution. Future releases may add automatic record creation from successful task runs.

### 8.6 Linkage discipline for agents

Agents creating records should follow these linkage rules:
- **Always populate `reference_refs`** on implementation and deviation records to link back to the authority sections being addressed or deviated from
- **Always populate `links.caused_by`** on regression records when the causal implementation is known
- **Always populate `decision_ref`** on deviation records when the deviation is authorized by a decision
- **Populate `related_tasks`** when an implementation or regression materially affects a task other than the primary anchor

These rules are advisory in the first release. `coop doctor` will warn on deviations without `decision_ref` and regressions without `links.caused_by`, but will not fail. Future releases may make some of these warnings errors.

---

## 9. Summary Commands

### 9.1 Command surface

Add:
- `coop summarize task <task-id>`
- `coop summarize track <track-id>`
- `coop summarize system`

Filtering support:
- `--delivery <delivery-id>` for track and system rollups
- `--task-set <id,id,...>` for explicit bounded rollups
- `--format text|markdown|json`
- `--publish`

---

## 10. Summary Model

Each summary must produce:

- `reference_intent`
- `implemented_state`
- `gaps`
- `deviations` (split into intentional and unresolved)
- `verification_posture`
- `open_findings`
- `regression_provenance` (track and system scope only)
- `recommended_actions`

### 10.1 Task summary

Single task or component.

For a task summary:
- `reference_intent` is derived from the task's `origin.authority_refs` and `acceptance` criteria
- `implemented_state` is derived from `execution_state.implementation_summary` and linked implementation records
- `gaps` are acceptance criteria or `tests_required` entries without corresponding verification records
- `deviations` are open deviation records, split into:
  - **intentional**: deviation records with a `decision_ref` — these represent accepted scope changes
  - **unresolved**: deviation records without a `decision_ref` that are not `resolved` or `superseded` — these represent potential accidental drift
- `verification_posture` is derived from `execution_state.verification_status` and verification records
- `open_findings` are open records of kind regression, block, followup, or deviation
- `recommended_actions` are inferred from gaps and open findings, prioritizing unresolved deviations and unverified acceptance criteria

### 10.2 Track summary

Aggregates records and tasks for a track, optionally scoped by delivery or task set.

For a track summary:
- `reference_intent` is the union of all task-level `origin.authority_refs` within scope, grouped by source document
- `implemented_state` aggregates per-task `implementation_summary` values, grouped by task
- `gaps` are per-task gaps rolled up, plus any tasks with no implementation records at all
- `deviations` include per-task deviations (split intentional/unresolved) plus cross-task deviation impact: open upstream deviations on tasks whose `authority_refs` or `derived_refs` are shared with downstream tasks in the same track
- `verification_posture` counts tasks by `verification_status`
- `open_findings` are all open finding records across tasks in scope
- `regression_provenance` traces `links.caused_by` on regression records to identify which implementation record (and which task) introduced each regression; groups regressions by causal source
- `recommended_actions` prioritize unresolved cross-task deviations, unverified critical-path tasks, and regressions with identified causal implementations that may need rework

### 10.3 System summary

Aggregates records, tasks, and published summaries for the whole project, again optionally scoped by delivery.

System summaries follow the same aggregation approach as track summaries but across all tracks, and additionally incorporate any published track-level summary records.

### 10.4 Published summaries

`--publish` creates both:
- a `summary` record in `.coop/projects/<project.id>/records/`
- a human-readable artifact under `artifacts.dir`

Published summary records must include the `kind: summary` fields defined in Section 5.3:
- `source_record_ids`
- `covers_through`
- `content_hash` using SHA-256
- output artifact path

This enables stale-summary detection.

### 10.5 Staleness and integrity verification

A published summary is stale when records exist with IDs newer than `covers_through`.

Staleness is checked by:
- `coop doctor`, which reports stale published summaries as warnings
- `coop summarize ... --publish`, which reports if an existing published summary will be superseded

The `content_hash` is verified by `coop doctor` against the current content of the published artifact file. If the artifact content has been edited manually and no longer matches the hash, `coop doctor` reports a warning.

---

## 11. Artifact Policy

Execution artifacts remain under `artifacts.dir`.

Add summary-specific config:

```yaml
artifacts:
  dir: docs
  summaries:
    publish_by_default: false
    task_dir: docs/execution
    track_dir: docs/execution/tracks
    system_file: docs/execution/system-summary.md
```

Default published paths:
- task scope: `docs/execution/<task-id>-summary.md`
- track scope: `docs/execution/tracks/<track-id>-summary.md`
- system scope: `docs/execution/system-summary.md`

---

## 12. Events, MCP, and API

### 12.1 Events

Add new event types:
- `record.created`
- `record.resolved`
- `record.promoted`
- `record.superseded`
- `summary.published`

### 12.2 MCP

Expose at minimum:
- create record
- list records
- show record
- summarize task
- summarize track
- summarize system
- promote record
- resolve record

MCP sessions should carry explicit principal identity so authorization and record authorship remain attributable.

### 12.3 API

Expose read and write surfaces consistent with CLI:
- `GET /api/records`
- `GET /api/records/:id`
- `POST /api/records`
- `POST /api/records/:id/resolve`
- `POST /api/records/:id/promote`
- `GET /api/summaries/task/:id`
- `GET /api/summaries/track/:id`
- `GET /api/summaries/system`

---

## 13. Merge, Branch, and Integrity Rules

### 13.1 Commit linkage

Each record captures at creation time:
- `commit_sha`
- `branch`

This links execution claims to the exact code state where they were true.

### 13.2 Merge behavior

Record files are append-only and merge by union.

Recommended `.gitattributes` entry:

```gitattributes
.coop/projects/*/records/*.md merge=coop-record-union
```

Task `execution_state` merges by recomputation preference:
- if conflicting values exist after merge, recompute from records
- if recomputation is unavailable, last-writer-wins by `updated`

### 13.3 Incorrect records

If a record is factually wrong, it is not edited in place.
Use:
- `coop supersede record <bad-id> --by <correcting-id>`

Superseding a record must recompute all affected `execution_state` caches and summary staleness markers.

---

## 14. Archival and Retention

Records are append-only, but not all records must stay in the active working set forever.

Add archival target:
- `.coop/projects/<project.id>/history/records/`

Future command surface:
- `coop archive records --task <id>`
- `coop archive records --before <date>`

Active indexes should default to live records, with archive-aware queries available explicitly.

---

## 15. Agent and CI Workflow Expectations

Agents should follow this execution pattern:

1. start the selected task
2. implement work
3. record implementation (with `--ref` linking back to authority sections)
4. run tests or manual verification
5. record verification
6. if drift, blockers, regressions, or follow-up work appear, record them explicitly:
   - deviation records should include `--decision <id>` when the deviation is intentional
   - regression records should include `--caused-by <record-id>` when the causal implementation is known
   - use `--related-task <id>` when the finding affects tasks beyond the primary anchor
7. summarize task if needed
8. move to review
9. complete only after review requirements are satisfied

Warnings in the first release:
- if a task moves to `in_review` without an implementation record, warn
- if a task moves to `done` without a verification record, warn

Do not fail these transitions in the first release.

CI support in the first release:
- free-form `--stdin` and `--body-file` are sufficient
- structured CI adapters such as JUnit ingest can be added later without changing the core record model

---

## 16. Future Capabilities Enabled by Records

This section documents downstream capabilities that the record foundation must support. These are not implemented in the first release but their requirements shape schema and linkage decisions now.

### 16.1 Automated drift detection

`coop check drift --task <id>` (future) will compare the task's reference intent against its implementation records using an LLM to identify semantic gaps and deviations not explicitly recorded. The output will be a draft deviation or followup record for human or agent review.

Record requirements:
- `reference_refs` on implementation records must reliably point back to authority sections
- `origin.snapshot_sha256` on tasks must be populated for detecting whether the reference itself changed
- deviation records must carry `decision_ref` so drift detection can distinguish intentional from accidental deviations

### 16.2 Agent handoff context

`coop context-for <task-id>` (future) will assemble an execution briefing for an agent picking up a task or its dependent. The briefing will include upstream implementation summaries, open deviations, regressions, blocks, and relevant authority ref excerpts from the dependency chain.

Record requirements:
- `links.caused_by` must be populated on regression records
- `related_tasks` must be used for cross-task impact records
- `record_refs` must link related records across tasks

### 16.3 Regression provenance

Track and system summaries will trace regressions to their causal implementations via `links.caused_by`, grouping regressions by the implementation that introduced them.

Record requirements:
- `links.caused_by` must be consistently populated by agents and humans when the causal relationship is known

### 16.4 Decision-deviation linkage

Summaries will distinguish intentional deviations (those with a `decision_ref`) from accidental drift (those without). This requires consistent use of `decision_ref` on deviation records and `coop doctor` warnings for unresolved deviations without decisions.

---

## 17. Test Plan

- creating each record kind writes a canonical record file and updates task cache correctly
- `runs` and `records` remain distinct and linkable
- `show task` renders latest execution summary, verification posture, artifacts, and open findings in a dedicated execution section
- rework after review rejection resets verification status correctly
- superseding a record recomputes task cache and summary staleness correctly
- `list records` filters work across task, kind, status, scope, author, and date
- `summarize task|track|system` supports text, markdown, and json
- track summaries surface cross-task deviation impact for shared authority refs
- track and system summaries split deviations into intentional (with `decision_ref`) and unresolved (without)
- track and system summaries surface regression provenance via `links.caused_by` traversal
- `--publish` creates both summary record and artifact with integrity fields
- `kind: summary` records validate `source_record_ids`, `covers_through`, and `content_hash`
- `coop doctor` detects `execution_state` drift from records
- `coop doctor` detects stale published summaries
- `coop doctor` detects `content_hash` mismatch against published artifact files
- `coop doctor` warns on deviation records without `decision_ref` that are not resolved or superseded
- `coop doctor` warns on principals referenced in records but missing from project config
- record commands and summary commands are available through CLI, MCP, and API
- merge scenarios keep all record files and recompute `execution_state` correctly
- records created via `coop run action` follow the same schema and cache rules as manual records
- `--caused-by`, `--decision`, and `--related-task` CLI flags populate the correct record fields

---

## 18. Implementation Phasing

Recommended task split:

1. record schema and model (including `decision_ref` and `links.caused_by` fields)
2. record CLI and write paths (including `--caused-by`, `--decision`, `--related-task` flags)
3. task `execution_state` cache and recomputation
4. summary commands and output formats
5. summary aggregation logic for track and system scopes (including intentional/unresolved deviation split and regression provenance)
6. published summary integrity and staleness
7. MCP and API exposure
8. help-ai and UI integration

---

## 19. Out of Scope For First Release

- automatic promotion of follow-up findings into backlog tasks
- a first-class `module` entity
- mandatory lifecycle enforcement tied to record presence
- automatic `reference_change` detection
- automatic record creation from `coop run task`
- automated drift detection (`coop check drift`)
- agent handoff context assembly (`coop context-for`)
- summary signing beyond content hashes
- structured CI adapters such as JUnit ingest
- archive automation beyond the design hooks defined here
