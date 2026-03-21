# COOP Task Schema Specification

**Version:** 2.0
**Status:** Implementation Handoff
**Date:** 2026-03-06
**Aligned with:** COOP Architecture v2.0
**Package:** `@heypkv/coop` → `packages/core/src/models/task.ts`

---

## 1. Purpose

This document is the **canonical schema reference** for the COOP task entity. It defines every field, its type, validation rules, defaults, and which implementation phase introduces it.

An AI coding agent or human developer implementing `packages/core/src/models/task.ts` should be able to produce a complete TypeScript type definition, parser, and validator from this document alone.

---

## 2. Design Constraints

The task schema is governed by these constraints, in priority order:

1. **Parseable.** Every task file must be machine-parseable with a YAML frontmatter parser + Markdown body extractor. No ambiguous structures.
2. **Git-friendly.** Fields that change frequently (status, assignee) are top-level scalars so Git diffs are single-line. Nested objects are reserved for fields that change together.
3. **Layer-gated.** Fields are organized into layers. The CLI validates only the layers relevant to the current configuration. A solo developer is never forced to fill in enterprise governance fields.
4. **Forward-compatible.** Unknown fields are preserved on read and written back unchanged. The parser must not strip unrecognized keys.

---

## 3. File Format

Each task is a Markdown file with YAML frontmatter:

```
.coop/projects/<project.id>/tasks/{id}.md
```

Structure:

```markdown
---
<YAML frontmatter: all structured fields>
---

<Markdown body: free-form context, notes, technical details>
```

The frontmatter delimiter is exactly `---` on its own line. The Markdown body is optional. If present, it follows the closing `---` delimiter.

**Filename convention:** The filename MUST match the `id` field. `PM-101.md` contains `id: PM-101`. The CLI enforces this on creation and rejects mismatches during validation.

---

## 4. Schema Layers

Fields are organized into five layers. Each layer maps to an implementation phase from the Architecture v2.0 roadmap.

| Layer | Name | Required | Phase |
|---|---|---|---|
| A | Core Identity | Yes | Phase 1 |
| B | Planning & Graph | No | Phase 1–2 |
| C | Estimation & Resources | No | Phase 2 |
| D | Execution & AI | No | Phase 4 |
| E | Enterprise & Governance | No | Phase 5 |

Layers are additive. A valid Phase 1 task needs only Layer A. A Phase 4 task might use Layers A through D. The validator checks only the layers that are present — it never rejects a file for missing an optional layer.

---

## 5. Layer A — Core Identity (Required)

These fields MUST be present in every task file. The CLI rejects files missing any of them.

```yaml
id: PM-101
title: "Implement wishlist storage"
type: feature
status: todo
created: 2026-03-06
updated: 2026-03-06
```

### Field Definitions

**`id`** `string` REQUIRED IMMUTABLE

Unique identifier for this task across the repository. Format: `{prefix}-{number}` where prefix is configured in `.coop/config.yml` under `id_prefixes.task`.

- Validation: Must match pattern `^[A-Z]+-\d+$`
- Must be unique across all files in `.coop/projects/<project.id>/tasks/`
- Must match the filename (without `.md` extension)
- Once assigned, never changes. If a task is rewritten, it gets a new ID.

**`title`** `string` REQUIRED

Concise, action-oriented summary. Should complete the sentence "This task will..."

- Validation: Non-empty, max 120 characters
- Convention: Start with a verb ("Implement", "Fix", "Add", "Migrate")

**`type`** `enum` REQUIRED

Categorizes the nature of the work.

| Value | Meaning | Scheduling Impact |
|---|---|---|
| `feature` | New capability or user-facing functionality | Standard scheduling |
| `bug` | Defect in existing behavior | Priority boost in scoring (+10) |
| `chore` | Maintenance, refactoring, tech debt | No special treatment |
| `spike` | Time-boxed research or investigation | Routes to senior/opus agents |
| `epic` | Container for related tasks (not directly executable) | Excluded from scheduling; used for grouping only |

- Validation: Must be one of the enum values
- Default (from config): `feature`
- Note: v1 included `task` and `research` as types. These are consolidated: `task` → `chore`, `research` → `spike`.

