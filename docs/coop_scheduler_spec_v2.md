# COOP Scheduling Engine Specification

**Version:** 2.0
**Status:** Implementation Handoff
**Date:** 2026-03-06
**Aligned with:** COOP Architecture v2.0, Task Schema v2.0
**Package:** `@heypkv/coop` → `packages/core/src/planning/`

---

## 1. Purpose

The Scheduling Engine answers four questions:

1. **What is ready?** — Which tasks have no pending dependencies and can begin immediately?
2. **What should we do next?** — Given ready tasks, priorities, and capacity, what is the optimal execution order?
3. **Can we deliver on time?** — Given a delivery's scope, deadline, and resources, is the plan feasible?
4. **What happens if...?** — How do scope changes, staffing changes, or deadline shifts affect feasibility?

The engine operates on the task graph and resource model defined in Architecture v2.0 (Sections 7 and 9). It reads task data conforming to Task Schema v2.0.

This document provides sufficient detail for a developer or AI agent to implement `packages/core/src/planning/` and `packages/core/src/graph/` from scratch.

---

## 2. Architecture Placement

The scheduling engine sits inside `packages/core` and is consumed by the CLI layer.

```
packages/core/src/
├── graph/
│   ├── loader.ts          # Reads task files, builds adjacency list
│   ├── dag.ts             # DAG operations: topological sort, cycle detection
│   ├── critical-path.ts   # CPM forward/backward pass
│   └── validator.ts       # Graph invariant checks
│
├── planning/
│   ├── readiness.ts       # Computes which tasks are ready
│   ├── scorer.ts          # Calculates scheduling score per task
│   ├── capacity.ts        # Capacity tracking and allocation
│   ├── scheduler.ts       # Orchestrates the full scheduling pipeline
│   ├── feasibility.ts     # Delivery feasibility analysis
│   └── simulator.ts       # What-if and Monte Carlo simulation
│
└── models/
    ├── task.ts            # Task type (from Schema v2.0)
    ├── delivery.ts        # Delivery type
    └── resource.ts        # Resource profile type
```

**Dependency rule:** The planning module imports from `graph` and `models`. It never imports from `cli` or `ai`. All I/O (file reading, terminal output) happens in the CLI layer.

---

## 3. Scheduling Pipeline

Every scheduling operation follows this pipeline. Individual commands may skip stages they don't need (e.g., `coop graph next` skips Stages 5–6).

```
Stage 1 ── Load ──────── Read task files, build in-memory graph
    │
Stage 2 ── Validate ──── Check invariants (acyclicity, referential integrity)
    │
Stage 3 ── Readiness ─── Compute ready, blocked, waiting sets
    │
Stage 4 ── Score ─────── Calculate composite score for each ready task
    │
Stage 5 ── Schedule ──── Assign tasks to time slots respecting capacity
    │
Stage 6 ── Report ────── Produce feasibility analysis and recommendations
```

### Stage 1: Load

**Input:** `.coop/tasks/*.md`, `.coop/tracks/*.yml`, `.coop/resources/*.yml`, `.coop/deliveries/*.yml`

**Process:**

1. Check if `.coop/.index/graph.json` exists and is fresh (mtime comparison against task files).
2. If fresh, load from index. If stale, parse all task files.
3. Build adjacency list (forward map: `task → tasks it depends on`, reverse map: `task → tasks it blocks`).
4. Load resource profiles and compute effective capacity.
5. Write updated index.

**Output:** In-memory `TaskGraph` structure.

```typescript
interface TaskGraph {
  nodes: Map<string, Task>;               // id → full task
  forward: Map<string, Set<string>>;      // id → set of dependency IDs
  reverse: Map<string, Set<string>>;      // id → set of IDs this task blocks
  topological_order: string[];            // valid execution sequence
  tracks: Map<string, Track>;
  resources: Map<string, ResourceProfile>;
  deliveries: Map<string, Delivery>;
}
```

**Performance:** For repositories under 1,000 tasks, this completes in under 200ms (Architecture v2.0, Section 17). The index makes repeated queries within the same session essentially free.

### Stage 2: Validate

**Invariants checked** (from Architecture v2.0, Section 7):

| Invariant | Algorithm | Complexity |
|---|---|---|
| Acyclicity | Kahn's algorithm (BFS topological sort) — if sort doesn't include all nodes, a cycle exists | O(V + E) |
| Referential integrity | For each `depends_on` entry, check existence in `nodes` map | O(E) |
| Status consistency | For each `done` task, verify all `depends_on` are also `done` | O(V × max_deps) |
| ID uniqueness | Check during load (Map insertion) | O(V) |

**On failure:** Validation errors halt the pipeline. The CLI reports the specific violation with task IDs and suggested fixes.

### Stage 3: Readiness

A task's readiness is computed from its status and the status of its dependencies.

