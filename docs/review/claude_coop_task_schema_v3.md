# COOP Task Schema Specification

**Version:** 3.0  
**Status:** Proposed implementation handoff  
**Date:** 2026-03-22  
**Aligned with:** `docs/coop_architecture_v3.md`  
**Supersedes for future work:** `docs/coop_task_schema_v2.md`

---

## 1. Purpose

This document is the canonical task schema reference for COOP v3 work.

It resolves the current tension between the v2 task schema and the v3 architecture by making these changes explicit:
- project-scoped paths remain canonical
- planning-time execution configuration and execution-time state are separate blocks
- tasks keep a compact `execution_state` cache derived from records
- task rendering and validation can reason about records and summaries without collapsing tasks, runs, and records into one entity

---

## 2. Canonical File Location

Each task is a Markdown file with YAML frontmatter:

```text
.coop/projects/<project.id>/tasks/{id}.md
```

The filename must match the `id` field.

---

## 3. Layer Model

The task schema remains layered, but v3 makes the execution boundary explicit.

| Layer | Name | Purpose |
|---|---|---|
| A | Core Identity | immutable task identity and lifecycle |
| B | Planning and Graph | dependencies, scope, acceptance, refs |
| C | Estimation and Resources | scheduling and capacity inputs |
| D | Execution Configuration | how the task should be executed |
| E | Execution State | compact cache of what actually happened |
| F | Governance | approvals, risk, enterprise metadata |

The key v3 rule:
- `execution` is planning-time intent
- `execution_state` is execution-time summary cache
- they are siblings, not nested blocks

---

## 4. Core Required Fields

These remain required in every task:

```yaml
id: PLATFORM-AUTH-1
title: "Implement hub-backed auth provider"
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
```

Status transitions remain:

```text
todo        -> in_progress, blocked, canceled
blocked     -> todo
in_progress -> in_review, blocked, todo, canceled
in_review   -> done, todo
done        -> (terminal)
canceled    -> todo
```

---

## 5. Planning and Graph Fields

Planning fields continue to include:
- `priority`
- `track`
- `assignee`
- `depends_on`
- `tags`
- `delivery`
- `acceptance`
- `tests_required`
- `origin`

These remain unchanged in purpose from the v2 planning direction.

---

## 6. Execution Configuration Block

`execution` remains the planning-time block that describes how the task should be executed.

Example:

```yaml
execution:
  executor: agent
  agent: codex_impl
  context:
    paths:
      - packages/platform/src/auth
      - apps/hub/src
    files:
      - docs/webapp-mvp-plan.md
    tasks:
      - DEP-2
  runbook:
    - step: implement
      action: generate
      description: "Build hub-backed auth wrapper"
    - step: verify
      action: run
      command: "pnpm --filter @heypkv/platform typecheck"
    - step: review
      action: review
      reviewer: codex_review
  permissions:
    read_paths: [packages/platform/, apps/hub/, docs/]
    write_paths: [packages/platform/, apps/hub/]
  constraints:
    max_tokens: 80000
    require_tests: true
```

`execution` is not mutated to reflect completed work.
It remains the intent and guardrail block.

### 6.1 Executor enum

| Value | Meaning |
|---|---|
| `human` | Executed by a person |
| `agent` | Executed by an AI agent |
| `ci` | Executed by CI/CD pipeline |
| `hybrid` | Multi-step with mixed executors |

v3 migration note: v2 used `ai` instead of `agent`. Migration scripts should accept both and normalize to `agent`.

---

## 7. Execution State Block

`execution_state` is new in v3.

It is a sibling of `execution`, not nested inside it.

Example:

```yaml
execution_state:
  latest_implementation: REC-104
  latest_verification: REC-105
  verification_status: partial
  artifact_refs:
    - docs/execution/PLATFORM-AUTH-1-summary.md
  open_findings:
    - REC-106
  implementation_summary: "Hub-backed auth wrapper implemented; OTP and MFA remain capability-gated."
```

### 7.1 Field contract