**`status`** `enum` REQUIRED

Current lifecycle state. Transitions are governed by the state machine defined in Architecture v2.0, Section 6.

| Value | Meaning | Who Sets It |
|---|---|---|
| `todo` | Ready to be worked on (or awaiting prioritization) | CLI / Human |
| `blocked` | Cannot proceed — has unresolved dependencies | Automated by graph engine |
| `in_progress` | Actively being worked on | CLI / Human / Agent |
| `in_review` | Work complete, awaiting review | CLI / Human / Agent |
| `done` | Accepted and complete | CLI / Human |
| `canceled` | Abandoned, will not be completed | CLI / Human |

- Validation: Must be one of the enum values
- Default: `todo`
- Note: v1 used `dropped` — this is renamed to `canceled` for clarity. Migration script renames automatically.

**Valid state transitions** (enforced by CLI and pre-commit hook):

```
todo        → in_progress, blocked, canceled
blocked     → todo                              (automated when deps clear)
in_progress → in_review, blocked, todo, canceled
in_review   → done, todo                        (done = approved, todo = rejected)
done        → (terminal)
canceled    → todo                              (reopen)
```

Any transition not in this table is rejected with an error message explaining the valid options.

**`created`** `date` REQUIRED IMMUTABLE

ISO 8601 date when the task was created. Set once by `coop create task`.

- Format: `YYYY-MM-DD`
- Validation: Valid date, not in the future

**`updated`** `date` REQUIRED

ISO 8601 date of the most recent modification to any field. Automatically set by the CLI on every write.

- Format: `YYYY-MM-DD`
- Used by: merge driver (last-writer-wins on field conflicts), index staleness detection

---

## 6. Layer B — Planning & Graph

These fields support dependency tracking, prioritization, and delivery scoping. Introduced in Phase 1 (graph) and Phase 2 (delivery binding).

```yaml
priority: p1
track: backend
assignee: null

depends_on:
  - PM-100

tags: [storage, api, v1]

delivery: MVP
acceptance:
  - "Wishlist items persist per user"
  - "Ordered retrieval is preserved"
tests_required:
  - "Repository tests for storage operations"
  - "Migration smoke test"
origin:
  authority_refs:
    - docs/webapp-mvp-plan.md#phase-a
  derived_refs:
    - docs/refinements/wishlist.md#storage
  promoted_from:
    - IDEA-101
  promoted_to: []
  snapshot_sha256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef
```

### Field Definitions

**`priority`** `enum` OPTIONAL

Scheduling priority. Directly maps to a weight in the scoring engine.

| Value | Meaning | Score Weight |
|---|---|---|
| `p0` | Critical — blocks release or causes outage | 100 |
| `p1` | High — core functionality | 75 |
| `p2` | Medium — important but not blocking | 50 |
| `p3` | Low — nice to have | 25 |

- Default (from config): `p2`

**`track`** `string` OPTIONAL

Execution lane this task belongs to. Must reference a valid track file in `.coop/tracks/`.

- Validation: Must match an existing track ID, or be the reserved value `unassigned`
- Default (from config): `unassigned`
- Impact: Determines which capacity pool is drawn from and which WIP limit applies

**`assignee`** `string | null` OPTIONAL

Human handle or AI agent ID currently responsible for this task.

- Validation: If non-null, should match a member ID in a resource profile or an agent ID in an AI resource profile
- Default: `null` (unassigned)
- Phase: Introduced in Phase 3 (collaboration)

**`depends_on`** `string[]` OPTIONAL

List of task IDs that must reach `done` before this task can leave `blocked` / enter `in_progress`.

- Validation: Each ID must reference an existing task. No self-references. Adding a dependency must not create a cycle (validated via topological sort).
- Default: `[]` (no dependencies)
- Graph impact: Creates a directed edge from each dependency to this task

**`tags`** `string[]` OPTIONAL

Free-form labels for filtering and search. Not used by the scheduling engine.

- Validation: Each tag must be lowercase alphanumeric with hyphens allowed
- Default: `[]`