```
FUNCTION compute_readiness(task, graph):
    IF task.status == 'done':
        RETURN 'done'
    IF task.status == 'canceled':
        RETURN 'done'           // Treated as resolved for dependency purposes
    IF task.status == 'in_review':
        RETURN 'waiting_review'
    IF task.status == 'in_progress':
        RETURN 'in_progress'

    // task.status is 'todo' or 'blocked'
    FOR EACH dep_id IN task.depends_on:
        dep = graph.nodes.get(dep_id)
        IF dep.status NOT IN ['done', 'canceled']:
            RETURN 'blocked'

    RETURN 'ready'
```

**Output:** Partition of all tasks into sets: `ready`, `blocked`, `in_progress`, `waiting_review`, `done`.

**Automatic status correction:** If a task has `status: blocked` but all dependencies are `done`, the engine emits a `task.transitioned` event and updates the status to `todo`. If a task has `status: todo` but has unresolved dependencies, it is treated as `blocked` for scheduling purposes and a warning is emitted.

### Stage 4: Score

Each ready task receives a composite scheduling score. The task with the highest score is recommended first.

The scoring formula is:

```
score = priority_weight
      + urgency_weight
      + dependency_unlock_weight
      + critical_path_weight
      + determinism_weight
      + executor_fit_weight
      + type_weight
      - complexity_penalty
      - risk_penalty
```

**All weights are configurable** via `.coop/config.yml` under `scheduling.weights`. The values below are defaults.

---

## 4. Scoring Components — Defaults

### 4.1 Priority Weight

Direct mapping from task priority.

| Priority | Weight |
|---|---|
| `p0` | 100 |
| `p1` | 75 |
| `p2` | 50 |
| `p3` | 25 |

Config key: `scheduling.weights.priority`

### 4.2 Delivery Urgency Weight

Based on the target date of the task's delivery.

| Condition | Weight |
|---|---|
| Delivery due < 7 calendar days | 40 |
| Delivery due < 14 calendar days | 25 |
| Delivery due < 28 calendar days | 10 |
| Delivery due ≥ 28 days or no delivery | 0 |

Computation:

```
FUNCTION urgency_weight(task, deliveries, today):
    IF task.delivery IS NULL:
        RETURN 0
    delivery = deliveries.get(task.delivery)
    IF delivery IS NULL OR delivery.target_date IS NULL:
        RETURN 0
    days_remaining = calendar_days(today, delivery.target_date)
    IF days_remaining < 7:  RETURN 40
    IF days_remaining < 14: RETURN 25
    IF days_remaining < 28: RETURN 10
    RETURN 0
```

Config key: `scheduling.weights.urgency`

### 4.3 Dependency Unlock Weight

Tasks that unblock many downstream tasks are prioritized.

| Downstream Tasks Unblocked | Weight |
|---|---|
| ≥ 5 | 30 |
| 3–4 | 20 |
| 1–2 | 10 |
| 0 | 0 |

"Unblocked" means: tasks in `blocked` state whose only remaining unresolved dependency is this task.

```
FUNCTION dependency_unlock_weight(task_id, graph):
    blocked_dependents = graph.reverse.get(task_id)
        .filter(dep_id => {
            dep = graph.nodes.get(dep_id)
            unresolved = dep.depends_on
                .filter(d => graph.nodes.get(d).status NOT IN ['done', 'canceled'])
            RETURN unresolved.length == 1 AND unresolved[0] == task_id
        })
    count = blocked_dependents.length

    // Also count transitive unlocks (depth 2) at reduced weight
    transitive_count = 0
    FOR EACH direct_id IN blocked_dependents:
        transitive_count += graph.reverse.get(direct_id)
            .filter(t => readiness(t) == 'blocked').length

    direct_weight = count >= 5 ? 30 : count >= 3 ? 20 : count >= 1 ? 10 : 0
    transitive_weight = min(transitive_count * 2, 15)  // Capped at 15

    RETURN direct_weight + transitive_weight
```

Config key: `scheduling.weights.dependency_unlock`

### 4.4 Critical Path Weight

Tasks on the critical path of any committed delivery receive a boost.

| Condition | Weight |
|---|---|
| On critical path | 35 |
| Not on critical path | 0 |

This requires the critical path to be pre-computed (see Section 7).

Config key: `scheduling.weights.critical_path`

### 4.5 Determinism Weight

Higher determinism means more predictable execution and better AI eligibility.

| Determinism | Weight |
|---|---|
| `high` | 30 |
| `medium` | 15 |
| `low` | 0 |
| `experimental` | -10 |

Config key: `scheduling.weights.determinism`

### 4.6 Executor Fit Weight

When filtering for a specific executor type, tasks well-suited to that executor score higher.

| Condition | Weight |
|---|---|
| `executor: ai` AND `determinism ∈ [high, medium]` | 15 |
| `executor: human` AND `determinism ∈ [low, experimental]` | 15 |
| `executor: ci` AND `type ∈ [chore]` AND runbook has only `run` steps | 10 |
| Mismatch (e.g., `executor: ai` but `determinism: experimental`) | -15 |
| No executor specified | 0 |

