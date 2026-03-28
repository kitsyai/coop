# COOP — AI-Native Engineering Orchestration System

**Architecture Specification v2.0**

**Status:** Final Draft
**Date:** 2026-03-06
**Author:** Architecture Review
**Supersedes:** Product Design v1.1

---

## Preface: Assessment of v1.1

The v1.1 product design establishes a compelling vision: Git as the system of record for project orchestration. The core mental model (Ideas → Tasks → Graph → Tracks → Deliveries → Execution → Artifacts) is sound. However, moving from vision to implementation requires addressing several architectural gaps.

**What v1.1 gets right:**

The Git-native philosophy eliminates an entire class of synchronization problems. The DAG-based task model is mathematically rigorous and enables deterministic planning. The verb-first CLI convention (`coop <verb> <object>`) is consistent with modern developer tooling. The resource model separates concerns between human, AI, and compute capacity. Treating higher-level views as projections from the task graph keeps the core data model clean.

**What v1.1 needs to resolve before implementation:**

The design lacks a formal state machine for task and delivery lifecycles, making it impossible to enforce valid transitions or build reliable automation. There is no concurrency model — when two developers modify `.coop/` state in parallel branches, the document provides no merge strategy. Schema evolution is unaddressed: as COOP matures, task and delivery schemas will change, and there is no migration path for existing repositories. The AI agent integration section describes capabilities but not protocols, contracts, or sandboxing. The resource planning model assumes static capacity and linear aggregation, which breaks under real-world conditions (context switching, partial availability, priority preemption). There is no plugin or extension system, no event architecture for integrations, no indexing strategy for repositories with thousands of tasks, and no authentication or authorization model for enterprise use.

This document resolves each of these gaps while preserving the original design's strengths.

---

## Part I — Foundations

### 1. Design Principles

Every architectural decision in COOP traces back to these principles:

**Git is the database.** All state lives in the repository. There is no external datastore requirement. Operations that modify state produce commits. History is Git history. Audit logs are Git logs.

**The task graph is the single source of truth.** Every planning construct — releases, timelines, boards, reports — is a derived projection from the DAG. No planning state exists outside the graph.

**Files are the API.** COOP's data model is expressed as files on disk. Any tool that can read YAML and Markdown can integrate with COOP. The CLI is a convenience layer, not a requirement.

**Determinism over heuristics.** Planning calculations (feasibility, scheduling, critical path) use explicit algorithms with documented assumptions. When estimation is uncertain, the system represents that uncertainty explicitly rather than hiding it behind a single number.

**Local-first, collaboration-ready.** Every operation works offline against the local repository. Collaboration happens through standard Git workflows (branches, pull requests, merges). No server process is required for any core operation.

**Progressive complexity.** A solo developer should be able to use COOP with just `ideas/` and `tasks/`. Enterprise features (resources, governance, capacity planning) layer on top without changing the core model.

---

### 2. Repository Layout

```
.coop/
├── config.yml                  # Repository-level COOP configuration
├── schema-version              # Single integer, current schema version
│
├── ideas/                      # Raw problem sparks
│   └── IDEA-001.md
│
├── tasks/                      # Deterministic units of work
│   └── PM-101.md
│
├── tracks/                     # Parallel execution lanes
│   └── backend.yml
│
├── deliveries/                 # Shipping goals (scope + time + budget)
│   └── MVP.yml
│
├── resources/                  # Capacity profiles
│   ├── backend_team.yml
│   └── ai_agent_cluster.yml
│
├── templates/                  # Reusable templates for tasks, ideas, etc.
│   ├── task.md
│   └── idea.md
│
├── plugins/                    # Plugin manifests
│   └── slack-notify.yml
│
├── hooks/                      # Lifecycle event hooks
│   ├── on-task-transition.sh
│   └── on-delivery-complete.sh
│
├── runs/                       # Execution run logs (append-only)
│   └── RUN-20260306-001.yml
│
├── decisions/                  # Architecture Decision Records
│   └── ADR-001.md
│
├── history/                    # Archived/completed items
│   ├── tasks/
│   └── deliveries/
│
└── .index/                     # Local cache (gitignored)
    ├── graph.json              # Pre-computed DAG
    ├── search.idx              # Full-text index
    └── capacity.json           # Capacity snapshot
```

The `.index/` directory is always gitignored. It contains derived data that can be reconstructed from the canonical files. Every `coop` command that reads state checks whether the index is stale (by comparing file mtimes) and rebuilds incrementally.

---

### 3. Configuration

`.coop/config.yml` defines repository-level settings:

```yaml
version: 2
project:
  name: "Wanderlust Travel"
  id: "wanderlust"

id_prefixes:
  idea: "IDEA"
  task: "PM"
  delivery: "DEL"
  run: "RUN"

defaults:
  task:
    type: feature
    priority: p2
    complexity: medium
    determinism: medium
  track: unassigned

scheduling:
  algorithm: critical-path       # critical-path | priority-first | manual
  velocity_window_weeks: 4       # Lookback window for velocity calculation
  overhead_factor: 1.2           # Multiplier for context-switching overhead

ai:
  default_executor: claude-sonnet
  sandbox: true
  max_concurrent_agents: 4
  token_budget_per_task: 50000

plugins:
  enabled:
    - slack-notify
    - github-pr

hooks:
  on_task_transition: .coop/hooks/on-task-transition.sh
  on_delivery_complete: .coop/hooks/on-delivery-complete.sh
```

