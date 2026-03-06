# COOP — Agent Execution Plan

**Version:** 1.0
**Date:** 2026-03-06
**Purpose:** Sequential prompt plan for building COOP with AI coding agents
**Prerequisites:** Three spec documents in the repository root:
- `docs/coop_architecture_v2.md` — Architecture Specification
- `docs/coop_task_schema_v2.md` — Task Schema Specification
- `docs/coop_scheduler_spec_v2.md` — Scheduling Engine Specification

---

## How to Use This Document

Each numbered section below is a **self-contained prompt** you feed to a coding agent (Claude Code, Codex, Cursor, etc.). Execute them in order. Each prompt:

1. States the **goal** clearly
2. References the **spec sections** the agent must read
3. Defines the **deliverables** (files to create/modify)
4. Specifies the **exit criteria** (how you verify it worked)
5. Lists **dependencies** on prior prompts

**Conventions used in prompts:**

- `[SPEC: Architecture v2.0 §7]` means "read Section 7 of coop_architecture_v2.md"
- `[SPEC: Schema v2.0 §14]` means "read Section 14 of coop_task_schema_v2.md"
- `[SPEC: Scheduler v2.0 §3]` means "read Section 3 of coop_scheduler_spec_v2.md"
- Each prompt assumes the agent has access to the full repository
- Prompts marked with `🧪` include test requirements — don't skip these

**Estimated total execution:** 42–50 agent sessions across 6 phases.

---

---

# PHASE 0 — Project Bootstrap

**Goal:** Set up the monorepo, tooling, and project skeleton. No business logic yet.

---

## Prompt 0.1 — Monorepo Scaffold

```
You are building @kitsy/coop, a Git-native AI-powered engineering
orchestration system. Read docs/coop_architecture_v2.md, Sections 25
and 26 for the tech stack and package architecture.

Set up a pnpm monorepo with the following structure:

@kitsy/coop (root)
├── packages/
│   ├── core/          # Data model, graph, state machine, planning
│   ├── cli/           # CLI interface (depends on core)
│   ├── ai/            # Agent runtime (depends on core)
│   ├── ui/            # Web dashboard (depends on core) — empty for now
│   └── mcp/           # MCP server (depends on core) — empty for now
├── docs/              # Spec documents (already present)
├── pnpm-workspace.yaml
├── package.json
├── tsconfig.base.json
└── .gitignore

Requirements:
- TypeScript 5.x with strict mode
- pnpm workspaces
- Vitest for testing (configured at root, runs across packages)
- tsup for building each package
- ESLint with @typescript-eslint
- Each package has its own package.json, tsconfig.json (extends base)
- packages/core has zero external dependencies except "yaml" (npm)
- packages/cli depends on packages/core, "chalk", "commander"
- packages/ai and packages/mcp and packages/ui are empty shells
  with just package.json and a placeholder index.ts

Do NOT add any business logic. This is pure scaffolding.

Exit criteria:
- pnpm install succeeds
- pnpm build succeeds (all packages)
- pnpm test succeeds (runs vitest, 0 tests is OK)
- pnpm lint succeeds
- packages/cli can import from packages/core
```

---

## Prompt 0.2 — Spec Documents and README

```
In the @kitsy/coop monorepo, create:

1. Copy the three spec documents into docs/ if not already there:
   - docs/coop_architecture_v2.md
   - docs/coop_task_schema_v2.md
   - docs/coop_scheduler_spec_v2.md

2. Create a root README.md that explains:
   - What COOP is (one paragraph)
   - The monorepo structure
   - How to install and build (pnpm install && pnpm build)
   - How to run tests (pnpm test)
   - Link to docs/ for specifications

3. Create a CONTRIBUTING.md with:
   - Package dependency rules (core depends on nothing, everything
     else depends on core, no circular deps)
   - Branch naming conventions
   - How to add a new package

Keep both files concise. No filler content.
```

---

---

# PHASE 1 — Core Data Model and Graph (Weeks 1–6)

**Goal:** A solo developer can manage tasks via CLI and files.

---

## Prompt 1.1 — Task Type Definitions 🧪

```
Read docs/coop_task_schema_v2.md, Section 14 (TypeScript Type
Definition) in its entirety. This is your implementation target.

In packages/core/src/models/, create:

1. task.ts — Export all types exactly as specified in Schema v2.0 §14:
   TaskCore, TaskPlanning, TaskEstimate, TaskResources, TaskEstimation,
   RunbookStep, ExecutionPermissions, ExecutionConstraints,
   TaskExecution, TaskGovernance, and the combined Task type.
   Also export TaskComputed for computed/index fields.

2. idea.ts — Export an Idea type based on Architecture v2.0 §4:
   id, title, created, author, status (captured|exploring|promoted|
   parked|rejected), tags, source, linked_tasks.

3. delivery.ts — Export a Delivery type based on Architecture v2.0 §10:
   id, name, status (planning|committed|in_progress|delivered|canceled),
   target_date, started_date, delivered_date, budget, capacity_profiles,
   scope (include/exclude arrays), risks, governance.

4. resource.ts — Export ResourceProfile types based on
   Architecture v2.0 §9:
   HumanResource, AIResource, ComputeResource, with the
   effective capacity fields.

5. track.ts — Export a Track type based on Architecture v2.0 §8:
   id, name, capacity_profiles, constraints (max_concurrent_tasks,
   allowed_types), dependencies (upstream, downstream).

6. config.ts — Export a CoopConfig type based on
   Architecture v2.0 §3.

7. index.ts — Re-export everything from a single entry point.

Also create packages/core/src/models/enums.ts with all enum constants
as TypeScript const objects (not TS enums — use string literal unions
in types, const objects for runtime validation):
- TaskType, TaskStatus, TaskPriority, TaskComplexity, TaskDeterminism
- IdeaStatus, DeliveryStatus, ExecutorType, RunbookAction, ArtifactType
- RiskLevel

Write tests in packages/core/src/models/__tests__/task.test.ts:
- Verify a minimal Layer A task object satisfies the TaskCore type
- Verify a full 5-layer task object satisfies the Task type
- Verify enum const objects contain all expected values

Exit criteria: pnpm build succeeds, pnpm test passes all model tests.
```

---

## Prompt 1.2 — YAML Frontmatter Parser 🧪