Config key: `scheduling.weights.executor_fit`

### 4.7 Type Weight

Bug fixes receive a scheduling boost to prevent tech debt accumulation.

| Type | Weight |
|---|---|
| `bug` | 10 |
| `feature` | 0 |
| `chore` | 0 |
| `spike` | 5 (resolve unknowns early) |
| `epic` | N/A (not scheduled) |

Config key: `scheduling.weights.type`

### 4.8 Complexity Penalty

Larger tasks are penalized to favor smaller, faster completions (promotes flow).

| Complexity | Penalty |
|---|---|
| `trivial` | 0 |
| `small` | 0 |
| `medium` | -10 |
| `large` | -25 |
| `unknown` | -40 |

Config key: `scheduling.weights.complexity_penalty`

### 4.9 Risk Penalty

Higher-risk tasks are deprioritized unless urgency or critical path overrides.

| Risk Level | Penalty |
|---|---|
| `low` / not set | 0 |
| `medium` | -10 |
| `high` | -25 |
| `critical` | -40 |

Config key: `scheduling.weights.risk_penalty`

---

## 5. Capacity Engine

The capacity engine tracks available execution capacity and allocates it to tasks during scheduling.

### 5.1 Effective Capacity Computation

Raw capacity is misleading. The engine computes effective capacity per resource profile per week (aligned with Architecture v2.0, Section 9.2):

```
FUNCTION effective_weekly_hours(profile, week_start, week_end):
    gross = 0
    FOR EACH member IN profile.members:
        available_hours = member.hours_per_week
        // Subtract unavailability windows that overlap this week
        FOR EACH window IN member.availability:
            IF overlaps(window, week_start, week_end):
                overlap_days = overlap_business_days(window, week_start, week_end)
                available_hours -= overlap_days * (member.hours_per_week / 5)
        gross += max(0, available_hours)

    meeting_factor = 1 - (profile.overhead.meetings_percent / 100)
    context_switch_factor = 1 - (profile.overhead.context_switch_percent / 100)

    RETURN gross * meeting_factor * context_switch_factor
```

For a 3-person backend team with 15% meetings and 10% context switching:

```
gross     = 3 × 40 = 120 h/week
effective = 120 × 0.85 × 0.90 = 91.8 h/week
```

### 5.2 Capacity Allocation

The engine maintains a capacity ledger — a per-track, per-week budget that is drawn down as tasks are scheduled.

```typescript
interface CapacityLedger {
  // track_id → week_number → remaining hours
  slots: Map<string, Map<number, number>>;
}
```

```
FUNCTION allocate(ledger, task, start_week):
    track = task.track ?? 'unassigned'
    hours_needed = task_effort_hours(task)  // PERT or complexity fallback
    week = start_week

    hours_remaining = hours_needed
    WHILE hours_remaining > 0:
        available = ledger.slots.get(track).get(week)
        IF available IS NULL:
            RETURN { success: false, reason: 'capacity_exhausted' }
        take = min(hours_remaining, available)
        ledger.slots.get(track).set(week, available - take)
        hours_remaining -= take
        IF hours_remaining > 0:
            week += 1  // Task spans into next week

    RETURN {
        success: true,
        start_week: start_week,
        end_week: week,
        duration_weeks: week - start_week + 1
    }
```

**Task effort computation:**

```
FUNCTION task_effort_hours(task):
    IF task.resources?.human_hours IS NOT NULL:
        RETURN task.resources.human_hours
    IF task.estimate IS NOT NULL:
        RETURN pert_hours(task.estimate)  // (opt + 4×exp + pess) / 6
    RETURN complexity_fallback(task.complexity)
        // trivial=1, small=4, medium=12, large=32, unknown=ERROR
```

### 5.3 WIP Limit Enforcement

Before allocating a task, check the track's WIP limit:

```
FUNCTION check_wip(track, graph):
    in_progress_count = count tasks WHERE
        task.track == track.id AND
        task.status IN ['in_progress', 'in_review']
    RETURN in_progress_count < track.constraints.max_concurrent_tasks
```

If WIP is at limit, the task remains in the `ready` pool but is not recommended for immediate start. The CLI reports: `"Track 'backend' at WIP limit (6/6). Task PM-103 is ready but deferred."`

### 5.4 AI Capacity

AI capacity is tracked separately, in tokens per day:

```
FUNCTION allocate_ai(ledger, task, day):
    tokens_needed = task.resources?.ai_tokens
        ?? task.execution?.constraints?.max_tokens
        ?? config.ai.token_budget_per_task
    available = ledger.ai_tokens.get(day)
    IF tokens_needed > available:
        RETURN { success: false, reason: 'ai_capacity_exhausted' }
    ledger.ai_tokens.set(day, available - tokens_needed)
    RETURN { success: true }
```