**`delivery`** `string | null` OPTIONAL

The delivery this task is scoped to. Must reference a valid delivery file in `.coop/deliveries/`.

- Validation: Must match an existing delivery ID or be `null`
- Default: `null` (backlog — not scoped to any delivery)
- Note: This is the task-side binding. The delivery file also lists tasks in its `scope.include`. Both must agree. The CLI warns on mismatch. Architecture v2.0 uses the delivery file as authoritative; this field is a convenience for per-task queries.

---

## 7. Layer C — Estimation & Resources

These fields support delivery feasibility analysis and capacity-aware scheduling. Introduced in Phase 2.

```yaml
complexity: small
determinism: high

estimate:
  optimistic_hours: 4
  expected_hours: 6
  pessimistic_hours: 12

resources:
  human_hours: 6
  ai_tokens: 20000
  compute_gpu_hours: 0
  cost_usd: 50
```

### Field Definitions

**`complexity`** `enum` OPTIONAL

Rough size classification. Used as a fallback when `estimate` is not provided.

| Value | Fallback Hours | Scheduling Penalty |
|---|---|---|
| `trivial` | 1h | 0 |
| `small` | 4h | 0 |
| `medium` | 12h | -10 |
| `large` | 32h | -25 |
| `unknown` | — (forces spike first) | -40 |

- Default (from config): `medium`
- When `estimate` is provided, `complexity` is informational only. The planning engine uses `estimate` values.

**`determinism`** `enum` OPTIONAL

How predictable the implementation path is. Affects executor routing and scheduling score.

| Value | Meaning | Score Weight | Routing |
|---|---|---|---|
| `high` | Clear requirements, known approach | +30 | AI-eligible |
| `medium` | Some ambiguity, mostly understood | +15 | AI-eligible with review |
| `low` | Significant unknowns | +0 | Human preferred |
| `experimental` | Research required, outcome uncertain | -10 | Human required or opus-tier agent |

- Default (from config): `medium`

**`estimate`** `object` OPTIONAL

Three-point PERT estimate for scheduling. When provided, the planning engine computes:

```
pert_hours = (optimistic + 4 × expected + pessimistic) / 6
standard_deviation = (pessimistic - optimistic) / 6
```

Fields:

| Field | Type | Validation |
|---|---|---|
| `optimistic_hours` | `number` | > 0, ≤ expected |
| `expected_hours` | `number` | > 0, ≥ optimistic, ≤ pessimistic |
| `pessimistic_hours` | `number` | > 0, ≥ expected |

- If `estimate` is omitted, the planning engine falls back to the `complexity` lookup table.
- If `estimate` is partially filled, the CLI rejects the file (all three or none).

**`resources`** `object` OPTIONAL

Explicit resource requirements for capacity allocation.

| Field | Type | Unit | Validation |
|---|---|---|---|
| `human_hours` | `number` | hours | ≥ 0 |
| `ai_tokens` | `number` | tokens | ≥ 0 |
| `compute_gpu_hours` | `number` | GPU-hours | ≥ 0 |
| `cost_usd` | `number` | USD | ≥ 0 |

- All fields are optional within the object. Omitted fields default to `0`.
- `human_hours` vs `estimate`: `estimate` is for scheduling (duration). `resources.human_hours` is for capacity allocation (effort). For a 6h task done by 2 people, `estimate.expected_hours` = 3h (duration), `resources.human_hours` = 6h (effort). When `resources.human_hours` is omitted, the planning engine uses `pert_hours` as the effort value (assuming single-person execution).

---

## 8. Layer D — Execution & AI

These fields define how a task is executed. Introduced in Phase 4.