---

## Part II — Data Model

### 4. Ideas

Ideas are the entry point. They are intentionally lightweight — a structured spark, not a specification. Ideas have no dependency relationships and no scheduling implications. They exist to be captured quickly and triaged later.

```yaml
# .coop/ideas/IDEA-001.md
---
id: IDEA-001
title: "AI travel itinerary generator"
created: 2026-03-06
author: prashant
status: captured                 # captured | exploring | promoted | parked | rejected
tags: [ai, travel, core-feature]
source: founder

linked_tasks: []                 # Populated when idea is promoted to tasks
---

## Problem
Travelers spend hours researching and planning itineraries manually.
Existing tools are either too rigid or too generic.

## Hypothesis
An AI-powered generator that considers preferences, budget, and
real-time data can produce better itineraries in seconds.

## Open Questions
- Should we support multi-city trips in v1?
- What data sources do we need for real-time pricing?
```

**Lifecycle:** `captured → exploring → promoted | parked | rejected`

When an idea is promoted, the `linked_tasks` field is populated with the IDs of the tasks created from it, establishing traceability from spark to implementation.

---

### 5. Tasks

Tasks are the atomic unit of the system. Every planning calculation, every scheduling decision, every progress metric flows through tasks. The task schema must therefore be precise.

```yaml
# .coop/tasks/PM-101.md
---
id: PM-101
title: "Implement wishlist storage"
type: feature                    # feature | bug | chore | spike | epic
status: todo                     # See state machine below

track: backend
priority: p1                     # p0 (critical) | p1 | p2 | p3 (low)
assignee: null                   # human handle or agent ID

complexity: small                # trivial | small | medium | large | unknown
determinism: high                # high | medium | low | experimental

estimate:
  optimistic_hours: 4
  expected_hours: 6
  pessimistic_hours: 12

depends_on:
  - PM-100

blocks: []                       # Auto-computed inverse of depends_on

resources:
  human_hours: 6
  ai_tokens: 20000
  compute_gpu_hours: 0

acceptance:
  - "Wishlist items can be added via API"
  - "Wishlist items can be removed via API"
  - "Wishlist persists across sessions"

metadata:
  idea_source: IDEA-001
  created: 2026-03-06
  updated: 2026-03-06
  delivery: MVP
---

## Context
The wishlist feature requires a storage backend that supports
per-user item collections with ordering.

## Technical Notes
- Use PostgreSQL JSONB for flexible item schema
- Index on user_id for query performance
```

**Three-point estimation:** The `estimate` block captures optimistic, expected, and pessimistic values. COOP uses PERT-weighted estimation internally:

```
weighted_estimate = (optimistic + 4 × expected + pessimistic) / 6
```

This produces more realistic delivery projections than single-point estimates. When `estimate` is omitted, COOP falls back to a lookup table based on `complexity`.

---

### 6. Task State Machine

Tasks follow a strict lifecycle. Invalid transitions are rejected by the CLI and by pre-commit hooks.

```
                    ┌─────────────┐
                    │             │
          ┌────────►│   blocked   │◄──────────┐
          │         │             │            │
          │         └──────┬──────┘            │
          │                │                   │
          │          (deps clear)              │
          │                │                   │
          │                ▼                   │
        (dep       ┌─────────────┐        (dep added
       added)      │             │       while in
          │   ┌───►│    todo     │───┐   progress)
          │   │    │             │   │
          │   │    └──────┬──────┘   │
          │   │           │          │
          │   │     (start work)     │
          │   │           │          │
          │   │           ▼          │
          │   │    ┌─────────────┐   │
          │   │    │             │   │
          │   └────┤ in_progress ├───┘
          │  (back │             │
          │   to   └──────┬──────┘
          │  todo)        │
          │               ├──────────────┐
          │               │              │
          │         (submit)        (abandon)
          │               │              │
          │               ▼              ▼
          │        ┌─────────────┐  ┌──────────┐
          │        │             │  │          │
          └────────┤  in_review  │  │ canceled │
                   │             │  │          │
                   └──────┬──────┘  └──────────┘
                          │
                    ┌─────┴─────┐
                    │           │
              (approve)    (reject)
                    │           │
                    ▼           ▼
             ┌──────────┐  ┌──────┐
             │          │  │      │
             │   done   │  │ todo │
             │          │  │      │
             └──────────┘  └──────┘
```

**Valid transitions:**

| From | To | Trigger |
|---|---|---|
| todo | in_progress | Start work |
| todo | blocked | Unresolved dependency detected |
| todo | canceled | Manual cancellation |
| blocked | todo | Manual unblock / recovery re-triage |
| blocked | in_progress | Resume work after blocker clears |
| blocked | canceled | Manual cancellation |
| in_progress | in_review | Work submitted for review |
| in_progress | blocked | New unresolved dependency |
| in_progress | todo | Paused / rolled back |
| in_progress | canceled | Abandoned |
| in_review | done | Review approved |
| in_review | todo | Review rejected (rework) |
| in_review | blocked | Blocker discovered during review |
| in_review | canceled | Review terminated |
| done | todo | Reopened for rework |
| done | blocked | Post-completion blocker or release hold |
| done | canceled | Completion reversed |
| canceled | todo | Reopened |
| canceled | blocked | Reopened into blocked state |