```
Read docs/coop_task_schema_v2.md, Section 3 (File Format).

In packages/core/src/parser/, create:

1. frontmatter.ts — A parser that:
   - Takes a file path or string content
   - Splits YAML frontmatter (between --- delimiters) from Markdown body
   - Parses YAML using the "yaml" package
   - Returns { frontmatter: Record<string, unknown>, body: string }
   - Preserves unknown fields (forward compatibility requirement
     from Schema v2.0 §2, constraint 4)

2. task-parser.ts — A typed parser that:
   - Uses frontmatter.ts to parse a .md file
   - Validates and casts to the Task type
   - Returns { task: Task, body: string, raw: Record<string, unknown> }
   - The raw field preserves all original keys including unknown ones

3. task-writer.ts — A writer that:
   - Takes a Task object and optional body string
   - Serializes to YAML frontmatter + Markdown body
   - Preserves field ordering: Layer A fields first, then B, C, D, E
   - Preserves unknown fields from the raw object
   - Writes to disk or returns string

4. Repeat for idea-parser.ts, delivery-parser.ts (simpler versions
   of the same pattern). Track and resource files are pure YAML
   (no Markdown body), so create yaml-parser.ts for those.

Write tests in packages/core/src/parser/__tests__/:
- Parse a minimal task (Layer A only), verify all fields
- Parse a full task (all layers), verify all fields
- Round-trip: parse → write → parse, verify equality
- Unknown fields survive round-trip
- Malformed frontmatter (missing ---, invalid YAML) throws clear errors
- Test with the exact example from Schema v2.0 §15 and §16

Exit criteria: All parser tests pass. Round-trip preserves data.
```

---

## Prompt 1.3 — Task Validator 🧪

```
Read docs/coop_task_schema_v2.md, Section 12 (Validation Rules)
in its entirety. Implement all four validation levels.

In packages/core/src/validator/, create:

1. structural.ts — Section 12.1 rules:
   - Required fields exist and are non-empty
   - id matches ^[A-Z]+-\d+$ pattern
   - id matches filename
   - type and status are valid enum values
   - created and updated are valid ISO dates
   - Return: array of ValidationError objects { level: 'error'|'warning',
     field: string, message: string, rule: string }

2. referential.ts — Section 12.2 rules:
   - id uniqueness (takes a Set of existing IDs)
   - depends_on references valid tasks (takes a Set of existing IDs)
   - No cycles (takes full dependency map — delegates to graph module)
   - track, delivery, assignee reference checks (warnings, not errors)

3. semantic.ts — Section 12.3 rules:
   - estimate is all-three-or-none
   - optimistic <= expected <= pessimistic
   - numeric resources are non-negative
   - status=done with pending deps (warning)
   - complexity=unknown without linked spike (warning)

4. transition.ts — Section 12.4 rules:
   - Implement the valid transitions table from Schema v2.0 §5
   - validate_transition(from_status, to_status) → boolean
   - If governance.approval_required, validate reviewer identity

5. index.ts — validate(task, context) function that runs all
   applicable validators and returns combined results.
   Context includes: { existingIds, dependencyMap, tracks, deliveries }

Write tests for EVERY rule listed in Schema v2.0 §12.
Each rule should have at least one positive and one negative test case.
The transition validator needs tests for every valid transition
AND every invalid transition.

Exit criteria: Full test coverage of all validation rules.
```

---

## Prompt 1.4 — Task State Machine 🧪

```
Read docs/coop_architecture_v2.md, Section 6 (Task State Machine)
and docs/coop_task_schema_v2.md, Section 5 (status field + valid
transitions table).

In packages/core/src/state/, create:

1. machine.ts — A state machine implementation:
   - Define all valid transitions as a map:
     Map<TaskStatus, Set<TaskStatus>>
   - transition(task, targetStatus, context?) → TransitionResult
     where TransitionResult = { success: boolean, task: Task,
     error?: string }
   - On success, returns new task with updated status and updated date
   - On failure, returns error message listing valid transitions
   - The context parameter carries reviewer identity for
     governance-gated transitions

2. auto-transitions.ts — Automated status corrections:
   - check_blocked(task, dependencyStatuses) → should task be blocked?
   - check_unblocked(task, dependencyStatuses) → should task move
     to todo?
   - These emit task.transitioned events (for now, just return the
     event object; the event system comes in Phase 3)

3. Export a TaskStateMachine class or set of pure functions.
   Prefer pure functions — they're easier to test and compose.

Write thorough tests:
- Every valid transition succeeds
- Every invalid transition fails with correct error
- Automated blocked/unblocked transitions trigger correctly
- Governance-gated transition (approval_required) rejects
  unauthorized reviewers
- Edge cases: canceled → todo (reopen), blocked auto-detection

Exit criteria: 100% branch coverage on state machine logic.
```

---

## Prompt 1.5 — DAG and Graph Operations 🧪

```
Read docs/coop_architecture_v2.md, Section 7 (Task Graph / DAG) and
docs/coop_scheduler_spec_v2.md, Section 3 (Stage 1–2) and the
TaskGraph interface definition.

In packages/core/src/graph/, create:

1. dag.ts — Core DAG operations:
   - build_graph(tasks: Task[]) → TaskGraph
     Build forward map (task → dependencies) and reverse map
     (task → tasks it blocks) from the depends_on fields
   - topological_sort(graph) → string[]
     Kahn's algorithm (BFS). If sort doesn't include all nodes,
     a cycle exists — throw with the cycle path.
   - detect_cycle(graph) → string[] | null
     Return the cycle path if one exists, null otherwise.
   - transitive_dependencies(graph, taskId) → Set<string>
     All tasks this task transitively depends on.
   - transitive_dependents(graph, taskId) → Set<string>
     All tasks transitively blocked by this task.

2. validator.ts — Graph invariant checks
   (Architecture v2.0 §7 — four invariants):
   - Acyclicity
   - Referential integrity
   - Terminal convergence (at least one leaf per connected component)
   - Status consistency (done tasks must have done dependencies)
   - validate_graph(graph) → ValidationResult[]

3. loader.ts — Graph construction from filesystem:
   - load_graph(coopDir: string) → TaskGraph
   - Reads all .md files from .coop/tasks/
   - Parses each with task-parser
   - Builds graph with build_graph
   - Also loads tracks, resources, deliveries
   - Returns complete TaskGraph structure

4. subgraph.ts — Graph extraction:
   - extract_subgraph(graph, taskIds: string[]) → TaskGraph
     Extract only the specified tasks and their internal edges.
     Used for delivery-scoped analysis.
   - find_external_dependencies(subgraph, fullGraph) → string[]
     Find tasks outside the subgraph that subgraph tasks depend on.

Write extensive tests:
- Empty graph
- Linear chain (A→B→C): verify topological order
- Diamond (A→B, A→C, B→D, C→D): verify valid ordering
- Cycle detection (A→B→C→A): verify detection and path reporting
- 100-node random DAG: verify topological sort is valid
- Subgraph extraction preserves internal edges, identifies external deps
- Loader integration test with fixture .coop/ directory

Create a test fixtures directory: packages/core/src/__fixtures__/
with a sample .coop/ directory containing 10+ tasks with various
dependency patterns.

Exit criteria: All graph tests pass. Cycle detection is reliable.
Loader reads from fixture directory successfully.
```

---