```yaml
execution:
  executor: ai
  agent: claude-sonnet

  context:
    paths:
      - apps/travel/src/wishlist
      - packages/db/migrations
    files:
      - docs/api-spec.md
    tasks:
      - PM-100

  runbook:
    - step: scaffold
      action: generate
      description: "Create wishlist storage module"
      output: apps/travel/src/wishlist/
    - step: migrate
      action: run
      command: "pnpm db:migrate"
    - step: test
      action: run
      command: "pnpm test --filter=wishlist"
      success_criteria: "exit code 0, coverage > 80%"
    - step: review
      action: review
      reviewer: human
      description: "Code review before merge"

  permissions:
    read_paths: [apps/travel/, packages/db/]
    write_paths: [apps/travel/src/wishlist/, packages/db/migrations/]
    allowed_commands: [pnpm install, pnpm test, pnpm db:migrate]
    forbidden_commands: [rm -rf, git push, deploy]

  constraints:
    max_tokens: 50000
    max_duration_minutes: 30
    max_file_changes: 20
    require_tests: true

artifacts:
  produces:
    - type: pr
      target: main
    - type: migration
      path: packages/db/migrations/
    - type: deployment
```

### Field Definitions

**`execution`** `object` OPTIONAL

Top-level execution configuration.

**`execution.executor`** `enum`

| Value | Meaning |
|---|---|
| `human` | Executed by a person |
| `ai` | Executed by an AI agent |
| `ci` | Executed by CI/CD pipeline |
| `hybrid` | Multi-step with mixed executors |

**`execution.agent`** `string`

Agent ID to use. Must match an agent in `.coop/resources/`. If omitted, the routing engine selects based on `complexity` and `determinism`.

**`execution.context`** `object`

What the agent receives as input context.

- `paths`: Repository directories to include
- `files`: Specific files to include
- `tasks`: Other task IDs whose artifacts provide additional context

**`execution.runbook`** `object[]`

Ordered sequence of execution steps. Each step has:

| Field | Type | Required | Description |
|---|---|---|---|
| `step` | `string` | Yes | Unique step identifier |
| `action` | `enum` | Yes | `generate`, `run`, `review`, `test`, `deploy` |
| `command` | `string` | If action=run | Shell command to execute |
| `description` | `string` | No | Human-readable step description |
| `output` | `string` | No | Expected output path |
| `success_criteria` | `string` | No | Machine/human-verifiable success condition |
| `reviewer` | `string` | If action=review | `human` or agent ID |

**`execution.permissions`** `object`

Sandboxing boundaries for AI execution (Architecture v2.0, Section 13.2).

- `read_paths`: Filesystem paths the agent may read
- `write_paths`: Filesystem paths the agent may write
- `allowed_commands`: Whitelisted shell commands
- `forbidden_commands`: Explicitly blocked commands (takes precedence over allowed)

**`execution.constraints`** `object`

Hard limits on agent execution.

| Field | Type | Description |
|---|---|---|
| `max_tokens` | `number` | Maximum token budget for this task |
| `max_duration_minutes` | `number` | Wall-clock timeout |
| `max_file_changes` | `number` | Maximum files modified |
| `require_tests` | `boolean` | Agent must produce tests |

**`artifacts`** `object` OPTIONAL

Describes expected outputs of the task.

**`artifacts.produces`** `object[]`

| Field | Type | Description |
|---|---|---|
| `type` | `enum` | `pr`, `migration`, `deployment`, `document`, `config` |
| `target` | `string` | Target branch (for PRs) |
| `path` | `string` | Output file/directory path |

---

## 9. Layer E — Enterprise & Governance

Optional metadata for formal project management frameworks. Ignored by the core planning and scheduling engines. Consumed by derived views and enterprise plugins.

```yaml
governance:
  owner: prashant
  reviewer: neha
  approval_required: true
  compliance_tags: [soc2, gdpr]

risk:
  level: medium
  probability: 0.3
  impact_hours: 40
  mitigation: "Keep rollback migration ready"
  contingency: "Manual data repair script"

metrics:
  target_cycle_time_days: 2

enterprise:
  pmi:
    wbs_code: "1.2.3"
    earned_value:
      planned_value: 5000
      actual_cost: 4200
```

### Field Definitions

**`governance`** `object` OPTIONAL

| Field | Type | Description |
|---|---|---|
| `owner` | `string` | Accountable person |
| `reviewer` | `string` | Required reviewer |
| `approval_required` | `boolean` | Whether `in_review → done` requires explicit approval |
| `compliance_tags` | `string[]` | Regulatory/compliance labels |