`blocked` is no longer automated-only. COOP still supports automatic blocked/unblocked detection from dependency status, but operators can also use explicit lifecycle verbs such as `coop block task <id>`, `coop unblock task <id>`, and `coop start task <id>` from `blocked` when the effective workflow map allows `blocked -> in_progress`.

Workspace transition rules are configurable through:

- `coop workflow transitions show|set|add|remove|reset`
- `coop config workflow.task-transitions.<status> ...`

`todo`, `blocked`, and `canceled` act as universal recovery/end states by default. Multi-step recovery auto-hop is allowed only for recovery verbs and writes a transition-audit artifact. Direct transitions, including `blocked -> in_progress`, do not create audit records.

---

### 7. Task Graph (DAG)

The task graph is the structural backbone of COOP. It is a Directed Acyclic Graph where nodes are tasks and edges are dependency relationships.

**Graph invariants** (enforced on every mutation):

1. **Acyclicity:** No circular dependencies. Validated via topological sort on every dependency addition.
2. **Referential integrity:** Every ID in a `depends_on` field must resolve to an existing task.
3. **Terminal convergence:** Every connected subgraph must have at least one task with zero outgoing dependencies (a leaf/deliverable).
4. **Status consistency:** A task cannot be `done` if any of its dependencies are not `done`.

**Computed properties:**

- **Critical path:** The longest dependency chain, determining the minimum possible delivery time. Calculated using forward and backward passes over the DAG.
- **Slack:** The amount of time a task can be delayed without delaying the overall delivery. Tasks on the critical path have zero slack.
- **Topological order:** A valid execution sequence respecting all dependencies.
- **Parallelism degree:** At any point in execution, the maximum number of tasks that can proceed concurrently.

**Graph operations via CLI:**

```bash
coop graph show                    # Render full DAG (terminal or SVG)
coop graph show --delivery MVP     # Scoped to delivery
coop graph critical-path MVP       # Show critical path for delivery
coop graph validate                # Check all invariants
coop graph next                    # Show tasks ready for execution (no pending deps)
coop graph next --track backend    # Filtered by track
coop graph orphans                 # Tasks not linked to any delivery
```

**Storage:** The graph is implicit in the task files (via `depends_on` fields). The `.index/graph.json` cache stores a pre-computed adjacency list for performance:

```json
{
  "nodes": ["PM-100", "PM-101", "PM-102"],
  "edges": [
    { "from": "PM-100", "to": "PM-101" },
    { "from": "PM-101", "to": "PM-102" }
  ],
  "critical_path": ["PM-100", "PM-101", "PM-102"],
  "computed_at": "2026-03-06T10:30:00Z"
}
```

---

### 8. Tracks

Tracks are parallel execution lanes. They serve two purposes: organizational grouping and capacity allocation.

```yaml
# .coop/tracks/backend.yml
id: backend
name: "Backend Engineering"

capacity_profiles:
  - backend_team

constraints:
  max_concurrent_tasks: 6         # WIP limit
  allowed_types: [feature, bug, chore, spike]

dependencies:
  upstream: [infra]               # Tracks this track depends on
  downstream: [frontend, mobile]  # Tracks that depend on this one
```

**WIP limits** are enforced by the CLI. If a track has reached its `max_concurrent_tasks` limit, `coop transition task PM-105 in_progress` will fail with a warning.

**Track dependencies** are informational. They don't block individual tasks but are used by the planning engine to flag delivery risks (e.g., "backend track has 12 tasks remaining, and frontend has 3 blocked tasks waiting on backend").

---

### 9. Resource Model

Resources model the available execution capacity of the system. This is where v1.1's static model needs significant expansion.

#### 9.1 Resource Types

```yaml
# .coop/resources/backend_team.yml
id: backend_team
type: human

members:
  - id: prashant
    role: lead
    hours_per_week: 40
    skills: [rust, postgres, system-design]
    availability:
      - from: 2026-03-10
        to: 2026-03-14
        hours_per_day: 0          # PTO
  - id: neha
    role: senior
    hours_per_week: 40
    skills: [typescript, postgres, api-design]

defaults:
  hours_per_week: 40

overhead:
  meetings_percent: 15
  context_switch_percent: 10

effective_capacity:
  method: computed                 # computed | manual
  # Computed: sum(member hours) × (1 - overhead%)
```

```yaml
# .coop/resources/ai_agent_cluster.yml
id: ai_agent_cluster
type: ai

agents:
  - id: claude-sonnet
    provider: anthropic
    model: claude-sonnet-4-20250514
    token_limit_per_day: 1000000
    concurrency: 4
    capabilities: [code-gen, review, test-gen, docs]
  - id: claude-opus
    provider: anthropic
    model: claude-opus-4-20250514
    token_limit_per_day: 200000
    concurrency: 1
    capabilities: [architecture, complex-reasoning, planning]

routing:
  default: claude-sonnet
  complexity_large: claude-opus
  spike: claude-opus
```

#### 9.2 Effective Capacity Calculation

Static capacity is misleading. COOP computes effective capacity:

```
effective_hours = gross_hours
                  × (1 - meeting_overhead)
                  × (1 - context_switch_overhead)
                  - scheduled_unavailability
```

For a 3-person backend team with 15% meeting overhead and 10% context-switch overhead:

```
gross = 3 × 40 = 120 hours/week
effective = 120 × 0.85 × 0.90 = 91.8 hours/week
```