## Prompt 1.6 — Readiness Engine 🧪

```
Read docs/coop_scheduler_spec_v2.md, Section 3 (Stage 3: Readiness)
including the compute_readiness pseudocode.

In packages/core/src/planning/, create:

1. readiness.ts — Implement exactly the readiness algorithm from
   Scheduler v2.0 §3, Stage 3:
   - compute_readiness(task, graph) → ReadinessState
     where ReadinessState = 'ready' | 'blocked' | 'in_progress' |
     'waiting_review' | 'done'
   - compute_all_readiness(graph) → Map<string, ReadinessState>
   - partition_by_readiness(graph) → {
       ready: Task[],
       blocked: Task[],
       in_progress: Task[],
       waiting_review: Task[],
       done: Task[]
     }
   - Also implement automatic status correction:
     If task.status is 'blocked' but all deps are done → emit
     correction to 'todo'.
     If task.status is 'todo' but has unresolved deps → treat as
     blocked and emit warning.

Write tests:
- Task with no dependencies → ready
- Task with all deps done → ready
- Task with one dep not done → blocked
- Task with dep canceled → ready (canceled counts as resolved)
- Task in_progress → in_progress regardless of deps
- Task in_review → waiting_review
- Task done → done
- Auto-correction: blocked task with all deps done → corrects to todo
- Auto-correction: todo task with unresolved dep → treated as blocked

Exit criteria: All readiness tests pass.
```

---

## Prompt 1.7 — CLI Skeleton and Init Command

```
Read docs/coop_architecture_v2.md, Section 23 (Command Reference)
and Section 2 (Repository Layout).

In packages/cli/src/, create:

1. index.ts — Main CLI entry point using Commander.js:
   - Program name: "coop"
   - Version from package.json
   - Register command groups: create, list, show, transition,
     graph, plan, run, view, assign, index, migrate, status, ext
   - For now, only implement the commands below. Others should
     print "Not yet implemented — coming in Phase N" with the
     correct phase number.

2. commands/init.ts — "coop init"
   - Creates .coop/ directory structure per Architecture v2.0 §2
   - Creates config.yml with defaults from Architecture v2.0 §3
   - Creates schema-version file with "2"
   - Creates .coop/templates/task.md and .coop/templates/idea.md
     with the minimal and recommended field templates
   - Creates .gitignore entry for .coop/.index/
   - Prints success message with next steps

3. commands/create.ts — "coop create task" and "coop create idea"
   - Interactive prompts for required fields (use inquirer or
     commander's built-in prompts)
   - Auto-generates next ID by scanning existing files
   - Creates file in .coop/tasks/ or .coop/ideas/
   - Runs structural validation before writing
   - Prints created file path

4. commands/list.ts — "coop list tasks" and "coop list ideas"
   - Lists all tasks/ideas with id, title, status, priority, track
   - Supports --status, --track, --priority filters
   - Tabular terminal output using chalk

5. commands/show.ts — "coop show task PM-101"
   - Displays full task details in formatted terminal output
   - Shows computed fields if index exists (or "index not built")

6. commands/transition.ts — "coop transition task PM-101 in_progress"
   - Validates transition against state machine
   - Updates file on disk
   - Prints old → new status

7. commands/graph.ts (partial):
   - "coop graph validate" — runs all graph invariant checks
   - "coop graph next" — shows ready tasks (readiness engine)
   - "coop graph show" — ASCII DAG rendering in terminal
     (simple text representation, not a full graphviz render)

8. Add bin entry to packages/cli/package.json:
   "bin": { "coop": "./dist/index.js" }

Make sure "pnpm build" produces a working CLI and
"npx @kitsy/coop init" works in any directory.

Exit criteria:
- coop init creates correct directory structure
- coop create task → creates a valid task file interactively
- coop list tasks → shows all tasks
- coop show task PM-101 → shows task details
- coop transition task PM-101 in_progress → updates status
- coop graph validate → reports graph health
- coop graph next → shows ready tasks with readiness state
```

---

## Prompt 1.8 — Pre-Commit Hook and Schema Version

```
In packages/cli/src/hooks/, create:

1. pre-commit.ts — A Git pre-commit hook script that:
   - Detects changed files in .coop/tasks/
   - Runs structural validation on each changed task file
   - Runs graph cycle detection if any depends_on changed
   - Exits non-zero with clear error messages if validation fails
   - Exits zero if everything is clean

2. commands/init.ts (update) — Add hook installation to "coop init":
   - Writes the pre-commit hook to .git/hooks/pre-commit
   - Makes it executable
   - Prints confirmation

3. In packages/core/src/, create schema/version.ts:
   - read_schema_version(coopDir) → number
   - write_schema_version(coopDir, version)
   - CURRENT_SCHEMA_VERSION = 2

Exit criteria:
- After "coop init", modifying a task file with invalid data and
  attempting to commit is rejected by the pre-commit hook
- Schema version file reads and writes correctly
```

---

## Prompt 1.9 — Phase 1 Integration Test 🧪

```
Create an end-to-end integration test that exercises the full
Phase 1 workflow:

In packages/cli/src/__tests__/e2e/phase1.test.ts:

1. Create a temp directory
2. Run "coop init" → verify directory structure
3. Create 5 tasks with dependencies forming a diamond:
   T1 (no deps) → T2, T3 (depend on T1) → T4 (depends on T2, T3)
   → T5 (depends on T4)
4. Run "coop list tasks" → verify all 5 appear
5. Run "coop graph validate" → verify no errors
6. Run "coop graph next" → verify only T1 is ready
7. Run "coop transition task T1 in_progress" → success
8. Run "coop transition task T1 done" → should fail (must go
   through in_review)
9. Run "coop transition task T1 in_review" → success
10. Run "coop transition task T1 done" → success
11. Run "coop graph next" → verify T2 and T3 are now ready
12. Attempt to create a task with a cyclic dependency → verify rejection
13. Clean up temp directory

Exit criteria: Full e2e test passes. This validates that
Phase 1 is complete and usable.
```

---

---

# PHASE 2 — Planning Engine (Weeks 7–12)

**Goal:** Delivery planning with feasibility analysis.

---

## Prompt 2.1 — PERT Estimation Engine 🧪

```
Read docs/coop_task_schema_v2.md, Section 7 (estimate field) and
docs/coop_scheduler_spec_v2.md, Section 5.2 (task_effort_hours).

In packages/core/src/planning/, create:

1. estimation.ts:
   - pert_hours(estimate: TaskEstimate) → number
     Formula: (optimistic + 4 × expected + pessimistic) / 6
   - pert_stddev(estimate: TaskEstimate) → number
     Formula: (pessimistic - optimistic) / 6
   - task_effort_hours(task: Task) → number
     Priority: resources.human_hours → pert_hours → complexity fallback
     Fallback table from Schema v2.0 §7 complexity field:
     trivial=1, small=4, medium=12, large=32, unknown=throw error
   - effort_or_default(task: Task, config: CoopConfig) → number
     Same as above but uses config defaults for missing values

Write tests:
- PERT calculation: (4 + 4×6 + 12) / 6 = 6.33
- Standard deviation: (12 - 4) / 6 = 1.33
- Effort priority: human_hours wins over estimate wins over complexity
- Complexity fallback for each level
- Unknown complexity without estimate throws error
- Round-trip: values match expected precision

Exit criteria: All estimation tests pass.
```