---

## 6. Scheduler Orchestration

The scheduler brings together readiness, scoring, and capacity into a single recommendation.

### 6.1 `coop graph next` — What Should We Do Next?

```
FUNCTION schedule_next(graph, options):
    // Stage 3: Readiness
    ready_tasks = graph.nodes.values()
        .filter(t => compute_readiness(t, graph) == 'ready')

    // Optional filters
    IF options.track:
        ready_tasks = ready_tasks.filter(t => t.track == options.track)
    IF options.delivery:
        ready_tasks = ready_tasks.filter(t => t.delivery == options.delivery)
    IF options.executor:
        ready_tasks = ready_tasks.filter(t =>
            t.execution?.executor == options.executor OR
            t.execution?.executor IS NULL)

    // Stage 4: Score
    scored = ready_tasks.map(t => {
        score: compute_score(t, graph, options),
        task: t
    })

    // Sort descending by score
    scored.sort((a, b) => b.score - a.score)

    // Stage 5: Capacity check (advisory, not allocating)
    FOR EACH entry IN scored:
        entry.fits_capacity = check_capacity(entry.task, graph)
        entry.fits_wip = check_wip(graph.tracks.get(entry.task.track), graph)

    RETURN scored
```

**Output format:**

```
Ready tasks (by scheduling score):

  #1  PM-103  [p0] Implement caching layer          Score: 185  backend  ✓ capacity
  #2  PM-101  [p1] Implement wishlist storage        Score: 145  backend  ✓ capacity
  #3  PM-108  [p2] Add telemetry logging             Score:  85  infra    ✓ capacity
  #4  PM-110  [p2] Migrate legacy auth               Score:  72  backend  ⚠ WIP limit

  4 tasks ready | 12 blocked | 3 in progress | 2 in review
```

### 6.2 Scheduling Algorithm Selection

COOP supports multiple scheduling strategies, configured via `scheduling.algorithm` in `.coop/config.yml`:

| Algorithm | Behavior | Best For |
|---|---|---|
| `critical-path` (default) | Score-ranked, with critical path boosting. Capacity-allocated along the critical path first, then fills parallel tracks. | Delivery-driven teams |
| `priority-first` | Pure score-ranked. Ignores critical path. Takes the highest-scored ready task regardless of delivery timing. | Maintenance/ops teams |
| `manual` | No scheduling recommendations. Only readiness computation. | Teams that want manual control |

---

## 7. Critical Path Method (CPM)

The critical path is the longest dependency chain through a delivery's scope, determining the minimum possible completion time.

### 7.1 Algorithm: Forward and Backward Pass

```
FUNCTION compute_critical_path(delivery, graph):
    // Extract subgraph for this delivery
    scope_ids = delivery.scope.include
    subgraph = extract_subgraph(graph, scope_ids)

    // Add virtual start and end nodes
    roots = nodes with no incoming edges in subgraph
    leaves = nodes with no outgoing edges in subgraph

    // Forward pass: compute earliest start (ES) and earliest finish (EF)
    FOR EACH node IN topological_order(subgraph):
        IF node IN roots:
            node.ES = 0
        ELSE:
            node.ES = max(predecessor.EF FOR predecessor IN dependencies(node))
        node.EF = node.ES + task_effort_hours(node)

    // Project completion time
    project_duration = max(leaf.EF FOR leaf IN leaves)

    // Backward pass: compute latest start (LS) and latest finish (LF)
    FOR EACH node IN reverse_topological_order(subgraph):
        IF node IN leaves:
            node.LF = project_duration
        ELSE:
            node.LF = min(successor.LS FOR successor IN blocked_by(node))
        node.LS = node.LF - task_effort_hours(node)

    // Slack = LS - ES (or equivalently LF - EF)
    FOR EACH node IN subgraph:
        node.slack = node.LS - node.ES

    // Critical path = all nodes with zero slack
    critical_path = subgraph.nodes
        .filter(n => n.slack == 0)
        .sort_by(n => n.ES)

    RETURN {
        critical_path: critical_path.map(n => n.id),
        project_duration_hours: project_duration,
        per_task: subgraph.nodes.map(n => ({
            id: n.id,
            ES: n.ES, EF: n.EF,
            LS: n.LS, LF: n.LF,
            slack: n.slack,
            on_critical_path: n.slack == 0
        }))
    }
```

### 7.2 Handling Parallelism

The CPM algorithm above assumes sequential execution within each dependency chain. In reality, tasks on different tracks execute in parallel.

**Adjustment for parallel tracks:**

When computing `ES` for a task, consider that dependencies on different tracks may execute concurrently. The forward pass uses wall-clock time, not cumulative effort:

```
// If task A (backend, 10h) and task B (frontend, 8h) are both
// dependencies of task C, and they have no dependency between them:
//
// They execute in parallel.
// C.ES = max(A.EF, B.EF) = max(10, 8) = 10
//
// NOT A.EF + B.EF = 18
```