The planning engine uses effective capacity, not gross capacity.

---

### 10. Deliveries

Deliveries bind scope, time, budget, and capacity into a single planning unit. They are the primary interface between product management and engineering.

```yaml
# .coop/deliveries/MVP.yml
id: DEL-01
name: MVP
status: planning                 # planning | committed | in_progress | delivered | canceled

target_date: 2026-06-01
started_date: null
delivered_date: null

budget:
  engineering_hours: 200
  cost_usd: 20000

capacity_profiles:
  - backend_team
  - frontend_team

scope:
  include:
    - PM-101
    - PM-102
    - PM-103
    - PM-104
    - PM-105
  exclude: []

risks:
  - id: RISK-01
    description: "Third-party API rate limits may require caching layer"
    probability: medium
    impact: high
    mitigation: "Implement cache early as PM-102"

governance:
  owner: prashant
  stakeholders: [neha, arun]
  review_cadence: weekly
```

**Delivery lifecycle:** `planning → committed → in_progress → delivered | canceled`

A delivery enters `committed` when `coop plan delivery MVP` reports `FEASIBLE` and the owner explicitly commits. It enters `in_progress` when the first task in its scope transitions to `in_progress`.

---

### 11. Delivery Planning Engine

This is where COOP's mathematical backbone lives. The planning engine answers one question: **"Can this scope be delivered within these constraints?"**

#### 11.1 Feasibility Analysis

```bash
coop plan delivery MVP
```

The planner executes this pipeline:

1. **Scope resolution:** Expand the delivery's `scope.include` list. If a task depends on tasks outside the scope, flag them as external dependencies.

2. **Graph extraction:** Build the subgraph for this delivery's scope.

3. **Critical path computation:** Find the longest chain through the subgraph using PERT-weighted estimates.

4. **Capacity projection:** For each week between now and `target_date`, compute available effective hours per track (accounting for overhead, availability windows, and already-committed tasks from other deliveries).

5. **Schedule simulation:** Walk the topological order, assigning tasks to available capacity slots. Respect track assignments, dependency ordering, and WIP limits.

6. **Constraint validation:**
   - Total required hours vs. budget hours
   - Projected completion date vs. target date
   - Per-track utilization vs. capacity
   - Critical path duration vs. calendar duration

7. **Report generation:**

```
╔══════════════════════════════════════════════╗
║         Delivery Feasibility: MVP            ║
╠══════════════════════════════════════════════╣
║ Status:           FEASIBLE (with risks)      ║
║ Target date:      2026-06-01                 ║
║ Projected date:   2026-05-22                 ║
║ Buffer:           7 working days             ║
╠══════════════════════════════════════════════╣
║ HOURS BREAKDOWN                              ║
║ Required (PERT):  178h                       ║
║ Budget:           200h                       ║
║ Headroom:         22h (11%)                  ║
╠══════════════════════════════════════════════╣
║ CRITICAL PATH                                ║
║ PM-100 → PM-101 → PM-103 → PM-105           ║
║ Chain duration:   68h                        ║
╠══════════════════════════════════════════════╣
║ RISKS                                        ║
║ ⚠ Backend track at 87% utilization           ║
║ ⚠ PM-103 has low determinism (spike first?)  ║
╚══════════════════════════════════════════════╝
```

#### 11.2 What-If Scenarios

```bash
coop plan delivery MVP --without PM-104       # Scope reduction
coop plan delivery MVP --add-capacity 1       # Add 1 backend member
coop plan delivery MVP --target 2026-07-01    # Shift deadline
```

These produce comparative reports without modifying any files.

---

## Part III — Execution

### 12. Execution Layer

Execution bridges planning and implementation. Tasks optionally define runbooks — a sequence of steps that can be executed by humans, AI agents, or CI runners.

```yaml
# Inline in task file under execution:
execution:
  executor: ai                    # human | ai | ci | hybrid
  agent: claude-sonnet

  context:
    paths:
      - apps/travel/src/wishlist
      - packages/db/migrations
    files:
      - docs/api-spec.md
    tasks:
      - PM-100                    # Include completed task's artifacts as context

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

  artifacts:
    produces:
      - type: pr
        target: main
      - type: migration
        path: packages/db/migrations/
```

**Execution runs** are logged immutably:

```yaml
# .coop/runs/RUN-20260306-001.yml
id: RUN-20260306-001
task: PM-101
executor: claude-sonnet
status: completed                 # pending | running | completed | failed | canceled
started: 2026-03-06T14:00:00Z
completed: 2026-03-06T14:23:00Z

steps:
  - step: scaffold
    status: completed
    duration_seconds: 180
    output_summary: "Created 4 files"
  - step: migrate
    status: completed
    duration_seconds: 12
  - step: test
    status: completed
    duration_seconds: 45
    output_summary: "18 tests passed, 92% coverage"
  - step: review
    status: completed
    reviewer: prashant
    notes: "Approved with minor style nits"

resources_consumed:
  ai_tokens: 18400
  compute_minutes: 4
```

---

### 13. AI Agent Architecture

AI agents in COOP are not generic assistants. They are scoped executors with explicit contracts.

#### 13.1 Agent Contract

Every AI execution is governed by a contract:

```yaml
agent_contract:
  task_id: PM-101
  goal: "Implement wishlist storage with CRUD operations"

  permissions:
    read_paths: [apps/travel/, packages/db/]
    write_paths: [apps/travel/src/wishlist/, packages/db/migrations/]
    run_commands: [pnpm install, pnpm test, pnpm db:migrate]
    forbidden: [rm -rf, git push, deploy, env variable access]

  constraints:
    max_tokens: 50000
    max_duration_minutes: 30
    max_file_changes: 20
    require_tests: true

  context_injection:
    - acceptance_criteria from task
    - related task artifacts (PM-100)
    - repository conventions from .coop/templates/
    - track-specific guidelines

  output_requirements:
    - All changes on a feature branch
    - PR description with acceptance criteria mapping
    - Test coverage report
```

#### 13.2 Sandboxing

AI agents execute inside a sandboxed environment:

- **Filesystem:** Read/write restricted to declared paths. No access to `.env`, secrets, or `.coop/config.yml`.
- **Network:** Outbound requests only to declared endpoints (API providers, package registries).
- **Commands:** Only whitelisted commands can be executed. No shell expansion, no piping to undeclared commands.
- **Git:** Agents commit to feature branches only. Direct commits to `main` or protected branches are rejected.
- **Resource limits:** Token budget and wall-clock time are enforced. If an agent exceeds its budget, the run is paused and flagged for human review.

#### 13.3 Agent Routing

The routing system selects the appropriate agent based on task properties:

```
IF task.complexity IN [large, unknown] OR task.type == spike:
    route to claude-opus
ELSE IF task involves review:
    route to claude-sonnet with review prompt
ELSE:
    route to claude-sonnet with implementation prompt
```

This is configurable in `.coop/config.yml` under `ai.routing`.

---

### 14. Event System and Hooks

COOP emits events on state changes. Hooks allow external integrations without coupling.

**Core events:**

| Event | Trigger |
|---|---|
| `task.created` | New task file added |
| `task.transitioned` | Task status changed |
| `task.assigned` | Assignee changed |
| `delivery.committed` | Delivery moved to committed |
| `delivery.at_risk` | Planning engine detects schedule risk |
| `run.started` | Execution run begins |
| `run.completed` | Execution run finishes |
| `run.failed` | Execution run fails |
| `graph.cycle_detected` | Invalid dependency added |

**Hook configuration:**

```yaml
# .coop/hooks/on-task-transition.sh
#!/bin/bash
# Receives event data via stdin as JSON
# {
#   "event": "task.transitioned",
#   "task_id": "PM-101",
#   "from": "in_progress",
#   "to": "in_review",
#   "timestamp": "2026-03-06T14:23:00Z"
# }

EVENT=$(cat)
STATUS=$(echo "$EVENT" | jq -r '.to')

if [ "$STATUS" = "in_review" ]; then
  # Notify Slack, create PR review request, etc.
  echo "Task ready for review"
fi
```

Hooks execute synchronously by default. For async execution (e.g., Slack notifications), the hook should delegate to a background process.

---

## Part IV — Concurrency and Collaboration

### 15. Git Concurrency Model

This is the most critical architectural gap in v1.1. When multiple developers modify `.coop/` state concurrently, conflicts are inevitable. COOP needs a deterministic merge strategy.

#### 15.1 Conflict Categories

**Category A — Disjoint modifications (auto-mergeable):** Developer A modifies `PM-101.md`, Developer B modifies `PM-102.md`. Standard Git merge handles this.

**Category B — Same-file field conflicts:** Developer A changes `PM-101` status to `in_progress`, Developer B changes `PM-101` priority to `p0`. These touch the same file but different fields.

**Category C — Semantic conflicts:** Developer A marks `PM-100` as `done`, Developer B adds `PM-100` to `PM-105`'s `depends_on`. No file conflict, but the semantic implication (should PM-105 be blocked?) requires resolution.

#### 15.2 Merge Strategy

COOP provides a custom Git merge driver registered in `.gitattributes`:

```
.coop/tasks/*.md merge=coop-task
.coop/deliveries/*.yml merge=coop-delivery
```

The merge driver:

1. Parses both versions into structured data (YAML frontmatter + Markdown body).
2. Merges field-by-field. For most fields, last-writer-wins with a timestamp comparison on the `updated` field.
3. For `status` fields, applies the state machine — if both sides have valid transitions from the common ancestor's state, the "more progressed" state wins (e.g., `in_review` wins over `in_progress`).
4. For `depends_on`, takes the union.
5. For body text (Markdown content below frontmatter), falls back to standard Git three-way merge.
6. If automatic resolution fails, marks the conflict for manual resolution but preserves both versions in a structured format.

#### 15.3 Post-Merge Validation

After any merge, `coop graph validate` runs automatically (via a post-merge Git hook) to detect semantic conflicts:

- Cycles introduced by merged dependency changes
- Status inconsistencies (task marked `done` but has pending dependencies)
- Scope conflicts (task added to two deliveries that exceed capacity)

Validation failures produce warnings, not errors. The merge succeeds, but `coop status` will show unresolved warnings until addressed.

---

### 16. Branching Conventions

COOP recommends (but does not enforce) a branching model for `.coop/` state:

- **Planning changes** (new tasks, scope changes, priority adjustments) happen on `main` or a `coop/planning` branch. These are merged frequently.
- **Execution changes** (status transitions, run logs) happen on the task's feature branch and are merged with the code PR.
- **Structural changes** (schema migrations, config changes) happen on a dedicated branch with review.