| Field | Type | Required | Notes |
|---|---|---|---|
| `latest_implementation` | `string` | No | Record ID for current implementation truth |
| `latest_verification` | `string` | No | Record ID for current verification truth |
| `verification_status` | `enum` | No | `not_run`, `partial`, `passed`, `failed` |
| `artifact_refs` | `string[]` | No | Artifact paths linked from records or summaries |
| `open_findings` | `string[]` | No | Open record IDs such as regressions, blocks, deviations |
| `implementation_summary` | `string` | No | Short latest-truth summary |

Defaults:
- `verification_status` defaults to `not_run`
- arrays default to `[]`

### 7.2 Ownership rules

`execution_state` is a derived cache.

It is updated by COOP surfaces such as:
- `coop record ...`
- `coop run action ...` when `outputs.record_kind` is configured (see identity and actions plan, Section 9.2)
- `coop resolve record ...`
- `coop supersede record ...`
- `coop index rebuild`

Humans and agents must not edit it directly inside `.coop` files.

### 7.3 Rework rules

When a task is sent from `in_review` back to `todo`, or when a new implementation record arrives after verification:
- `latest_implementation` updates
- `verification_status` resets to `not_run`
- `latest_verification` becomes historical rather than current

---

## 8. Artifacts and Records Relationship

Tasks may still declare expected artifacts under planning-time fields such as `artifacts`.

Example:

```yaml
artifacts:
  produces:
    - type: document
      path: docs/execution/PLATFORM-AUTH-1-summary.md
```

In v3:
- `artifacts` describes expected outputs
- `execution_state.artifact_refs` describes actual known outputs linked from records or published summaries

---

## 9. Rendering Guidance

`coop show task <id>` should render task data in this order:

1. core identity and lifecycle
2. planning fields
3. execution configuration
4. execution state as a distinct section
5. task body

Recommended execution-state rendering:
- latest implementation record
- latest verification record and status
- artifact refs
- open findings count and IDs
- short implementation summary

A focused execution view may later support:
- `coop show task <id> --execution`

---

## 10. Validation Guidance

### 10.1 Structural validation

Validate:
- `execution_state.verification_status` is one of `not_run`, `partial`, `passed`, `failed`
- `latest_implementation` and `latest_verification`, when present, are valid record IDs
- `artifact_refs` is a list of strings
- `open_findings` is a list of record IDs

### 10.2 Referential validation

Warn when:
- `execution_state.latest_implementation` points to a missing record
- `execution_state.latest_verification` points to a missing record
- `open_findings` contains missing records

### 10.3 Lifecycle validation

Warn, but do not fail in the first v3 release, when:
- a task moves to `in_review` without an implementation record
- a task moves to `done` without a verification record

---

## 11. Type Reference