When `governance.approval_required` is `true`, the state machine requires that the `in_review → done` transition is performed by the designated `reviewer` (or an `admin` role). The CLI validates this.

**`risk`** `object` OPTIONAL

| Field | Type | Description |
|---|---|---|
| `level` | `enum` | `low`, `medium`, `high`, `critical` |
| `probability` | `number` | 0.0 to 1.0 |
| `impact_hours` | `number` | Estimated delay if risk materializes |
| `mitigation` | `string` | Planned risk reduction |
| `contingency` | `string` | Plan if risk materializes |

The scheduling engine applies `risk.level` as a score penalty (see Scheduler Spec v2.0, Section 5).

**`metrics`** `object` OPTIONAL

| Field | Type | Description |
|---|---|---|
| `target_cycle_time_days` | `number` | Expected time from `in_progress` to `done` |

Used for velocity tracking and trend analysis (Phase 5).

**`enterprise`** `object` OPTIONAL

Free-form namespace for framework-specific metadata (PMI, PRINCE2, IPMA). COOP does not validate or interpret this block. It is passed through to enterprise plugins.

---

## 10. Computed Fields

These fields are NOT stored in the file. They are computed by the graph engine and available in the index and via CLI output.

| Field | Type | Computation | Source |
|---|---|---|---|
| `blocks` | `string[]` | Inverse of `depends_on` across all tasks | Graph engine |
| `pert_hours` | `number` | `(opt + 4×exp + pess) / 6` | Estimation engine |
| `pert_stddev` | `number` | `(pess - opt) / 6` | Estimation engine |
| `readiness` | `enum` | `ready`, `blocked`, `waiting_review`, `done` | Graph engine + state |
| `scheduling_score` | `number` | Composite score from scheduler | Scheduling engine |
| `critical_path_member` | `boolean` | Whether task is on delivery's critical path | Planning engine |
| `slack_hours` | `number` | How much this task can slip without delaying delivery | Planning engine |
| `depth` | `number` | Longest dependency chain from a root node to this task | Graph engine |

These are stored in `.coop/.index/tasks.json` for fast CLI access:

```json
{
  "PM-101": {
    "id": "PM-101",
    "status": "todo",
    "priority": "p1",
    "track": "backend",
    "pert_hours": 6.33,
    "blocks": ["PM-102", "PM-103"],
    "readiness": "ready",
    "scheduling_score": 145,
    "critical_path_member": true,
    "slack_hours": 0,
    "depth": 2
  }
}
```

---

## 11. Markdown Body Convention

The Markdown body below the frontmatter is free-form but COOP recommends these sections:

```markdown
## Context
Why this task exists. Business or technical motivation.

## Technical Notes
Implementation approach, relevant architecture decisions,
API contracts, data model changes.

## Open Questions
Unresolved decisions that may affect implementation.

## References
Links to external docs, designs, prior art.
```

The body is indexed for full-text search but has no structural requirements. The scheduler and planner ignore it.

---

## 12. Validation Rules

The validator runs in three contexts: `coop create task`, `coop validate`, and as a pre-commit Git hook.

### 12.1 Structural Validation (always runs)

| Rule | Error Level |
|---|---|
| File has valid YAML frontmatter delimited by `---` | Error |
| All Layer A fields present and non-empty | Error |
| `id` matches filename | Error |
| `id` matches pattern `^[A-Z]+-\d+$` | Error |
| `type` is a valid enum value | Error |
| `status` is a valid enum value | Error |
| `created` and `updated` are valid ISO dates | Error |
| Unknown fields are preserved (not an error) | — |

### 12.2 Referential Validation (runs on `coop validate` and pre-commit)

| Rule | Error Level |
|---|---|
| `id` is unique across `.coop/projects/<project.id>/tasks/` | Error |
| Each `depends_on` entry references an existing task | Error |
| No cycles in dependency graph | Error |
| `track` references an existing track file (or `unassigned`) | Warning |
| `delivery` references an existing delivery file | Warning |
| `assignee` references a known member or agent | Warning |
| `execution.agent` references a known agent | Warning |

### 12.3 Semantic Validation (runs on `coop validate`)