To convert effort-hours to wall-clock duration, divide by track parallelism:

```
wall_clock_hours(task) = task_effort_hours(task) / effective_parallelism(task.track)
```

Where `effective_parallelism` is `min(team_members, max_concurrent_tasks)` for the track.

### 7.3 Critical Path with PERT Uncertainty

For Monte Carlo simulation (Phase 5), the critical path is computed using sampled durations:

```
FUNCTION sample_duration(task):
    IF task.estimate IS NOT NULL:
        // PERT-Beta distribution
        mean = pert_hours(task.estimate)
        stddev = (task.estimate.pessimistic - task.estimate.optimistic) / 6
        RETURN sample_from_beta_pert(
            task.estimate.optimistic,
            task.estimate.expected,
            task.estimate.pessimistic
        )
    RETURN complexity_fallback(task.complexity)
```

---

## 8. Delivery Feasibility Analysis

`coop plan delivery MVP` runs the full feasibility analysis.

### 8.1 Feasibility Pipeline

```
FUNCTION analyze_feasibility(delivery_id, graph, today):
    delivery = graph.deliveries.get(delivery_id)

    // 1. Scope resolution
    scope_tasks = delivery.scope.include.map(id => graph.nodes.get(id))
    external_deps = find_external_dependencies(scope_tasks, delivery)

    // 2. Status summary
    done_tasks = scope_tasks.filter(t => t.status == 'done')
    remaining_tasks = scope_tasks.filter(t => t.status NOT IN ['done', 'canceled'])

    // 3. Effort calculation
    total_effort = sum(remaining_tasks.map(t => task_effort_hours(t)))
    pert_total = sum(remaining_tasks.map(t => pert_hours_or_fallback(t)))
    pert_stddev = sqrt(sum(remaining_tasks.map(t => pert_stddev(t)^2)))

    // 4. Critical path
    cpm = compute_critical_path(delivery, graph)

    // 5. Capacity projection
    weeks_available = calendar_weeks(today, delivery.target_date)
    capacity_per_week = {}
    FOR EACH week IN 1..weeks_available:
        FOR EACH profile_id IN delivery.capacity_profiles:
            profile = graph.resources.get(profile_id)
            capacity_per_week[week] += effective_weekly_hours(
                profile, week_start(week), week_end(week))

    total_capacity = sum(capacity_per_week.values())

    // 6. Schedule simulation
    schedule = simulate_schedule(remaining_tasks, graph, delivery, today)

    // 7. Budget check
    budget_hours = delivery.budget?.engineering_hours ?? Infinity
    budget_cost = delivery.budget?.cost_usd ?? Infinity
    total_cost = sum(remaining_tasks.map(t => t.resources?.cost_usd ?? 0))

    // 8. Constraint evaluation
    feasible = true
    risks = []

    IF total_effort > budget_hours:
        feasible = false
        risks.push({
            type: 'budget_exceeded',
            message: `Required ${total_effort}h exceeds budget ${budget_hours}h`,
            overage_hours: total_effort - budget_hours
        })

    IF total_effort > total_capacity:
        feasible = false
        risks.push({
            type: 'capacity_exceeded',
            message: `Required ${total_effort}h exceeds capacity ${total_capacity}h`,
            overage_hours: total_effort - total_capacity
        })

    IF schedule.projected_completion > delivery.target_date:
        feasible = false
        risks.push({
            type: 'schedule_exceeded',
            message: `Projected ${schedule.projected_completion} exceeds target ${delivery.target_date}`,
            overage_days: business_days(delivery.target_date, schedule.projected_completion)
        })

    // Per-track utilization warnings
    FOR EACH track IN delivery tracks:
        utilization = track_effort / track_capacity
        IF utilization > 0.85:
            risks.push({
                type: 'high_utilization',
                message: `Track '${track}' at ${round(utilization*100)}% utilization`,
                track: track
            })

    // External dependency warnings
    IF external_deps.length > 0:
        risks.push({
            type: 'external_dependencies',
            message: `${external_deps.length} tasks depend on work outside this delivery`,
            tasks: external_deps
        })

    RETURN {
        delivery: delivery_id,
        status: feasible ? 'FEASIBLE' : 'NOT_FEASIBLE',
        risks: risks,
        summary: {
            total_tasks: scope_tasks.length,
            completed: done_tasks.length,
            remaining: remaining_tasks.length,
            effort_hours: { required: total_effort, budget: budget_hours },
            capacity_hours: { available: total_capacity },
            pert: { mean: pert_total, stddev: pert_stddev },
            dates: {
                target: delivery.target_date,
                projected: schedule.projected_completion,
                buffer_days: business_days(schedule.projected_completion, delivery.target_date)
            },
            critical_path: cpm.critical_path,
            critical_path_hours: cpm.project_duration_hours
        }
    }
```