This is advisory. COOP works with any Git workflow.

---

## Part V — Scale and Performance

### 17. Indexing Strategy

For repositories with thousands of tasks, reading every `.md` file on every command is too slow. COOP maintains a local index.

**Index structure** (`.coop/.index/`):

- `graph.json` — Full adjacency list with computed properties (critical path, slack, topological order).
- `tasks.json` — Denormalized task metadata (id, status, track, priority, estimate) without full body text.
- `search.idx` — Full-text search index built with a lightweight engine (e.g., FlexSearch or MiniSearch embedded in the CLI).
- `capacity.json` — Snapshot of current capacity allocation.

**Index lifecycle:**

- **Rebuild:** `coop index rebuild` — Full reindex from source files. Required after schema migrations.
- **Incremental update:** On every `coop` command, check file mtimes against the index. Reindex only changed files.
- **Staleness detection:** If the index `computed_at` timestamp is older than the most recent commit touching `.coop/`, warn and offer to rebuild.

**Performance targets:**

| Repository Size | Command Latency Target |
|---|---|
| < 100 tasks | < 50ms (no index needed) |
| 100–1,000 tasks | < 200ms (with index) |
| 1,000–10,000 tasks | < 500ms (with index) |
| > 10,000 tasks | < 1s (with index + pagination) |

---

### 18. Schema Versioning and Migration

As COOP evolves, the task and delivery schemas will change. Every repository needs a migration path.

**Version tracking:** `.coop/schema-version` contains a single integer:

```
2
```

**Migration mechanism:**

```bash
coop migrate                       # Migrate to latest schema
coop migrate --to 3                # Migrate to specific version
coop migrate --dry-run             # Preview changes without writing
```

Each migration is a deterministic transformation defined in the CLI codebase:

```
v1 → v2: Add estimate.optimistic/expected/pessimistic fields.
          Convert single-value estimate to expected, compute others.
v2 → v3: Rename "capacity_profile" to "capacity_profiles" (array).
          Wrap single values in array.
```

Migrations are forward-only. Downgrading requires reverting the Git commit.

**Compatibility policy:** The CLI supports reading schemas within 2 major versions. Attempting to read a schema more than 2 versions old produces an error with migration instructions.

---

## Part VI — Enterprise and Extensibility

### 19. Plugin System

Plugins extend COOP without modifying core behavior. They are declared, not imperative.

```yaml
# .coop/plugins/slack-notify.yml
id: slack-notify
name: "Slack Notifications"
version: 1.0.0

triggers:
  - event: task.transitioned
    filter:
      to: [in_review, done]
    action:
      type: webhook
      url: ${SLACK_WEBHOOK_URL}
      template: |
        Task *{{ task.id }}* moved to *{{ event.to }}*
        {{ task.title }}

  - event: delivery.at_risk
    action:
      type: webhook
      url: ${SLACK_WEBHOOK_URL}
      template: |
        ⚠️ Delivery *{{ delivery.name }}* is at risk
        Projected: {{ delivery.projected_date }}
        Target: {{ delivery.target_date }}

secrets:
  - SLACK_WEBHOOK_URL             # Resolved from environment
```

**Plugin types:**

- **Webhook plugins** — Send HTTP requests on events.
- **Transform plugins** — Modify derived views (e.g., custom Kanban column mapping).
- **CLI plugins** — Add new CLI commands (registered as subcommands under `coop ext`).

**Plugin isolation:** Plugins cannot modify `.coop/` files directly. They receive event data and can trigger external actions. If a plugin needs to modify state, it must do so through the CLI (e.g., `coop transition task PM-101 done`).

---

### 20. Authorization Model

For enterprise use, COOP supports role-based access control at the file level using a combination of Git branch protection and COOP-specific policies.

```yaml
# .coop/config.yml (authorization section)
authorization:
  enabled: true

  roles:
    admin:
      permissions: [all]
    lead:
      permissions: [create_task, transition_task, create_delivery, plan_delivery, assign_task]
    contributor:
      permissions: [transition_own_task, comment]
    viewer:
      permissions: [read]

  assignments:
    prashant: admin
    neha: lead
    arun: contributor

  policies:
    - action: delete_task
      requires: admin
    - action: commit_delivery
      requires: [admin, lead]
    - action: override_blocked
      requires: [admin, lead]
```

**Enforcement:** Authorization is enforced by the CLI and by pre-commit hooks. It is advisory, not cryptographic — anyone with Git write access can technically modify files. For hard enforcement, use Git server-side hooks or branch protection rules.

---

### 21. Enterprise Metadata Overlay

For organizations using formal project management frameworks, COOP supports optional structured metadata that does not affect core behavior.

```yaml
# Added to any task or delivery file:
enterprise:
  pmi:
    wbs_code: "1.2.3"
    earned_value:
      planned_value: 5000
      actual_cost: 4200
  governance:
    owner: prashant
    reviewer: neha
    approval_required: true
    compliance_tags: [soc2, gdpr]
  risk:
    level: medium
    probability: 0.3
    impact_hours: 40
    mitigation: "Rollback migration if schema change fails"
    contingency: "Manual data repair script"
```

This metadata is ignored by the core planning engine. It is consumed by derived views (compliance reports, earned value dashboards) and enterprise plugins.

---