---

## Prompt 2.2 — Resource and Capacity Model 🧪

```
Read docs/coop_architecture_v2.md, Section 9 (Resource Model) and
docs/coop_scheduler_spec_v2.md, Section 5 (Capacity Engine) including
the effective_weekly_hours and allocate pseudocode.

In packages/core/src/planning/, create:

1. capacity.ts:
   - effective_weekly_hours(profile, weekStart, weekEnd) → number
     Implement the formula from Scheduler v2.0 §5.1:
     gross hours - unavailability - meeting overhead - context switch
   - build_capacity_ledger(delivery, resources, today) → CapacityLedger
     Create per-track, per-week budget from today to target_date
   - allocate(ledger, task, startWeek) → AllocationResult
     Draw down capacity. Tasks can span multiple weeks.
     Return { success, start_week, end_week, duration_weeks }
   - check_wip(track, graph) → boolean
     Count in_progress + in_review tasks on track vs WIP limit
   - allocate_ai(ledger, task, day) → AllocationResult
     AI token budget allocation

Write tests:
- 3-person team, 40h/week, 15% meetings, 10% context switch
  → effective = 91.8 h/week
- Member with PTO: verify hours deducted for unavailability window
- Allocation: 6h task fits in 91.8h week → success
- Allocation: task spanning 2 weeks when first week is nearly full
- WIP limit: 6 in-progress tasks, limit 6 → returns false
- AI capacity: token allocation and exhaustion

Exit criteria: All capacity tests pass with correct math.
```

---

## Prompt 2.3 — Critical Path Method 🧪

```
Read docs/coop_scheduler_spec_v2.md, Section 7 (Critical Path Method)
including the full forward/backward pass pseudocode.

In packages/core/src/graph/, create:

1. critical-path.ts:
   - compute_critical_path(delivery, graph) → CriticalPathResult
     Implement the algorithm from Scheduler v2.0 §7.1:
     a. Extract subgraph for delivery scope
     b. Identify roots (no incoming edges) and leaves (no outgoing)
     c. Forward pass: compute ES (earliest start) and EF (earliest finish)
     d. Backward pass: compute LS (latest start) and LF (latest finish)
     e. Slack = LS - ES for each task
     f. Critical path = all tasks with slack == 0, sorted by ES
   - Return: {
       critical_path: string[],
       project_duration_hours: number,
       per_task: Array<{ id, ES, EF, LS, LF, slack, on_critical_path }>
     }

Handle edge cases:
- Single task delivery (it IS the critical path)
- Parallel chains of equal length (both are critical)
- Tasks with no estimate (use complexity fallback)

Write tests:
- Linear chain A(4h)→B(6h)→C(2h): critical path = [A,B,C], duration=12h
- Diamond: A(4h)→B(8h), A→C(3h), B→D(2h), C→D(2h):
  Critical path = A→B→D (14h), C has slack = 5h
- Parallel equal chains: both paths are critical
- Real-world: use fixture .coop/ with 10+ tasks
- All tasks have zero or positive slack
- Critical path duration <= sum of all task durations

Exit criteria: CPM algorithm passes all tests with correct slack values.
```

---

## Prompt 2.4 — Scoring Engine 🧪

```
Read docs/coop_scheduler_spec_v2.md, Sections 4.1 through 4.9
(all scoring components).

In packages/core/src/planning/, create:

1. scorer.ts:
   Implement each scoring component as a separate pure function:
   - priority_weight(task) → number
   - urgency_weight(task, deliveries, today) → number
   - dependency_unlock_weight(taskId, graph) → number
     Including transitive unlock bonus (Scheduler v2.0 §4.3)
   - critical_path_weight(taskId, cpmResult) → number
   - determinism_weight(task) → number
   - executor_fit_weight(task, targetExecutor?) → number
   - type_weight(task) → number
   - complexity_penalty(task) → number
   - risk_penalty(task) → number

   Then the composite function:
   - compute_score(task, graph, context) → number
     Sums all components. Context carries deliveries, CPM result,
     today's date, optional executor filter.

   All weights should be configurable via config.scheduling.weights
   with the defaults from Scheduler v2.0 §4.

Write tests for EACH component in isolation:
- p0 task → 100, p3 task → 25
- Delivery due in 3 days → 40, due in 20 days → 10
- Task unlocking 5 blocked tasks → 30
- Task on critical path → 35
- Bug type → +10 over feature
- Full composite: verify total is sum of all components

Also test edge cases:
- Task with no delivery (urgency = 0)
- Task with no risk field (penalty = 0)
- Task with no estimate or complexity (use defaults)

Exit criteria: All scoring tests pass. Score is deterministic
and explainable.
```

---

## Prompt 2.5 — Scheduler and Feasibility Engine 🧪

```
Read docs/coop_scheduler_spec_v2.md, Sections 6 (Scheduler
Orchestration), 8 (Delivery Feasibility Analysis), and 9
(Schedule Simulation) including all pseudocode.

In packages/core/src/planning/, create:

1. scheduler.ts:
   - schedule_next(graph, options?) → ScoredTask[]
     Implement the algorithm from Scheduler v2.0 §6.1:
     Readiness → filter → score → sort → capacity check
     Options: { track?, delivery?, executor?, limit? }

2. simulator.ts:
   - simulate_schedule(tasks, graph, delivery, today) → SimulationResult
     Implement the algorithm from Scheduler v2.0 §9.1:
     Build ledger → topological order → find earliest start per task
     → allocate within capacity and WIP → compute projected date
     Return: { schedule (per-task timing), projected_completion,
     utilization_by_track }

3. feasibility.ts:
   - analyze_feasibility(deliveryId, graph, today) → FeasibilityResult
     Implement the full pipeline from Scheduler v2.0 §8.1:
     Scope resolution → status summary → effort calc → CPM →
     capacity projection → simulation → constraint validation →
     risk detection → report generation
     Return the complete FeasibilityResult object.

Write tests:
- schedule_next: returns ready tasks sorted by score
- schedule_next with track filter: only returns matching tasks
- simulate_schedule: respects dependency ordering
- simulate_schedule: tasks don't start before deps finish
- simulate_schedule: respects WIP limits
- feasibility: feasible delivery (hours < budget, before deadline)
- feasibility: infeasible delivery (hours > budget)
- feasibility: infeasible delivery (past deadline)
- feasibility: detects high-utilization track risk

Use the fixture .coop/ directory with a complete delivery for
integration tests.

Exit criteria: Full planning pipeline works end-to-end.
"coop plan delivery MVP" path is exercisable from tests.
```