### 8.2 Feasibility Report Format

```
╔══════════════════════════════════════════════════════════════════╗
║                   Delivery Feasibility: MVP                     ║
╠══════════════════════════════════════════════════════════════════╣
║ Status:            FEASIBLE (with risks)                        ║
║ Target date:       2026-06-01                                   ║
║ Projected date:    2026-05-22                                   ║
║ Buffer:            7 working days                               ║
╠══════════════════════════════════════════════════════════════════╣
║ PROGRESS                                                        ║
║ Tasks:             18 total | 4 done | 14 remaining             ║
║ Effort:            178h required | 200h budgeted | 22h headroom ║
║ PERT estimate:     178h ± 14h (1σ)                              ║
╠══════════════════════════════════════════════════════════════════╣
║ CAPACITY (12 weeks remaining)                                   ║
║ backend:           91.8 h/wk → 1101h total (16% utilized)      ║
║ frontend:          61.2 h/wk →  734h total (12% utilized)      ║
╠══════════════════════════════════════════════════════════════════╣
║ CRITICAL PATH (68h)                                             ║
║ PM-100 → PM-101 → PM-103 → PM-105                              ║
║ Wall-clock:        ~4.2 weeks at current parallelism            ║
╠══════════════════════════════════════════════════════════════════╣
║ RISKS                                                           ║
║ ⚠ Backend track at 87% utilization in weeks 3–5                 ║
║ ⚠ PM-103 has determinism=low (consider spike first)             ║
║ ⚠ 2 tasks depend on external delivery "Platform v2"             ║
╚══════════════════════════════════════════════════════════════════╝
```

---

## 9. Schedule Simulation

The schedule simulator assigns tasks to weekly time slots, respecting dependencies, capacity, track assignments, and WIP limits.

### 9.1 Simulation Algorithm

```
FUNCTION simulate_schedule(tasks, graph, delivery, today):
    // Initialize capacity ledger
    ledger = build_capacity_ledger(delivery, graph.resources, today)
    schedule = {}     // task_id → { start_week, end_week, track }
    current_week = 0

    // Get tasks in topological order
    ordered = topological_sort(tasks, graph)

    // Track WIP per week per track
    wip = {}          // track → week → count of in-progress tasks

    FOR EACH task IN ordered:
        IF task.status IN ['done', 'canceled']:
            schedule[task.id] = { already_complete: true }
            CONTINUE

        // Find earliest start: after all dependencies complete
        earliest_start = 0
        FOR EACH dep_id IN task.depends_on:
            IF schedule[dep_id]?.end_week IS NOT NULL:
                earliest_start = max(earliest_start, schedule[dep_id].end_week + 1)

        // Find first week with available capacity and WIP room
        week = earliest_start
        WHILE true:
            has_capacity = ledger.slots.get(task.track)?.get(week) > 0
            has_wip_room = (wip[task.track]?.[week] ?? 0)
                < graph.tracks.get(task.track)?.constraints.max_concurrent_tasks ?? Infinity

            IF has_capacity AND has_wip_room:
                BREAK
            week += 1
            IF week > MAX_WEEKS:
                RETURN { error: 'schedule_overflow', task: task.id }

        // Allocate
        result = allocate(ledger, task, week)
        schedule[task.id] = {
            start_week: result.start_week,
            end_week: result.end_week,
            track: task.track
        }

        // Update WIP tracking
        FOR w IN result.start_week..result.end_week:
            wip[task.track] = wip[task.track] ?? {}
            wip[task.track][w] = (wip[task.track][w] ?? 0) + 1

    // Projected completion
    latest_end = max(s.end_week FOR s IN schedule.values() WHERE NOT s.already_complete)
    projected_date = week_to_date(today, latest_end)

    RETURN {
        schedule: schedule,
        projected_completion: projected_date,
        total_weeks: latest_end + 1,
        utilization_by_track: compute_utilization(ledger)
    }
```

### 9.2 What-If Scenarios

`coop plan delivery MVP --what-if` runs the simulation with modified inputs. The original data is not changed.

| Scenario | Command | Modification |
|---|---|---|
| Remove task from scope | `--without PM-104` | Remove task and its exclusive dependencies |
| Add capacity | `--add-member backend` | Add one member at default hours to a profile |
| Shift deadline | `--target 2026-07-01` | Change target date |
| Change priority | `--set PM-103:priority=p0` | Override a task's priority |

**Output:** Side-by-side comparison of original vs. scenario.

```
What-If Analysis: MVP --without PM-104

                        Original        Scenario        Delta
Target date:            2026-06-01      2026-06-01      —
Projected date:         2026-05-22      2026-05-12      -10 days
Effort (hours):         178h            152h            -26h
Headroom:               22h             48h             +26h
Critical path tasks:    4               3               -1
Status:                 FEASIBLE        FEASIBLE        —
```