## Part VII — Derived Views

### 22. View Projections

All views are computed from the task graph. None are stored as primary data.

**Available projections:**

| View | Command | Source Data |
|---|---|---|
| Kanban board | `coop view kanban` | Task statuses, tracks |
| Timeline / Gantt | `coop view timeline --delivery MVP` | Estimates, dependencies, capacity |
| Dependency graph | `coop graph show` | Task DAG |
| Burn-down chart | `coop view burndown --delivery MVP` | Task completion over time |
| Capacity heatmap | `coop view capacity` | Resource profiles, task assignments |
| Feasibility report | `coop plan delivery MVP` | All of the above |
| Velocity trend | `coop view velocity` | Historical run data |
| Risk matrix | `coop view risks --delivery MVP` | Risk metadata, schedule slack |

**Output formats:**

```bash
coop view kanban --format terminal    # ASCII in terminal
coop view kanban --format json        # Machine-readable
coop view kanban --format html        # Standalone HTML page
coop view timeline --format svg       # Vector graphic
```

---

## Part VIII — CLI Specification

### 23. Command Reference

```
coop init                              Initialize .coop/ in current repo
coop status                            Overview: tasks by status, delivery health

coop create idea                       Interactive idea creation
coop create task                       Interactive task creation
coop create task --from IDEA-001       Create task(s) from idea
coop create track <name>               Create new track
coop create delivery <name>            Create new delivery

coop list tasks                        List all tasks (filterable)
coop list tasks --status todo --track backend
coop list ideas --status captured
coop list deliveries

coop show task PM-101                  Show task details
coop show delivery MVP                 Show delivery details with feasibility

coop transition task PM-101 <status>   Transition task status
coop assign task PM-101 --to prashant  Assign task

coop graph show                        Render task DAG
coop graph validate                    Check graph invariants
coop graph next                        Show executable tasks
coop graph critical-path MVP           Show critical path

coop plan delivery MVP                 Run feasibility analysis
coop plan delivery MVP --what-if ...   Scenario analysis

coop run task PM-101                   Execute task runbook
coop run task PM-101 --step test       Execute specific step

coop view kanban                       Kanban board
coop view timeline --delivery MVP      Timeline projection
coop view burndown --delivery MVP      Burn-down chart
coop view capacity                     Capacity utilization

coop index rebuild                     Rebuild local index
coop migrate                           Run schema migrations
coop migrate --dry-run                 Preview migration

coop ext <plugin-command>              Plugin-provided commands
```

---

## Part IX — Implementation Roadmap

### 24. Phased Implementation

This roadmap is designed so that each phase produces a usable, shippable product. No phase depends on unreleased future work.

---

**Phase 1 — Core (Weeks 1–6): "It works on my machine"**

Goal: A solo developer can manage tasks via CLI and files.

Deliver:

- `coop init` — scaffold `.coop/` directory
- `coop create idea` / `coop create task` — interactive creation with templates
- `coop list` / `coop show` — read operations
- `coop transition` — state machine enforcement
- `coop graph validate` — cycle detection, referential integrity
- `coop graph show` — terminal ASCII rendering of DAG
- `coop graph next` — show actionable tasks
- Schema version tracking (v1)
- Pre-commit hook for graph validation

Tech stack: TypeScript, published as `@heypkv/coop` on npm. Zero runtime dependencies beyond Node.js standard library and a YAML parser.

Exit criteria: A developer can run `npx @heypkv/coop init` in any Git repo and start managing tasks.

---

**Phase 2 — Planning (Weeks 7–12): "When can we ship?"**

Goal: Delivery planning with feasibility analysis.

Deliver:

- Tracks with WIP limits
- Resource profiles (human only, static capacity)
- Delivery creation and scope binding
- Three-point estimation support
- Critical path computation
- `coop plan delivery` — feasibility report
- `coop view kanban` — terminal kanban
- `coop view timeline` — terminal timeline
- Schema migration framework (v1 → v2)

Exit criteria: A team lead can define a delivery, run `coop plan delivery MVP`, and get a feasibility report.

---

**Phase 3 — Collaboration (Weeks 13–18): "We can work together"**

Goal: Multiple developers can work on the same repo without conflicts.

Deliver:

- Custom Git merge driver for `.coop/` files
- Post-merge validation hook
- Authorization model (role-based, CLI-enforced)
- Event system and hook framework
- Plugin system (webhook plugins)
- `coop assign` — task assignment
- `coop status` — dashboard overview
- Incremental indexing for performance
- Schema migration v2 → v3

Exit criteria: A team of 3–5 developers can use COOP concurrently on the same repository with automatic conflict resolution.

---

**Phase 4 — AI Execution (Weeks 19–26): "The agents are working"**

Goal: AI agents can execute tasks with appropriate guardrails.

Deliver:

- Agent contract specification
- Sandboxed execution environment
- Agent routing (by complexity, type)
- `coop run task` — execute runbooks
- Run logging and audit trail
- AI resource tracking (token budgets)
- AI-assisted task decomposition (`coop create task --from IDEA-001 --ai`)
- Dynamic capacity model (AI + human combined)

Exit criteria: An AI agent can pick up a task, generate code on a feature branch, run tests, and produce a PR — all tracked in `.coop/runs/`.

---

**Phase 5 — Intelligence (Weeks 27–34): "COOP thinks ahead"**

Goal: Proactive planning intelligence and rich visualizations.