---

## Prompt 2.6 — CLI Planning Commands

```
Extend packages/cli/src/commands/ with the Phase 2 commands.

1. commands/create.ts (extend):
   - "coop create track" — interactive track creation
   - "coop create delivery" — interactive delivery creation
     with scope selection (pick tasks from list)

2. commands/plan.ts:
   - "coop plan delivery <name>" — runs analyze_feasibility,
     prints the formatted report from Scheduler v2.0 §8.2.
     Use chalk for colors: green for feasible, red for not feasible,
     yellow for risks.
   - "coop plan capacity <track>" — shows capacity utilization
     for a track

3. commands/graph.ts (extend):
   - "coop graph critical-path <delivery>" — prints critical path
     with per-task ES, EF, slack values
   - "coop graph next" (enhance) — now shows scheduling score
     alongside each ready task

4. commands/view.ts:
   - "coop view kanban" — ASCII kanban board grouped by status,
     with task count per column
   - "coop view timeline --delivery <name>" — ASCII timeline
     showing tasks by week with track lanes

Exit criteria:
- "coop plan delivery MVP" prints a complete feasibility report
- "coop graph critical-path MVP" shows the critical path
- "coop view kanban" renders a readable board
```

---

## Prompt 2.7 — Schema Migration Framework

```
Read docs/coop_architecture_v2.md, Section 18 (Schema Versioning)
and docs/coop_task_schema_v2.md, Section 13 (v1 to v2 migration).

In packages/core/src/schema/, create:

1. migration.ts:
   - MigrationDefinition type: { from: number, to: number,
     description: string, migrate: (task: raw) → raw }
   - Register migrations as an array. Start with v1→v2:
     • status: dropped → canceled
     • type: task → chore, research → spike
     • Add updated field if missing (set to file mtime)
     • Add assignee: null if missing
     • Convert delivery.include to scalar delivery
     • Convert single estimate to three-point
   - migrate_task(raw, fromVersion, toVersion) → raw
     Applies migrations sequentially
   - migrate_repository(coopDir, targetVersion) → MigrationReport
     Reads schema-version, applies migrations to all tasks,
     writes updated files, updates schema-version

2. commands/migrate.ts:
   - "coop migrate" — runs migrate_repository
   - "coop migrate --dry-run" — previews changes without writing
   - "coop migrate --to <version>" — migrate to specific version

Write tests:
- v1 task with status=dropped → migrated to status=canceled
- v1 task with type=research → migrated to type=spike
- Migration is idempotent (running twice produces same result)
- Dry run doesn't modify files

Exit criteria: Migration framework handles v1→v2 correctly.
```

---

## Prompt 2.8 — Phase 2 Integration Test 🧪

```
Create an end-to-end integration test for the full Phase 2 workflow:

In packages/cli/src/__tests__/e2e/phase2.test.ts:

1. Initialize a .coop/ project
2. Create a track "backend" with capacity profile
3. Create a resource profile "backend_team" (3 members, 40h/week,
   15% meetings, 10% context switch)
4. Create 8 tasks with dependencies, estimates, and track assignments
5. Create a delivery "MVP" scoping 6 of the 8 tasks with a target
   date 8 weeks out
6. Run "coop plan delivery MVP" → verify it returns FEASIBLE
7. Verify critical path is computed correctly
8. Add 4 more large tasks to the delivery scope
9. Run "coop plan delivery MVP" → verify it detects capacity risk
10. Run "coop graph next" → verify scoring order makes sense
    (higher priority tasks first, critical path boosted)
11. Run "coop view kanban" → verify output renders

Exit criteria: Full Phase 2 workflow passes end-to-end.
```

---

---

# PHASE 3 — Collaboration (Weeks 13–18)

**Goal:** Multiple developers can work on the same repo.

---

## Prompt 3.1 — Event System

```
Read docs/coop_architecture_v2.md, Section 14 (Event System and Hooks).

In packages/core/src/events/, create:

1. events.ts — Define all event types from Architecture v2.0 §14:
   TaskCreated, TaskTransitioned, TaskAssigned, DeliveryCommitted,
   DeliveryAtRisk, RunStarted, RunCompleted, RunFailed,
   GraphCycleDetected.
   Each event has: type, timestamp, and payload specific to the event.

2. emitter.ts — A simple synchronous event emitter:
   - on(eventType, handler) → unsubscribe function
   - emit(event) → void
   - Do NOT use Node's EventEmitter. Write a minimal typed version
     (~30 lines) so core stays dependency-free.

3. hook-runner.ts:
   - run_hook(hookPath, event) → { exitCode, stdout, stderr }
   - Serializes event as JSON, pipes to hook script's stdin
   - Times out after 10 seconds
   - Returns result without blocking the main operation

4. Integrate events into existing modules:
   - State machine: emit TaskTransitioned on successful transition
   - Parser/writer: emit TaskCreated on new task creation
   - Validator: emit GraphCycleDetected on cycle detection
   - Pass an EventEmitter instance through context, not as a global

Exit criteria: Events fire correctly on state changes.
Hook runner executes shell scripts and returns results.
```

---

## Prompt 3.2 — Git Merge Driver

```
Read docs/coop_architecture_v2.md, Section 15 (Git Concurrency Model)
covering conflict categories and merge strategy.

In packages/cli/src/merge-driver/, create:

1. merge-driver.ts — Custom merge driver for .coop/tasks/*.md:
   - Takes three file paths (ancestor, ours, theirs) per Git
     merge driver protocol
   - Parses all three as YAML frontmatter
   - Merges field-by-field:
     • Most fields: last-writer-wins using "updated" timestamp
     • status: most-progressed-state wins (blocked < todo <
       in_progress < in_review < done)
     • depends_on: union of both sides
     • Body text: standard three-way merge (delegate to git)
   - Writes merged result to "ours" path
   - Returns exit code 0 on success, 1 on unresolvable conflict

2. Install script for .gitattributes:
   .coop/tasks/*.md merge=coop-task
   .coop/deliveries/*.yml merge=coop-delivery

3. Update "coop init" to register the merge driver in
   .git/config and create the .gitattributes entry.

4. post-merge-validate.ts — Post-merge hook:
   - Runs "coop graph validate" after any merge
   - Reports semantic conflicts (cycles introduced by merge,
     status inconsistencies)
   - Produces warnings, not errors (merge already succeeded)

Write tests:
- Disjoint: A edits PM-101, B edits PM-102 → clean merge
- Same file, different fields: A changes status, B changes priority
  → both changes preserved
- Status conflict: A sets in_progress, B sets in_review
  → in_review wins (more progressed)
- depends_on conflict: A adds dep X, B adds dep Y → union [X, Y]
- Body text conflict: falls back to Git three-way

Exit criteria: Merge driver handles all three conflict categories
from Architecture v2.0 §15.1.
```

