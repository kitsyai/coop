# COOP Execution Records, Summary Diff, and Execution Truth Model

**Status:** Proposed implementation plan  
**Date:** 2026-03-21  
**Depends on:** `docs/coop_architecture_v3.md`

---

## 1. Purpose

COOP already stores planning-time truth well enough to create execution-ready tasks. It does not yet store execution-time truth well enough.

During implementation, review, testing, and integration, teams need to capture:

- what was implemented
- what was verified and how
- what deviations from the reference plan/spec were discovered
- what regressions or pre-existing limitations were found
- what additional work was discovered
- what the current implementation now looks like at task, track, and system scope

This document defines the recordkeeping and summary model that makes execution history first-class in COOP without collapsing planning state, runtime logs, and architectural understanding into one file type.

---

## 2. Design Principles

1. **Keep `runs` and `records` separate.**
   - `runs/` is low-level execution telemetry for `coop run task`.
   - `records/` is the semantic SDLC ledger for humans, agents, and CI.

2. **Use append-only records.**
   - Detailed execution history should not be overwritten.
   - Resolution and supersession are explicit state changes.

3. **Keep task files compact.**
   - Task files should expose only the latest truth summary.
   - Detailed history belongs in records.

4. **Support both derived and published summaries.**
   - COOP must summarize current truth on demand.
   - COOP must also support versioned published summaries for audit and traceability.

5. **Align with the real COOP workspace layout.**
   - All paths are project-scoped under `.coop/projects/<project.id>/...`.

6. **Do not invent a `module` entity.**
   - Summary scopes in the first release are `task`, `track`, and `system`.
   - If a real module entity is added later, it can become an additional scope.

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

Runs remain the canonical machine log for `coop run task` execution.

Runs own:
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

### 3.4 Summary Artifacts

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

Records use the same human-friendly structure as tasks:

```markdown
---
id: REC-104
kind: implementation
scope: task
subject: PLATFORM-AUTH-1
task: PLATFORM-AUTH-1
created: 2026-03-21
updated: 2026-03-21
author: codex
source: agent
status: open
summary: "Implemented hub-backed auth client and removed direct app-to-workd auth calls."
commit_sha: abcdef1234567890
branch: feat/platform-auth
reference_refs:
  - docs/webapp-mvp-plan.md#platform-auth
record_refs: []
run_refs:
  - RUN-20260321-014
artifacts:
  - docs/execution/PLATFORM-AUTH-1-implementation.md
commands_run:
  - pnpm --filter @heypkv/platform typecheck
  - pnpm --filter @heypkv/main typecheck
tests_run:
  - packages/platform/src/auth/index.test.ts
changed_paths:
  - packages/platform/src/auth/index.tsx
  - packages/platform/src/auth/index.test.ts
links:
  supersedes: []
  caused_by: []
  promoted_to: []
---

## Details

Free-form narrative detail, rationale, exceptions, reviewer comments, or structured notes.
```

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
Captures implementation drift relative to the current reference plan/spec.

### 6.4 Regression
Captures bugs, limitations, or broken behavior found during execution or verification, whether newly introduced or pre-existing.

### 6.5 Followup
Captures newly discovered work that should be tracked now and promoted later if needed.

### 6.6 Block
Captures a concrete execution blocker discovered mid-task.

### 6.7 Review note
Captures human or agent review findings that materially affect execution or approval.

### 6.8 Reference change
Captures the case where the authority/reference document changed while work was in progress.

### 6.9 Summary
Captures a published summary artifact and the exact source records it was derived from.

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
- `coop record ...` updates it synchronously.
- `coop index rebuild` can recompute it from records.
- `resolve record` and `supersede record` trigger recomputation.
- `show task` may trust the stored cache unless index staleness requires recompute.

### 7.2 Rework and review-rejection rules

If a task moves `in_review -> todo` or receives a new implementation record after a prior verification:
- `latest_implementation` updates to the new record
- `verification_status` resets to `not_run`
- `latest_verification` remains historical but is no longer current
- unresolved findings remain in `open_findings`

---

## 8. Command Surface

### 8.1 Record commands

Add a `coop record` command group:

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
- `--test <name>` repeatable
- `--file <path>` repeatable
- `--ref <doc-or-section>` repeatable
- `--run <run-id>` repeatable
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