---

## 10. Monte Carlo Forecasting (Phase 5)

For probabilistic delivery forecasting, the engine runs many simulated schedules with sampled task durations.

### 10.1 Algorithm

```
FUNCTION monte_carlo_forecast(delivery, graph, iterations = 10000):
    completion_dates = []

    FOR i IN 1..iterations:
        // Sample durations for all tasks
        sampled_graph = deep_copy(graph)
        FOR EACH task IN sampled_graph.nodes.values():
            task._sampled_hours = sample_duration(task)

        // Run schedule simulation with sampled durations
        result = simulate_schedule(
            delivery.scope.include.map(id => sampled_graph.nodes.get(id)),
            sampled_graph, delivery, today
        )
        completion_dates.push(result.projected_completion)

    // Sort and compute percentiles
    completion_dates.sort()
    RETURN {
        p50: completion_dates[iterations * 0.50],  // 50% chance by this date
        p75: completion_dates[iterations * 0.75],
        p85: completion_dates[iterations * 0.85],
        p95: completion_dates[iterations * 0.95],
        mean: mean(completion_dates),
        stddev: stddev(completion_dates),
        histogram: bucket(completion_dates, week_buckets)
    }
```

### 10.2 Output

```
Monte Carlo Forecast: MVP (10,000 simulations)

Probability of completion by target (2026-06-01):  87%

  Date          Probability
  2026-05-08    50%   ██████████████████████████████
  2026-05-19    75%   █████████████████████████████████████████
  2026-05-26    85%   ████████████████████████████████████████████████
  2026-06-09    95%   ████████████████████████████████████████████████████████

Recommendation: Target is achievable with 87% confidence.
Risk: 13% chance of 1-2 week overrun.
```

---

## 11. Performance Specifications

All targets assume the index is current. Index rebuild time is excluded.

| Operation | 100 tasks | 1,000 tasks | 10,000 tasks |
|---|---|---|---|
| `coop graph next` | < 20ms | < 100ms | < 300ms |
| `coop graph validate` | < 30ms | < 150ms | < 500ms |
| `coop plan delivery` | < 50ms | < 250ms | < 1s |
| Monte Carlo (10k runs) | < 1s | < 5s | < 30s |
| Index rebuild | < 100ms | < 500ms | < 3s |

**Bottleneck analysis:**

- Graph operations are O(V + E). At 10K tasks with average 3 dependencies each, this is ~40K operations per traversal.
- Scoring is O(V) for ready tasks. Typically 10–20% of total tasks are ready, so 1,000–2,000 scoring operations at 10K scale.
- Monte Carlo is the only computationally expensive operation. At 10K tasks × 10K iterations = 100M scoring operations. This can be parallelized with Web Workers or Node.js worker threads.
- The SQLite index (Architecture v2.0, Section 25) keeps load times constant regardless of file count.

---

## 12. Configuration Reference

All scheduling parameters are configurable in `.coop/config.yml`:

```yaml
scheduling:
  algorithm: critical-path         # critical-path | priority-first | manual

  velocity_window_weeks: 4         # Lookback for velocity calculation

  weights:
    priority:
      p0: 100
      p1: 75
      p2: 50
      p3: 25
    urgency:
      days_7: 40
      days_14: 25
      days_28: 10
    dependency_unlock:
      gte_5: 30
      gte_3: 20
      gte_1: 10
      transitive_cap: 15
    critical_path: 35
    determinism:
      high: 30
      medium: 15
      low: 0
      experimental: -10
    executor_fit:
      match: 15
      mismatch: -15
    type:
      bug: 10
      spike: 5
      feature: 0
      chore: 0
    complexity_penalty:
      trivial: 0
      small: 0
      medium: -10
      large: -25
      unknown: -40
    risk_penalty:
      low: 0
      medium: -10
      high: -25
      critical: -40

  complexity_fallback_hours:
    trivial: 1
    small: 4
    medium: 12
    large: 32

  monte_carlo:
    default_iterations: 10000
    max_iterations: 50000
    parallel_workers: 4
```

---

## 13. CLI Command Mapping

| Command | Pipeline Stages | Engine Functions |
|---|---|---|
| `coop graph validate` | 1–2 | `loader`, `validator` |
| `coop graph show` | 1–2 | `loader`, `dag` (render) |
| `coop graph next` | 1–4 | `loader`, `readiness`, `scorer` |
| `coop graph next --track X` | 1–4 | + track filter |
| `coop graph critical-path MVP` | 1–2, 7 | `loader`, `critical-path` |
| `coop graph blocked` | 1–3 | `loader`, `readiness` (blocked set) |
| `coop plan delivery MVP` | 1–6 (all) | Full pipeline |
| `coop plan delivery MVP --what-if` | 1–6 | Full pipeline with cloned inputs |
| `coop plan delivery MVP --monte-carlo` | 1–6, 10 | Full pipeline + Monte Carlo |
| `coop plan capacity backend` | 1, 5 | `loader`, `capacity` |
| `coop run task PM-101` | 1, 3 (readiness check) | `loader`, `readiness` → then handoff to `@heypkv/coop-ai` |