---

## Prompt 3.3 — Authorization Model

```
Read docs/coop_architecture_v2.md, Section 20 (Authorization Model).

In packages/core/src/auth/, create:

1. auth.ts:
   - Define Role type and Permission type from Architecture v2.0 §20
   - load_auth_config(config) → AuthConfig
   - check_permission(user, action, context?) → boolean
   - get_user_role(user, config) → Role
   - Enforce policies: delete_task requires admin,
     commit_delivery requires admin or lead, etc.

2. Integrate into CLI commands:
   - "coop transition" checks permission before executing
   - "coop create delivery --commit" checks commit_delivery permission
   - Add --user flag to CLI for identifying the current user
     (defaults to git config user.name)

3. Authorization is advisory per Architecture v2.0 §20 — it's
   enforced by the CLI, not cryptographically. The CLI warns but
   a --force flag can override with a logged warning.

Write tests:
- Admin can do everything
- Contributor can only transition own tasks
- Viewer cannot create or transition
- --force overrides with warning

Exit criteria: Role-based checks work on CLI commands.
```

---

## Prompt 3.4 — Indexing Engine

```
Read docs/coop_architecture_v2.md, Section 17 (Indexing Strategy) and
docs/coop_scheduler_spec_v2.md, Section 11 (Performance Specifications).

In packages/core/src/index/, create:

1. index-manager.ts:
   - IndexManager class that manages .coop/.index/
   - build_full_index(coopDir) → writes graph.json, tasks.json,
     capacity.json to .coop/.index/
   - update_incremental(coopDir, changedFiles) → updates only
     affected entries
   - is_stale(coopDir) → boolean (compares mtimes)
   - Uses better-sqlite3 for the index store (or JSON files for
     Phase 3, upgrade to SQLite in Phase 5 if needed)

2. Integrate into graph loader:
   - If index is fresh, load from index (fast path)
   - If stale, rebuild incrementally
   - Benchmark: verify <200ms for 1000 tasks from index

3. commands/index.ts:
   - "coop index rebuild" — forces full rebuild
   - "coop index status" — shows index freshness

Exit criteria: Index loads graph in <200ms for 1000-task fixture.
Incremental updates work after single-file changes.
```

---

## Prompt 3.5 — Plugin System

```
Read docs/coop_architecture_v2.md, Section 19 (Plugin System).

In packages/core/src/plugins/, create:

1. plugin-loader.ts:
   - load_plugins(coopDir) → Plugin[]
   - Reads .coop/plugins/*.yml
   - Validates plugin manifest schema

2. plugin-runner.ts:
   - For webhook plugins: execute HTTP POST on event trigger
   - Template rendering: replace {{ task.id }}, {{ event.to }}, etc.
   - Resolve secrets from environment variables (${SLACK_WEBHOOK_URL})
   - Filter: only fire on matching events per plugin config

3. Integrate with event system:
   - When an event fires, check all loaded plugins for matching triggers
   - Execute matching plugin actions
   - Log results to .coop/runs/ (or just console for now)

4. Create an example plugin: .coop/plugins/console-log.yml
   that logs events to console (for testing without external services)

Exit criteria: Webhook plugin fires on task transition.
Template variables are resolved. Secret env vars are injected.
```

---

## Prompt 3.6 — Assign Command and Status Dashboard

```
Extend the CLI with remaining Phase 3 commands:

1. commands/assign.ts:
   - "coop assign task PM-101 --to prashant"
   - Validates assignee against resource profiles
   - Updates task file
   - Emits TaskAssigned event

2. commands/status.ts:
   - "coop status" — Dashboard overview:
     • Tasks by status (counts)
     • Tasks by track (counts)
     • Delivery health (each delivery: % complete, on/off track)
     • Upcoming risks (from feasibility)
   - Colorized terminal output

3. Phase 3 integration test — similar to Phase 1 and 2 e2e tests:
   - Multiple "users" making changes
   - Verify merge driver handles concurrent modifications
   - Verify auth prevents unauthorized transitions
   - Verify events fire and plugins trigger

Exit criteria: "coop status" shows a useful project dashboard.
Assign command works end-to-end.
```

---

---

# PHASE 4 — AI Execution (Weeks 19–26)

**Goal:** AI agents can execute tasks with guardrails.

---

## Prompt 4.1 — Agent Contract Builder

```
Read docs/coop_architecture_v2.md, Section 13 (AI Agent Architecture)
and docs/coop_task_schema_v2.md, Section 8 (Layer D).

In packages/ai/src/contracts/, create:

1. contract-builder.ts:
   - build_contract(task, graph, config) → AgentContract
   - Extracts: goal (from title + acceptance criteria),
     permissions (from execution.permissions),
     constraints (from execution.constraints),
     context (from execution.context + resolved task artifacts)
   - Applies defaults from config.ai when task fields are missing
   - Validates: write_paths must be under read_paths,
     forbidden_commands override allowed_commands,
     max_tokens must be positive

2. contract.ts — AgentContract type definition matching
   Architecture v2.0 §13.1

Write tests:
- Contract built from full Layer D task has all fields
- Contract built from task without execution block uses config defaults
- Forbidden commands take precedence over allowed
- Write paths must be subsets of read paths

Exit criteria: Contract builder produces valid, sandboxed contracts.
```

---

## Prompt 4.2 — Agent Routing and Execution

```
Read docs/coop_architecture_v2.md, Section 13.3 (Agent Routing) and
docs/coop_scheduler_spec_v2.md, Section 4.6 (Executor Fit).

In packages/ai/src/, create:

1. routing/router.ts:
   - select_agent(task, config) → agentId
   - Routing logic from Architecture v2.0 §13.3:
     complexity large/unknown OR type spike → opus
     review action → sonnet with review prompt
     default → sonnet
   - Configurable via config.ai.routing

2. sandbox/sandbox.ts:
   - validate_command(command, contract) → boolean
   - validate_file_access(path, mode, contract) → boolean
   - enforce_constraints(runState, contract) → boolean
     (check token count, duration, file change count)

3. executor/executor.ts:
   - execute_task(task, contract, graph) → RunResult
   - Walks through runbook steps sequentially
   - For action=run: execute command in sandbox
   - For action=generate: prepare prompt from context, call agent API
   - For action=review: if reviewer=human, pause and wait;
     if reviewer=agent, send for AI review
   - For action=test: execute command, check success_criteria
   - Logs each step result
   - Enforces constraints (timeout, token budget)
   - On completion: write run log to .coop/runs/

4. commands/run.ts (in packages/cli):
   - "coop run task PM-101" — builds contract, routes agent,
     executes runbook
   - "coop run task PM-101 --step test" — executes single step
   - "coop run task PM-101 --dry-run" — prints contract without executing
   - Shows progress during execution

Write tests:
- Router selects opus for complex tasks, sonnet for simple
- Sandbox rejects forbidden commands
- Sandbox rejects file access outside permitted paths
- Constraint enforcement: token budget exceeded → pause
- Run log is correctly written after execution

Exit criteria: "coop run task PM-101 --dry-run" prints a valid contract.
Full execution with a mock agent completes and logs correctly.
```