Deliver:

- What-if scenario analysis
- Velocity tracking and trend analysis
- `delivery.at_risk` detection and alerting
- Burn-down and capacity heatmap views
- HTML/SVG output formats for all views
- `coop-ui` — local web dashboard (read-only)
- Enterprise metadata overlay (PMI, PRINCE2)
- CLI plugin system (custom commands)

Exit criteria: A project manager can open a local dashboard, see delivery health across multiple deliveries, and receive proactive risk alerts.

---

**Phase 6 — Platform (Weeks 35–44): "COOP as infrastructure"**

Goal: COOP becomes a platform that other tools integrate with.

Deliver:

- `coop-mcp` — Model Context Protocol server for AI tool integration
- `coop-runner` — Standalone execution daemon
- GitHub/GitLab integration plugins (PR automation, issue sync)
- Slack/Teams notification plugins
- API server for external integrations (read-only REST)
- Multi-repository support (cross-repo dependencies)
- Schema migration automation in CI

Exit criteria: COOP integrates bidirectionally with GitHub and Slack. External tools can query COOP state via API. AI coding tools can discover and execute tasks via MCP.

---

### 25. Technical Stack Recommendation

| Component | Technology | Rationale |
|---|---|---|
| CLI runtime | Node.js + TypeScript | npm ecosystem, matches target audience |
| Package distribution | npm (`@heypkv/coop`) | Standard for JS/TS tooling |
| YAML parsing | `yaml` (npm) | Full YAML 1.2 spec, preserves comments |
| DAG computation | Custom (topological sort, critical path) | No dependency needed for graph algorithms |
| Terminal rendering | `ink` or `chalk` + custom | Rich terminal UI without heavy frameworks |
| Local index | SQLite via `better-sqlite3` | Embedded, zero-config, fast reads |
| Web dashboard | React + Vite | Lightweight, static build |
| MCP server | TypeScript | Matches CLI codebase |
| Test framework | Vitest | Fast, TypeScript-native |

---

### 26. Package Architecture

```
@heypkv/coop (monorepo)
├── packages/
│   ├── core/                    # Data model, state machine, graph algorithms
│   │   ├── src/
│   │   │   ├── models/          # Task, Idea, Delivery, Resource types
│   │   │   ├── graph/           # DAG operations, critical path, validation
│   │   │   ├── state/           # State machine, transition rules
│   │   │   ├── planning/        # Feasibility engine, scheduling
│   │   │   └── index/           # Indexing, search, caching
│   │   └── package.json
│   │
│   ├── cli/                     # CLI interface (depends on core)
│   │   ├── src/
│   │   │   ├── commands/        # One file per command group
│   │   │   ├── formatters/      # Terminal, JSON, HTML, SVG output
│   │   │   ├── hooks/           # Git hook scripts
│   │   │   └── merge-driver/    # Custom merge driver
│   │   └── package.json
│   │
│   ├── ai/                      # Agent runtime (depends on core)
│   │   ├── src/
│   │   │   ├── contracts/       # Agent contract builder
│   │   │   ├── sandbox/         # Execution sandboxing
│   │   │   ├── routing/         # Agent selection logic
│   │   │   └── providers/       # Anthropic, OpenAI adapters
│   │   └── package.json
│   │
│   ├── ui/                      # Web dashboard (depends on core)
│   │   └── package.json
│   │
│   └── mcp/                     # MCP server (depends on core)
│       └── package.json
│
├── pnpm-workspace.yaml
└── package.json
```

**Dependency rule:** `core` depends on nothing. Everything else depends on `core`. No circular dependencies between packages. The CLI imports `core` but `core` never imports `cli`.

---

## Appendix A: Decision Records

All significant architectural decisions should be recorded in `.coop/decisions/` using a lightweight ADR format:

```markdown
# ADR-001: Use YAML frontmatter in Markdown for task files

## Status
Accepted

## Context
Tasks need structured metadata (status, priority, estimates) and
free-form content (context, technical notes). Pure YAML loses
readability for long-form text. Pure Markdown loses parseability.

## Decision
Use Markdown files with YAML frontmatter (delimited by ---).
Structured fields live in frontmatter. Free-form content lives
in the Markdown body.

## Consequences
- Task files are human-readable and editable in any text editor
- Parsing requires a YAML+Markdown parser, not just YAML
- Frontmatter must be kept in sync with any index
```

---

## Appendix B: Glossary

| Term | Definition |
|---|---|
| Task | Atomic, deterministic unit of work with defined acceptance criteria |
| Task Graph | Directed Acyclic Graph of tasks connected by dependency edges |
| Track | Parallel execution lane (e.g., backend, frontend) with capacity constraints |
| Delivery | A shipping goal binding scope, deadline, budget, and capacity |
| Resource Profile | Declaration of available execution capacity (human, AI, or compute) |
| Runbook | A sequence of executable steps attached to a task |
| Run | A logged instance of executing a task's runbook |
| Critical Path | The longest dependency chain determining minimum delivery time |
| Slack | Time a task can be delayed without delaying the overall delivery |
| PERT Estimate | Weighted average: (optimistic + 4 × expected + pessimistic) / 6 |
| WIP Limit | Maximum concurrent in-progress tasks per track |
| Projection | A derived view computed from the task graph (kanban, timeline, etc.) |

---

**END OF DOCUMENT**