---

## 14. Implementation Phasing

Aligned with Architecture v2.0 roadmap:

**Phase 1 (Weeks 1–6):** `loader`, `dag` (topological sort, cycle detection), `validator`, `readiness`. Enough for `coop graph validate`, `coop graph show`, `coop graph next` (without scoring — just readiness-based).

**Phase 2 (Weeks 7–12):** `scorer` (all components), `capacity` (static model, no availability windows), `critical-path` (forward/backward pass), `feasibility` (full report), `simulator` (deterministic, no sampling). Enough for `coop plan delivery`.

**Phase 3 (Weeks 13–18):** Availability windows in capacity model, WIP limit enforcement, velocity tracking from historical run data, incremental index updates.

**Phase 4 (Weeks 19–26):** AI executor capacity tracking (token budgets), executor-fit scoring, agent routing integration, `coop run task` readiness gate.

**Phase 5 (Weeks 27–34):** Monte Carlo simulator, what-if scenario engine, dynamic reprioritization on state changes, `delivery.at_risk` event emission, PERT-Beta distribution sampling.

**Phase 6 (Weeks 35–44):** Multi-delivery conflict resolution (shared capacity across deliveries), optimization-based scheduling (ILP via OR-Tools), reinforcement learning hooks for scheduling policy improvement, cross-repository dependency resolution.

---

## 15. Testing Strategy

Each engine module requires:

**Unit tests (per function):**

- `dag.ts`: Cycle detection (positive/negative), topological sort correctness, edge cases (empty graph, single node, diamond dependencies).
- `readiness.ts`: All status combinations, dependency chain resolution, canceled dependency handling.
- `scorer.ts`: Each weight component in isolation, composite score calculation, edge cases (missing fields, null values).
- `capacity.ts`: Effective capacity with and without overheads, availability windows, allocation and deallocation, WIP enforcement.
- `critical-path.ts`: Forward/backward pass correctness, parallel track handling, single-chain graph, wide graph.
- `feasibility.ts`: Feasible and infeasible scenarios, budget vs. capacity vs. schedule failures.
- `simulator.ts`: Deterministic schedule, multi-week spanning, dependency ordering preserved.

**Integration tests:**

- Load a `.coop/` directory with 20+ tasks, run full pipeline, verify output.
- Modify a task, verify incremental index update and re-scheduling.
- What-if scenario produces different results than baseline.

**Property-based tests:**

- Any valid topological ordering respects all dependencies.
- Critical path duration ≤ sum of all task durations.
- Critical path duration ≥ longest single-chain duration.
- Schedule simulation never assigns a task before its dependencies complete.
- Monte Carlo p50 ≤ p75 ≤ p85 ≤ p95.

**Benchmark tests:**

- 100 / 1,000 / 10,000 task graphs: verify performance targets in Section 11.

---

## Appendix: Cross-Reference to Architecture v2.0

| Scheduler Section | Architecture v2.0 Section |
|---|---|
| Pipeline stages | Section 11 — Delivery Planning Engine |
| Readiness computation | Section 6 — Task State Machine |
| Graph operations | Section 7 — Task Graph (DAG) |
| Capacity computation | Section 9 — Resource Model |
| WIP limits | Section 8 — Tracks |
| Feasibility report | Section 11.1 — Feasibility Analysis |
| What-if scenarios | Section 11.2 — What-If Scenarios |
| Critical path | Section 7 — Computed Properties |
| Performance targets | Section 17 — Indexing Strategy |
| CLI commands | Section 23 — Command Reference |
| Configuration | Section 3 — Configuration |
| Event emission | Section 14 — Event System and Hooks |

---

## Appendix: Cross-Reference to Task Schema v2.0

| Scheduler Input | Schema Field | Schema Section |
|---|---|---|
| Priority scoring | `priority` | Section 6, Layer B |
| Dependency graph | `depends_on` | Section 6, Layer B |
| Track assignment | `track` | Section 6, Layer B |
| Delivery scoping | `delivery` | Section 6, Layer B |
| Effort estimation | `estimate` (PERT) | Section 7, Layer C |
| Effort fallback | `complexity` | Section 7, Layer C |
| Determinism scoring | `determinism` | Section 7, Layer C |
| Resource allocation | `resources` | Section 7, Layer C |
| Executor routing | `execution.executor` | Section 8, Layer D |
| Risk penalty | `risk.level` | Section 9, Layer E |
| Governance gate | `governance.approval_required` | Section 9, Layer E |
| Computed outputs → | `scheduling_score`, `critical_path_member`, `slack_hours` | Section 10, Computed Fields |

---

**END OF DOCUMENT**