---

## Prompt 4.3 — Run Logging and AI Resource Tracking

```
In packages/core/src/models/, create:

1. run.ts — Run type definition based on Architecture v2.0 §12:
   id, task, executor, status, started, completed,
   steps (per-step results), resources_consumed

In packages/core/src/planning/, extend:

2. capacity.ts — Add AI capacity tracking:
   - Track token consumption per agent per day
   - allocate_ai_tokens(agent, tokens, day) → boolean
   - get_remaining_tokens(agent, day) → number
   - Integrate with capacity ledger

In packages/ai/src/, create:

3. logging/run-logger.ts:
   - create_run(task, executor) → Run (with generated ID, timestamps)
   - log_step(run, step, result) → Run (updated)
   - finalize_run(run, status) → Run (with completed timestamp)
   - write_run(run, coopDir) → writes to .coop/runs/

4. AI-assisted task decomposition (Architecture v2.0 §Phase 4):
   - commands/create.ts (extend):
     "coop create task --from IDEA-001 --ai"
     Reads the idea, sends to an AI agent with a decomposition prompt,
     creates multiple tasks from the AI's response

Write tests:
- Run log captures all steps with timing
- Token tracking deducts and enforces limits
- Run ID generation is unique

Exit criteria: Execution runs produce complete audit trails in .coop/runs/.
```

---

---

# PHASE 5 — Intelligence (Weeks 27–34)

**Goal:** Proactive planning intelligence and rich visualizations.

---

## Prompt 5.1 — Monte Carlo Simulator 🧪

```
Read docs/coop_scheduler_spec_v2.md, Section 10 (Monte Carlo
Forecasting) including the full algorithm and PERT-Beta sampling.

In packages/core/src/planning/, create:

1. simulator.ts (extend with Monte Carlo):
   - monte_carlo_forecast(delivery, graph, options?) →
     MonteCarloResult
   - Options: { iterations: number (default 10000),
     workers: number (default 4) }
   - Implements the algorithm from Scheduler v2.0 §10.1:
     For each iteration: sample durations from PERT-Beta distribution,
     run schedule simulation, record completion date
   - Returns: p50, p75, p85, p95 dates, mean, stddev, histogram

2. sampling.ts:
   - sample_pert_beta(optimistic, expected, pessimistic) → number
     PERT-Beta distribution sampling using the standard transform.
   - For tasks without estimates, use complexity fallback with
     ±30% variance

3. Parallelize with Node.js worker_threads if iterations > 1000.

Write tests:
- 10,000 iterations produces stable p50 (within 5% across runs)
- p50 <= p75 <= p85 <= p95 (monotonic)
- Known simple case: all tasks with zero variance → all percentiles equal
- Performance: 1000 tasks × 10000 iterations < 30s

Exit criteria: Monte Carlo produces probabilistic forecasts.
"coop plan delivery MVP --monte-carlo" works.
```

---

## Prompt 5.2 — What-If Scenario Engine

```
Read docs/coop_scheduler_spec_v2.md, Section 9.2 (What-If Scenarios).

In packages/core/src/planning/, create:

1. what-if.ts:
   - analyze_what_if(baseline, modification) → ComparisonResult
   - Modifications: remove task (--without), add capacity
     (--add-member), shift deadline (--target), change priority
   - Deep-clones graph, applies modification, re-runs feasibility
   - Returns side-by-side comparison of baseline vs scenario

2. commands/plan.ts (extend):
   - "coop plan delivery MVP --without PM-104"
   - "coop plan delivery MVP --add-member backend"
   - "coop plan delivery MVP --target 2026-07-01"
   - "coop plan delivery MVP --monte-carlo"
   - Print comparison table from Scheduler v2.0 §9.2 format

Write tests:
- Removing a task reduces effort and shifts projected date
- Adding capacity reduces utilization
- Shifting deadline changes buffer
- What-if does NOT modify original data

Exit criteria: What-if scenarios produce correct comparative reports.
```

---

## Prompt 5.3 — Velocity Tracking and Risk Detection

```
In packages/core/src/planning/, create:

1. velocity.ts:
   - compute_velocity(runs, windowWeeks) → VelocityMetrics
   - Reads .coop/runs/ completed in the lookback window
   - Calculates: tasks completed per week, hours delivered per week,
     accuracy (actual vs estimated)
   - Trend: accelerating, stable, decelerating

2. risk-detector.ts:
   - detect_delivery_risks(delivery, graph, velocity) → Risk[]
   - Checks: behind schedule (velocity trending down),
     capacity crunch in upcoming weeks,
     critical path tasks not yet started,
     high-risk tasks on critical path
   - Emits delivery.at_risk events when risks detected

3. commands/view.ts (extend):
   - "coop view velocity" — velocity trend chart (ASCII sparkline)
   - "coop view burndown --delivery MVP" — ASCII burndown chart
   - "coop view capacity" — per-track capacity utilization heatmap

Exit criteria: Velocity tracking works from historical run data.
Risk detection fires alerts for at-risk deliveries.
```

---

## Prompt 5.4 — Web Dashboard (Read-Only)

```
Read docs/coop_architecture_v2.md, Section 25 (Tech Stack: React + Vite).

In packages/ui/, create a minimal local web dashboard:

1. A Vite + React app that reads from .coop/.index/
2. Pages:
   - Dashboard: task counts by status, delivery health
   - Kanban: drag-free kanban board (read-only)
   - Delivery: feasibility report, critical path visualization,
     burndown chart
   - Graph: visual dependency graph (use d3-force or dagre)
3. CLI integration:
   - "coop ui" — starts local dev server, opens browser
   - Reads data from .coop/.index/tasks.json and graph.json
   - No write operations — purely a viewer

Keep it simple. No auth, no backend. Just a static SPA that reads
the index files. Styling with Tailwind CSS.

Exit criteria: "coop ui" opens a browser with a functional dashboard
showing task status, deliveries, and dependency graph.
```

---

---

# PHASE 6 — Platform (Weeks 35–44)

**Goal:** COOP becomes infrastructure that other tools integrate with.

---

## Prompt 6.1 — MCP Server