| Rule | Error Level |
|---|---|
| `estimate` is all-three-or-none | Error |
| `optimistic ≤ expected ≤ pessimistic` | Error |
| Numeric resource values are non-negative | Error |
| `status=done` but has pending (non-done) dependencies | Warning |
| `status=in_progress` but track WIP limit exceeded | Warning |
| Task in delivery scope but `delivery` field doesn't match | Warning |
| `complexity=unknown` without a linked spike task | Warning |

### 12.4 State Transition Validation (runs on `coop transition`)

| Rule | Error Level |
|---|---|
| Transition is in the valid transitions table (Section 5) | Error |
| If `governance.approval_required`, reviewer must perform `in_review → done` | Error |
| If `blocked → todo`, all dependencies must be `done` | Error |

---

## 13. Schema Versioning

The file `.coop/schema-version` tracks the current schema version as a single integer.

**Current version:** `2`

### Migration from v1 to v2

| Change | Migration |
|---|---|
| `status: dropped` → `status: canceled` | Rename |
| `type: task` → `type: chore` | Rename |
| `type: research` → `type: spike` | Rename |
| Add `updated` field if missing | Set to file mtime |
| Add `assignee: null` if missing | Set to null |
| Convert `delivery.include` to `delivery` scalar | Extract first delivery ID |
| Wrap single `estimate` value into `estimate.expected_hours` | Compute `optimistic = expected × 0.7`, `pessimistic = expected × 1.8` |

Migration runs via `coop migrate` and produces a single commit with all changes.

### Compatibility Policy

- The CLI reads schemas within 2 versions of current
- v1 files in a v2 repo trigger a migration warning, not an error
- Unknown fields are always preserved (forward compatibility)

---

## 14. TypeScript Type Definition (Implementation Reference)

This is the target type for `packages/core/src/models/task.ts`:

```typescript
// Layer A — Required
interface TaskCore {
  id: string;
  title: string;
  type: 'feature' | 'bug' | 'chore' | 'spike' | 'epic';
  status: 'todo' | 'blocked' | 'in_progress' | 'in_review' | 'done' | 'canceled';
  created: string;   // ISO date
  updated: string;   // ISO date
}

// Layer B — Planning
interface TaskPlanning {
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
}

// Layer C — Estimation
interface TaskEstimate {
  optimistic_hours: number;
  expected_hours: number;
  pessimistic_hours: number;
}

interface TaskResources {
  human_hours?: number;
  ai_tokens?: number;
  compute_gpu_hours?: number;
  cost_usd?: number;
}

interface TaskEstimation {
  complexity?: 'trivial' | 'small' | 'medium' | 'large' | 'unknown';
  determinism?: 'high' | 'medium' | 'low' | 'experimental';
  estimate?: TaskEstimate;
  resources?: TaskResources;
}

// Layer D — Execution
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

interface TaskExecution {
  execution?: {
    executor: 'human' | 'ai' | 'ci' | 'hybrid';
    agent?: string;
    context?: {
      paths?: string[];
      files?: string[];
      tasks?: string[];
    };
    runbook?: RunbookStep[];
    permissions?: ExecutionPermissions;
    constraints?: ExecutionConstraints;
  };
  artifacts?: {
    produces?: Array<{
      type: 'pr' | 'migration' | 'deployment' | 'document' | 'config';
      target?: string;
      path?: string;
    }>;
  };
}

// Layer E — Enterprise
interface TaskGovernance {
  governance?: {
    owner?: string;
    reviewer?: string;
    approval_required?: boolean;
    compliance_tags?: string[];
  };
  risk?: {
    level?: 'low' | 'medium' | 'high' | 'critical';
    probability?: number;
    impact_hours?: number;
    mitigation?: string;
    contingency?: string;
  };
  metrics?: {
    target_cycle_time_days?: number;
  };
  enterprise?: Record<string, unknown>;
}

// Full Task = all layers combined
type Task = TaskCore
  & TaskPlanning
  & TaskEstimation
  & TaskExecution
  & TaskGovernance;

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

## 15. Full Example (All Layers)

```yaml
---
# Layer A — Core Identity
id: PM-101
title: "Implement wishlist storage"
type: feature
status: todo
created: 2026-03-06
updated: 2026-03-06