```typescript
// Layer D — Execution Configuration (carried forward from task schema v2)

interface RunbookStep {
  step: string;
  action: 'generate' | 'run' | 'review' | 'test' | 'deploy';
  command?: string;
  description?: string;
  output?: string;
  success_criteria?: string;
  reviewer?: string;
}

interface ExecutionPermissions {
  read_paths?: string[];
  write_paths?: string[];
  allowed_commands?: string[];
  forbidden_commands?: string[];
}

interface ExecutionConstraints {
  max_tokens?: number;
  max_duration_minutes?: number;
  max_file_changes?: number;
  require_tests?: boolean;
}

interface TaskExecutionConfig {
  executor: 'human' | 'agent' | 'ci' | 'hybrid';
  agent?: string;
  context?: {
    paths?: string[];
    files?: string[];
    tasks?: string[];
  };
  runbook?: RunbookStep[];
  permissions?: ExecutionPermissions;
  constraints?: ExecutionConstraints;
}

interface TaskArtifacts {
  produces?: Array<{
    type: 'pr' | 'migration' | 'deployment' | 'document' | 'config';
    target?: string;
    path?: string;
  }>;
}

// Layer E — Execution State (new in v3)

interface TaskExecutionState {
  latest_implementation?: string;
  latest_verification?: string;
  verification_status?: 'not_run' | 'partial' | 'passed' | 'failed';
  artifact_refs?: string[];
  open_findings?: string[];
  implementation_summary?: string;
}

// Layer F — Governance (carried forward from task schema v2)

interface TaskGovernance {
  owner?: string;
  reviewer?: string;
  approval_required?: boolean;
  compliance_tags?: string[];
}

interface TaskRisk {
  level?: 'low' | 'medium' | 'high' | 'critical';
  probability?: number;
  impact_hours?: number;
  mitigation?: string;
  contingency?: string;
}

interface TaskMetrics {
  target_cycle_time_days?: number;
}

// Full Task

interface TaskV3 {
  // Layer A — Core Identity
  id: string;
  title: string;
  type: 'feature' | 'bug' | 'chore' | 'spike' | 'epic';
  status: 'todo' | 'blocked' | 'in_progress' | 'in_review' | 'done' | 'canceled';
  created: string;
  updated: string;

  // Layer B — Planning and Graph
  priority?: 'p0' | 'p1' | 'p2' | 'p3';
  track?: string;
  assignee?: string | null;
  depends_on?: string[];
  tags?: string[];
  delivery?: string | null;
  acceptance?: string[];
  tests_required?: string[];
  origin?: {
    authority_refs?: string[];
    derived_refs?: string[];
    promoted_from?: string[];
    promoted_to?: string[];
    snapshot_sha256?: string;
  };

  // Layer C — Estimation and Resources
  complexity?: 'trivial' | 'small' | 'medium' | 'large' | 'unknown';
  determinism?: 'high' | 'medium' | 'low' | 'experimental';
  estimate?: {
    optimistic_hours: number;
    expected_hours: number;
    pessimistic_hours: number;
  };
  resources?: {
    human_hours?: number;
    ai_tokens?: number;
    compute_gpu_hours?: number;
    cost_usd?: number;
  };

  // Layer D — Execution Configuration
  execution?: TaskExecutionConfig;
  artifacts?: TaskArtifacts;

  // Layer E — Execution State
  execution_state?: TaskExecutionState;

  // Layer F — Governance
  governance?: TaskGovernance;
  risk?: TaskRisk;
  metrics?: TaskMetrics;
  enterprise?: Record<string, unknown>;
}

// Computed fields (in index, not in file)
interface TaskComputed {
  blocks: string[];
  pert_hours: number | null;
  pert_stddev: number | null;
  readiness: 'ready' | 'blocked' | 'waiting_review' | 'done';
  scheduling_score: number;
  critical_path_member: boolean;
  slack_hours: number;
  depth: number;
}
```

---

## 12. Minimal v3 Example

```yaml
---
id: PLATFORM-AUTH-1
title: "Implement hub-backed auth provider"
type: feature
status: in_review
created: 2026-03-21
updated: 2026-03-21
priority: p0
track: MVP
delivery: MVP
acceptance:
  - "Hub-backed auth client is the only app auth path"
tests_required:
  - "Platform auth unit tests"
origin:
  authority_refs:
    - docs/webapp-mvp-plan.md#platform-auth
execution:
  executor: agent
  agent: codex_impl
execution_state:
  latest_implementation: REC-104
  latest_verification: REC-105
  verification_status: partial
  artifact_refs:
    - docs/execution/PLATFORM-AUTH-1-summary.md
  open_findings: []
  implementation_summary: "Hub-backed auth provider implemented and typechecked."
---
```

---

## 13. Migration Notes

From the v2 schema direction to v3:
- keep all existing planning fields
- keep `execution` as-is for planning-time intent
- rename `executor: ai` to `executor: agent`; accept both during migration, normalize to `agent`
- add `execution_state` as a sibling block
- keep task paths project-scoped
- treat record-linked execution data as first-class validation and rendering inputs

A future migration command should be able to backfill empty `execution_state` blocks lazily rather than forcing immediate file rewrites.