```
Read docs/coop_architecture_v2.md, Section 26 (packages/mcp).

In packages/mcp/, create a Model Context Protocol server that exposes
COOP as a tool for AI coding agents:

1. Tools to expose:
   - coop_list_tasks(filters?) → task summaries
   - coop_show_task(id) → full task details
   - coop_graph_next(track?) → recommended next tasks
   - coop_plan_delivery(name) → feasibility report
   - coop_transition_task(id, status) → transition result
   - coop_create_task(fields) → created task

2. Resources to expose:
   - coop://tasks — list of all tasks
   - coop://tasks/{id} — individual task
   - coop://deliveries — list of deliveries
   - coop://graph — dependency graph

3. Use the MCP TypeScript SDK
4. Server reads from the local .coop/ directory
5. Include a README with setup instructions for Claude Code
   and other MCP-compatible tools

Exit criteria: An AI coding agent can discover and execute COOP
tasks through MCP without using the CLI directly.
```

---

## Prompt 6.2 — GitHub Integration Plugin

```
Create a webhook-based GitHub integration plugin:

1. .coop/plugins/github-pr.yml — Plugin manifest:
   - On task.transitioned to in_review: create/update PR
   - On task.transitioned to done: merge PR
   - On PR review approved (incoming webhook): transition task to done

2. packages/cli/src/integrations/github.ts:
   - create_pr(task, branch, baseBranch) → PR URL
   - update_pr(task, prUrl) → updated PR
   - Uses GitHub API via octokit
   - PR description auto-populated from task acceptance criteria
     and context

3. Two-way sync:
   - COOP → GitHub: task transitions create/update PRs
   - GitHub → COOP: PR events update task status
   - Webhook receiver for GitHub events (lightweight express server
     or use "coop webhook" command)

Exit criteria: Task transitions create GitHub PRs. PR merges
update task status.
```

---

## Prompt 6.3 — Cross-Repo Dependencies and API Server

```
For enterprise scenarios, extend COOP for multi-repo support:

1. packages/core/src/graph/ (extend):
   - Support external dependency references:
     depends_on:
       - PM-100
       - external:other-repo/PM-200
   - External deps are checked via API call to the other repo's
     COOP API server
   - If unreachable, treated as "blocked" with a warning

2. packages/cli/src/server/ — Read-only REST API:
   - GET /api/tasks — list tasks
   - GET /api/tasks/:id — task details
   - GET /api/graph — dependency graph
   - GET /api/deliveries — delivery list
   - GET /api/deliveries/:id/feasibility — feasibility report
   - Lightweight: express or fastify
   - "coop serve --port 3847" — starts API server

This is the final infrastructure piece that enables COOP to
operate as a platform. Keep it simple — read-only, no auth
(auth comes from network layer in enterprise deployments).

Exit criteria: API server responds with correct data.
Cross-repo dependencies resolve when remote is reachable.
```

---

---

# POST-PHASE — Quality Gates

These prompts should be run after each phase is complete.

---

## Prompt Q.1 — Test Coverage Audit (Run After Each Phase)

```
Review the test suite for the phase just completed.

For each module in the phase:
1. Check that every public function has at least one test
2. Check that edge cases are covered (null inputs, empty arrays,
   boundary values)
3. Check that error paths are tested (invalid inputs, missing files)
4. Run "pnpm test --coverage" and report coverage percentages
5. Add missing tests to bring coverage above 80% for each module

Also run "pnpm lint" and fix any issues.

Do NOT change any business logic. Only add tests and fix lint errors.
```

---

## Prompt Q.2 — Documentation Sync (Run After Each Phase)

```
Review the current codebase against the three spec documents:

1. Are all types in the code consistent with Schema v2.0?
2. Are all algorithms consistent with Scheduler v2.0?
3. Are all commands consistent with Architecture v2.0 §23?
4. Update JSDoc comments on all public functions to reference
   the relevant spec section

Also update README.md with:
- Current implementation status (which phases are complete)
- Working commands
- Known limitations

Do NOT change business logic. Only update docs and comments.
```

---

## Prompt Q.3 — Performance Benchmark (Run After Phase 2+)

```
Read docs/coop_scheduler_spec_v2.md, Section 11 (Performance
Specifications).

Create a benchmark suite in packages/core/src/__benchmarks__/:

1. Generate synthetic .coop/ directories with 100, 1000, and
   10000 tasks with realistic dependency patterns (avg 3 deps
   per task, some diamond patterns, some long chains).

2. Benchmark:
   - Graph loading time
   - Topological sort time
   - Readiness computation time
   - Full scheduling pipeline time
   - Feasibility analysis time
   - Index rebuild time

3. Compare against the performance targets in Scheduler v2.0 §11:
   | Operation           | 100 tasks | 1,000 tasks | 10,000 tasks |
   | coop graph next     | < 20ms    | < 100ms     | < 300ms      |
   | coop graph validate | < 30ms    | < 150ms     | < 500ms      |
   | coop plan delivery  | < 50ms    | < 250ms     | < 1s         |
   | Index rebuild       | < 100ms   | < 500ms     | < 3s         |

4. If any target is missed, profile and optimize the hot path.

Output: A benchmark report with timings and pass/fail per target.
```

---

---

# Quick Reference: Prompt Dependencies

```
Phase 0: 0.1 → 0.2

Phase 1: 1.1 → 1.2 → 1.3 → 1.4 → 1.5 → 1.6 → 1.7 → 1.8 → 1.9

Phase 2: 2.1 → 2.2 → 2.3 → 2.4 → 2.5 → 2.6 → 2.7 → 2.8

Phase 3: 3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6

Phase 4: 4.1 → 4.2 → 4.3

Phase 5: 5.1 → 5.2 → 5.3 → 5.4

Phase 6: 6.1, 6.2, 6.3  (independent, can run in parallel)

Quality: Q.1 (after every phase), Q.2 (after every phase),
         Q.3 (after Phase 2 and Phase 5)
```

---

# Tips for Best Results with Coding Agents

1. **Feed one prompt at a time.** Don't batch prompts. Let the agent
   complete and verify before moving on.

2. **Verify exit criteria manually** before proceeding to the next
   prompt. If the agent's output doesn't pass, iterate on that
   prompt before moving forward.

3. **Keep the spec docs in the repo.** Every prompt references them.
   The agent needs to read them during execution.

4. **Run tests after every prompt.** If tests fail, give the agent
   the failure output and ask it to fix.

5. **Commit after each successful prompt.** This gives you rollback
   points and helps the agent see clean history.

6. **Quality gate prompts (Q.1–Q.3) are not optional.** They catch
   drift between spec and implementation.

7. **If an agent session runs out of context,** start a new session
   with: "Continue from Prompt X.Y. The repository is at [commit].
   Read the spec docs in docs/ and the code in packages/core/src/
   to understand current state."

---

**END OF DOCUMENT**