# Layer B — Planning & Graph
priority: p1
track: backend
assignee: null
depends_on:
  - PM-100
tags: [storage, api, v1]
delivery: MVP
acceptance:
  - "Wishlist items persist per user"
  - "Ordered retrieval is preserved"
tests_required:
  - "Repository tests for storage operations"
  - "Migration smoke test"
origin:
  authority_refs:
    - docs/webapp-mvp-plan.md#phase-a
  derived_refs:
    - docs/refinements/wishlist.md#storage
  promoted_from:
    - IDEA-101
  promoted_to: []
  snapshot_sha256: 0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef

# Layer C — Estimation & Resources
complexity: small
determinism: high
estimate:
  optimistic_hours: 4
  expected_hours: 6
  pessimistic_hours: 12
resources:
  human_hours: 6
  ai_tokens: 20000
  compute_gpu_hours: 0
  cost_usd: 50

# Layer D — Execution & AI
execution:
  executor: ai
  agent: claude-sonnet
  context:
    paths:
      - apps/travel/src/wishlist
      - packages/db/migrations
    files:
      - docs/api-spec.md
    tasks:
      - PM-100
  runbook:
    - step: scaffold
      action: generate
      description: "Create wishlist storage module"
      output: apps/travel/src/wishlist/
    - step: migrate
      action: run
      command: "pnpm db:migrate"
    - step: test
      action: run
      command: "pnpm test --filter=wishlist"
      success_criteria: "exit code 0, coverage > 80%"
    - step: review
      action: review
      reviewer: human
  permissions:
    read_paths: [apps/travel/, packages/db/]
    write_paths: [apps/travel/src/wishlist/, packages/db/migrations/]
    allowed_commands: [pnpm install, pnpm test, pnpm db:migrate]
    forbidden_commands: [rm -rf, git push, deploy]
  constraints:
    max_tokens: 50000
    max_duration_minutes: 30
    max_file_changes: 20
    require_tests: true
artifacts:
  produces:
    - type: pr
      target: main
    - type: migration
      path: packages/db/migrations/

# Layer E — Enterprise & Governance
governance:
  owner: prashant
  reviewer: neha
  approval_required: false
  compliance_tags: [soc2]
risk:
  level: medium
  probability: 0.3
  impact_hours: 40
  mitigation: "Keep rollback migration ready"
  contingency: "Manual data repair script"
metrics:
  target_cycle_time_days: 2
---

## Context

The wishlist feature requires a storage backend that supports
per-user item collections with ordering and persistence.

## Technical Notes

- Use PostgreSQL JSONB for flexible item schema
- Index on user_id for query performance
- Implement soft-delete for recovery

## References

- API spec: docs/api-spec.md
- DB conventions: docs/db-conventions.md
```

---

## 16. Minimal Example (Layer A Only)

A valid task at its simplest:

```yaml
---
id: PM-200
title: "Fix login redirect loop"
type: bug
status: todo
created: 2026-03-06
updated: 2026-03-06
---
```

This is enough for Phase 1. All graph, scheduling, and planning features gracefully degrade when optional fields are absent.

---

## Appendix: Cross-Reference to Architecture v2.0

| Schema Section | Architecture v2.0 Section |
|---|---|
| Status enum + transitions | Section 6 — Task State Machine |
| `depends_on` + validation | Section 7 — Task Graph (DAG) |
| `track` field | Section 8 — Tracks |
| `estimate` + PERT | Section 5 — Tasks, Section 11 — Delivery Planning |
| `resources` | Section 9 — Resource Model |
| `delivery` field | Section 10 — Deliveries |
| `execution` block | Section 12 — Execution Layer |
| `execution.permissions` + `constraints` | Section 13 — AI Agent Architecture |
| `governance` + `risk` | Section 21 — Enterprise Metadata Overlay |
| Computed fields / index | Section 17 — Indexing Strategy |
| Schema versioning | Section 18 — Schema Versioning and Migration |

---

**END OF DOCUMENT**