### 8.3 Summary commands

Add:
- `coop summarize task <task-id>`
- `coop summarize track <track-id>`
- `coop summarize system`

Filtering support:
- `--delivery <delivery-id>` for track/system rollups
- `--task-set <id,id,...>` for explicit bounded rollups
- `--format text|markdown|json`
- `--publish`

---

## 9. Summary Model

Each summary must produce:

- `reference_intent`
- `implemented_state`
- `gaps`
- `deviations`
- `verification_posture`
- `open_findings`
- `recommended_actions`

### 9.1 Task summary
Single task or component.

### 9.2 Track summary
Aggregates records and tasks for a track, optionally scoped by delivery or task set.

### 9.3 System summary
Aggregates records, tasks, and published summaries for the whole project, again optionally scoped by delivery.

### 9.4 Published summaries
`--publish` creates both:
- a `summary` record in `.coop/projects/<project.id>/records/`
- a human-readable artifact under `artifacts.dir`

Published summary records must include:
- `source_record_ids`
- `covers_through`
- `content_hash`
- output artifact path

This enables stale-summary detection.

---

## 10. Artifact Policy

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

## 11. Events, MCP, and API

### 11.1 Events

Add new event types:
- `record.created`
- `record.resolved`
- `record.promoted`
- `record.superseded`
- `summary.published`

### 11.2 MCP

Expose at minimum:
- create record
- list records
- show record
- summarize task
- summarize track
- summarize system
- promote record
- resolve record

### 11.3 API

Expose read/write surfaces consistent with CLI:
- `GET /api/records`
- `GET /api/records/:id`
- `POST /api/records`
- `POST /api/records/:id/resolve`
- `POST /api/records/:id/promote`
- `GET /api/summaries/task/:id`
- `GET /api/summaries/track/:id`
- `GET /api/summaries/system`

---

## 12. Merge, Branch, and Integrity Rules

### 12.1 Commit linkage

Each record captures at creation time:
- `commit_sha`
- `branch`

This links execution claims to the exact code state where they were true.

### 12.2 Merge behavior

Record files are append-only and merge by union.

Task `execution_state` merges by recomputation preference:
- if conflicting values exist after merge, recompute from records
- if recomputation is unavailable, last-writer-wins by `updated`

### 12.3 Incorrect records

If a record is factually wrong, it is not edited in place.
Use:
- `coop supersede record <bad-id> --by <correcting-id>`

Superseding a record must recompute all affected `execution_state` caches and summary staleness markers.

---

## 13. Archival and Retention

Records are append-only, but not all records must stay in the active working set forever.

Add archival target:
- `.coop/projects/<project.id>/history/records/`

Future command surface:
- `coop archive records --task <id>`
- `coop archive records --before <date>`

Active indexes should default to live records, with archive-aware queries available explicitly.

---

## 14. Agent Workflow Expectations

Agents should follow this execution pattern:

1. start the selected task
2. implement work
3. record implementation
4. run tests or manual verification
5. record verification
6. if drift, blockers, regressions, or follow-up work appear, record them explicitly
7. summarize task if needed
8. move to review
9. complete only after review requirements are satisfied

Warnings in the first release:
- if a task moves to `in_review` without an implementation record, warn
- if a task moves to `done` without a verification record, warn

Do not fail these transitions in the first release.

---

## 15. Test Plan

- creating each record kind writes a canonical record file and updates task cache correctly
- `runs` and `records` remain distinct and linkable
- `show task` renders latest execution summary, verification posture, artifacts, and open findings
- rework after review rejection resets verification status correctly
- superseding a record recomputes task cache and summary staleness correctly
- `list records` filters work across task, kind, status, scope, author, and date
- `summarize task|track|system` supports text, markdown, and json
- `--publish` creates both summary record and artifact with integrity fields
- record commands and summary commands are available through CLI, MCP, and API
- merge scenarios keep all record files and recompute `execution_state` correctly

---

## 16. Out of Scope For First Release

- automatic promotion of follow-up findings into backlog tasks
- a first-class `module` entity
- mandatory lifecycle enforcement tied to record presence
- summary signing beyond content hashes
- archive automation beyond the design hooks defined here
