# COOP Architecture v3

**Status:** Proposed architecture baseline  
**Date:** 2026-03-22  
**Supersedes:** `docs/coop_architecture_v2.md` for future work once accepted

---

## 1. Purpose

COOP is a planning, execution, and delivery truth layer that sits between AI agents and deterministic product outcomes. AI talks to COOP for plans; COOP talks to AI for planning and execution.

COOP has moved beyond the architecture captured in v2.

The current product already introduced:
- multi-project workspaces under `.coop/projects/<project.id>/...`
- richer task planning fields such as `acceptance`, `tests_required`, and `origin`
- stronger agent-oriented CLI and help surfaces
- DAG-based task selection (`coop next task --delivery MVP`)

The next architectural baseline also needs to absorb:
- execution-phase records
- task, track, and system summaries
- a first-class identity and role surface for humans, agents, and services
- named actions and diff-aware execution
- a context assembly protocol for agent handoff
- quality gates for progression control
- a merge-work model for multi-user mutation control and safer collaboration
- drift detection, agent handoff context, and regression provenance as future capabilities enabled by the record foundation

This document is the canonical architectural baseline for that next phase.

---

## 2. Design Principles

1. **Git remains the database.**
   - Canonical state lives in the repository.
   - History remains Git history.

2. **Workspace first, project scoped.**
   - COOP supports multiple projects inside one workspace.
   - All canonical project state is isolated under the project root.

3. **Planning truth and execution truth are distinct.**
   - tasks store planning truth and current summary
   - runs store runtime telemetry
   - records store semantic execution history

4. **Identity is first-class but pluggable.**
   - humans, agents, and services should be addressable principals
   - authorization and workflow rules should target those principals explicitly
   - repos that do not need rich identity controls can keep the layer minimal

5. **Canonical writes remain controlled.**
   - agents and tools use COOP surfaces, not direct `.coop` mutation

6. **Collaboration should prefer replayable deltas over raw file conflicts.**
   - multi-user work should be representable as user-scoped mutations that can be merged into canonical state deliberately

7. **Records are the foundation for intelligence.**
   - the append-only execution ledger is not just for audit; it is the data substrate for drift detection, agent handoff context, regression provenance, and future AI-powered quality gates
   - schema and linking decisions must be made with these downstream capabilities in mind

8. **COOP owns the conversation contract with AI.**
   - what an agent receives before execution (context assembly) and what it must return after execution (output contract) are COOP-defined protocols, not agent-specific integrations
   - deterministic delivery requires deterministic handoff

9. **Progression is gated, not assumed.**
   - tasks, tracks, and deliveries advance only when configurable quality conditions are satisfied
   - gates are advisory in early releases and progressively strictable

---

## 3. Workspace Layout

```text
.coop/
  config.yml
  .ignore
  .gitignore
  logs/
  projects/
    <project.id>/
      config.yml
      schema-version
      ideas/
      tasks/
      tracks/
      deliveries/
      resources/
      records/
      runs/
      templates/
      plugins/
      hooks/
      decisions/
      history/
        tasks/
        deliveries/
        records/
      work/
        users/
          <principal-id>/
            proposals/
            drafts/
            logs/
      .index/
```

### 3.1 Workspace config

`.coop/config.yml` stores workspace-level settings such as:
- `version`
- `current_project`
- shared/global defaults where appropriate

### 3.2 Project config

`.coop/projects/<project.id>/config.yml` stores project-level settings such as:
- project identity
- id prefixes
- naming templates
- scheduling defaults
- AI config
- artifact config
- identity and authorization config
- named action config
- quality gate config
- context assembly defaults

---

## 4. Core Entities

### 4.1 Ideas
Ideas remain the lightweight origin of work.

### 4.2 Tasks
Tasks remain the canonical unit of planned work and current lifecycle state.

### 4.3 Tracks
Tracks remain execution lanes and capacity boundaries.

### 4.4 Deliveries
Deliveries remain scope, target, and planning containers.

### 4.5 Runs
Runs remain append-only runtime telemetry created by `coop run ...`.

### 4.6 Records
Records become the semantic SDLC ledger for execution-time truth.

### 4.7 Decisions
Decisions remain durable architecture and governance artifacts.

Decisions gain explicit linkage to deviation records. When an intentional deviation is recorded, the deviation record should reference the authorizing decision via `decision_ref`. When a decision is made during execution, the resulting decision record should be linkable from deviation, followup, or review_note records.

### 4.8 Work overlays
User-scoped work overlays hold proposed or in-progress mutations before they are merged into canonical state in guarded collaboration flows.

---

## 5. Planning Truth vs Execution Truth

### 5.1 Tasks
Tasks own:
- identity
- lifecycle state
- dependencies
- acceptance criteria
- tests required
- planning refs
- compact execution summary cache

### 5.2 Runs
Runs own:
- execution target metadata
- step telemetry
- timings
- exit codes
- token usage
- low-level execution notes

### 5.3 Records
Records own:
- implementation claims
- verification claims
- deviations
- regressions
- follow-up discoveries
- review notes
- reference changes
- published summaries

This separation is required. COOP should not collapse task state, run telemetry, and semantic SDLC history into one entity.

### 5.4 Record linkage graph

Records form a directed graph through their linking fields:
- `record_refs` links related records (cross-task, cross-kind)
- `links.supersedes` captures correction chains
- `links.caused_by` captures causal provenance (a regression in task B caused by implementation in task A)
- `links.promoted_to` captures record-to-task/bug/idea promotion
- `decision_ref` captures intentional deviation authorization

This graph is the foundation for future capabilities:
- **Drift detection** traverses implementation and deviation records against authority refs to compute reference-vs-reality delta
- **Agent handoff context** assembles upstream implementation summaries, open deviations, and open findings for a target task's dependency chain
- **Regression provenance** traces `caused_by` links to identify which implementation introduced a downstream regression
- **Decision-deviation linkage** distinguishes intentional scope changes from accidental drift

These capabilities are not implemented in the first release, but the record schema and linking fields must support them from day one.

---

## 6. Context Assembly Protocol

### 6.1 Problem

When an agent picks up a task, it needs more than the task file. It needs the relevant architecture doc sections, upstream implementation state, known issues, constraints, and acceptance bar. Without a formalized protocol, every agent integration reinvents context assembly differently, and COOP loses control over what truth the agent is working from.

### 6.2 Execution context package

COOP should define a canonical execution context package that is assembled before any task or action execution begins. The package is agent-agnostic: whether the executor is Codex, Claude Code, Gemini, or a human with a terminal, the context contract is the same.

The execution context package for a task includes:

| Component | Source | Required |
|---|---|---|
| Task definition | task file frontmatter and body | Yes |
| Authority ref excerpts | `origin.authority_refs` resolved to content sections | Yes, when refs exist |
| Derived ref excerpts | `origin.derived_refs` resolved to content sections | When refs exist |
| Upstream implementation state | `execution_state.implementation_summary` from `depends_on` tasks | When dependencies exist |
| Open upstream findings | open deviation, regression, and block records on dependency tasks | When dependencies exist |
| Relevant decision records | decisions referenced by upstream deviations or by task-level refs | When decisions exist |
| Execution permissions | `execution.permissions` from task config | Yes, when configured |
| Execution constraints | `execution.constraints` from task config | Yes, when configured |
| Expected outputs | `artifacts.produces` and acceptance criteria | Yes |
| Runbook | `execution.runbook` steps | When configured |

The execution context package for a named action follows the same structure, scoped by the action's `inputs` and `scope` config rather than by a task file.

### 6.3 Assembly rules

Context assembly is deterministic and reproducible:
- all content is resolved at assembly time and included by value, not by reference
- the assembled package is a snapshot; if authority refs change during execution, that is a `reference_change` record, not a context assembly failure
- the depth of upstream dependency traversal should be configurable with a sensible default (direct dependencies plus one level, configurable via `context_assembly.dependency_depth` in project config)

### 6.4 Context assembly config

Project config should support:

```yaml
context_assembly:
  dependency_depth: 2
  include_upstream_findings: true
  include_decision_refs: true
  max_authority_excerpt_tokens: 4000
  max_upstream_summary_tokens: 2000
```

### 6.5 CLI and API surface

Target surfaces:
- `coop context-for <task-id>` assembles and outputs the context package for a task
- `coop context-for --action <n> --delivery <id>` assembles context for a named action
- `coop run task <id>` internally assembles and passes context before execution
- `coop run action <n>` internally assembles and passes context before execution
- MCP and API should expose context assembly as a readable endpoint

### 6.6 Current phase boundary

In the first release:
- context assembly is formalized as a protocol and config surface
- `coop run task` and `coop run action` use the assembled context internally
- `coop context-for` is available as a standalone command for inspection and debugging
- the full "smart" context (LLM-summarized upstream state, relevance-filtered authority excerpts) is deferred; first release uses mechanical assembly from the fields listed above

---

## 7. Execution Contract

### 7.1 Problem

COOP defines what a task is and what a record captures, but the contract between COOP and the executor — what exactly the agent receives and what it must return — is currently implicit. Without a formal contract, agents produce inconsistent outputs and COOP cannot reliably create records from execution results.

### 7.2 Input contract

The input contract is the context assembly package defined in Section 6.2, plus:
- the bound principal identity (who is executing)
- the execution mode (from runbook or action config)
- git-ref and diff context when applicable

### 7.3 Output contract

After execution, the agent must return (or COOP must be able to derive from the agent's output):
- a status signal: `success`, `failure`, `partial`
- changed file paths
- a short implementation or verification summary suitable for `execution_state.implementation_summary`
- optionally, structured record data (kind, artifacts, tests run, commands run) that COOP can use to create records

### 7.4 Liveness contract

For long-running executions:
- COOP should support a configurable timeout (`execution.constraints.max_duration_minutes`)
- agents should emit progress signals through the run telemetry surface when possible
- timeout without completion should result in a `block` record and task remaining in `in_progress`

### 7.5 Current phase boundary

In the first release:
- the input contract is implemented through context assembly
- the output contract is advisory; agents are expected to call `coop record` explicitly
- liveness is handled through existing timeout constraints
- a future release may formalize structured output parsing so COOP can auto-create records from agent responses

---

## 8. Quality Gates

### 8.1 Problem

COOP currently has advisory lifecycle warnings (warn if a task moves to `in_review` without an implementation record). But for deterministic delivery, COOP needs configurable progression rules that can enforce quality conditions at task, track, and delivery scope.

### 8.2 Gate model

A quality gate is a named condition that must be satisfied before a progression event is allowed. Gates are evaluated by COOP at the moment of progression and produce one of three results: `pass`, `warn`, `block`.

### 8.3 Progression events

Gates can be attached to:
- **task transitions**: `in_progress -> in_review`, `in_review -> done`
- **delivery commits**: a delivery cannot be marked committed without its gates passing
- **action prerequisites**: a named action (such as `release-signoff`) cannot execute until its prerequisite gates pass

### 8.4 Gate conditions

The first release should support these condition types:

| Condition | Evaluates | Example |
|---|---|---|
| `has_record` | task has a record of the specified kind | `has_record: implementation` |
| `verification_passed` | task `execution_state.verification_status` is `passed` | for `in_review -> done` |
| `no_open_findings` | task has no open deviation, regression, or block records | for `in_review -> done` |
| `all_tasks_done` | all tasks in a delivery or track are at `done` | for delivery commit |
| `summary_published` | a published summary exists and is not stale | for delivery commit |
| `action_passed` | a named action has a passing verification record | `action_passed: release-testing` for release-signoff |
| `no_unresolved_deviations` | no deviation records without `decision_ref` exist in scope | for delivery commit |

### 8.5 Gate config

Project config should support:

```yaml
quality_gates:
  enforcement: advisory | strict
  task_gates:
    to_in_review:
      - condition: has_record
        kind: implementation
        severity: warn
    to_done:
      - condition: has_record
        kind: verification
        severity: warn
      - condition: verification_passed
        severity: warn
      - condition: no_open_findings
        severity: warn
  delivery_gates:
    to_committed:
      - condition: all_tasks_done
        severity: block
      - condition: no_unresolved_deviations
        severity: warn
      - condition: summary_published
        scope: system
        severity: warn
  action_gates:
    release-signoff:
      - condition: action_passed
        action: release-testing
        severity: block
```

### 8.6 Enforcement model

First release:
- `enforcement: advisory` (default) means all gate failures produce warnings, never block
- `enforcement: strict` means `severity: block` gates actually prevent the progression
- `--force` overrides are always available, explicitly logged, and attributed to the acting principal
- `coop doctor` evaluates all configured gates and reports current state

Later:
- gate evaluation results become part of the record trail (a `gate_evaluation` record kind or metadata)
- gates can be extended with custom conditions via plugins or hooks
- delivery-scoped gates can enforce cross-track conditions

### 8.7 Relationship to lifecycle validation

The existing lifecycle warnings in the task schema (Section 10.3 of task schema v3) become a subset of quality gates. When quality gates are configured, they supersede the hardcoded warnings. When no gates are configured, the hardcoded warnings remain as the default behavior.

---

## 9. Identity, Roles, Principals, and Actions

### 9.1 Principals
COOP supports three principal kinds:
- `human`
- `agent`
- `service`

Examples:
- `pkvsi` as a human principal
- `codex_impl` as an agent principal
- `codex_review` as another agent principal using the same underlying CLI
- `ci_github` as a service principal

The same underlying CLI family may appear more than once as different principals with different roles and policies.

### 9.2 Identity surface

Project config defines principals explicitly, for example:

```yaml
identities:
  principals:
    pkvsi:
      kind: human
      display_name: Prashant
      roles: [owner, admin]
    codex_impl:
      kind: agent
      provider: codex_cli
      display_name: Codex Implementer
      roles: [implementer]
    codex_review:
      kind: agent
      provider: codex_cli
      display_name: Codex Reviewer
      roles: [reviewer]
    gemini_test:
      kind: agent
      provider: gemini_cli
      display_name: Gemini Test
      roles: [tester]
    ci_github:
      kind: service
      roles: [tester, release-signer]
```

### 9.3 Roles

COOP supports project-defined roles such as:
- `owner`
- `admin`
- `lead`
- `implementer`
- `reviewer`
- `tester`
- `release-signer`
- `viewer`

These roles become the basis for later workflow automation such as:
- AI review delegation
- test execution delegation
- release sign-off workflows
- approval requirements for state transitions or delivery commits

### 9.4 Named actions

COOP supports named actions as first-class configured behaviors.

An action is not a standalone file-backed entity. It is project configuration that defines a reusable execution surface.

An action may represent:
- task execution
- branch or PR review
- release testing
- release sign-off
- environment checks
- drift detection (future)
- agent handoff context assembly (future)

Target CLI shape:
- `coop run task <id>`
- `coop run action <n>`
- later alias-friendly forms such as `coop run release-testing`

### 9.5 Diff-aware execution context

Actions and task execution support git-aware context inputs such as:
- `--base <ref>`
- `--head <ref>`
- `--diff <range>`
- `--pr <id>` later through integrations

This is required for reviewer and tester roles.

### 9.6 Authorization

Authorization remains policy-driven and advisory unless backed by Git server controls.

Policies target principals and roles, not only free-form user names.

Action namespace should be explicit and stable. Recommended policy targets:
- `task.transition`
- `task.review`
- `task.complete`
- `record.create`
- `record.promote`
- `summary.publish`
- `work.merge`
- `action.run.<n>`

---

## 10. Merge-Work Model

### 10.1 Problem

In multi-user or multi-agent collaboration, direct canonical `.coop` mutation creates conflict pressure:
- status changes
- assignments
- record creation
- scope changes
- review findings
- summary publication

Even if Git can merge files, the semantic result may be ambiguous.

### 10.2 Model

Introduce a merge-work surface built around user-scoped overlays.

Canonical state remains under:
- `tasks/`
- `ideas/`
- `deliveries/`
- `records/`

User-scoped proposed mutations live under:
- `.coop/projects/<project.id>/work/users/<principal-id>/...`

These overlays are replayable deltas, not independent copies of the entire canonical backlog.

### 10.3 Current phase boundary

In the current phase, the `work/users/...` layout is reserved only.

That means:
- directories may exist in the architecture and workspace scaffolding
- no production read or write paths should depend on overlays yet
- records, identities, and actions remain overlay-unaware until a dedicated merge-work spec lands

### 10.4 Intended overlay content

Examples for the later merge-work spec:
- task transition proposals
- assignment proposals
- record drafts
- review decisions
- follow-up promotions
- summary publication drafts
- delivery scope proposals
- re-planning proposals (see Section 15.3)

### 10.5 Intended merge-work workflow

Typical guarded collaboration flow:

1. user or agent records work in their own overlay
2. `coop work diff` shows semantic delta against canonical state
3. authorized principal runs `coop merge work <principal-id>`
4. COOP replays valid deltas onto canonical state
5. resulting canonical files are written once by COOP

This gives Git-like rebase and cherry-pick semantics at the COOP mutation layer.

---

## 11. Records and Summaries

### 11.1 Records

Add project-scoped records under:
- `.coop/projects/<project.id>/records/`

Records are append-only semantic execution history.

### 11.2 Summary scopes

The first release supports:
- `task`
- `track`
- `system`

Do not use `module` until COOP defines a real module entity.

### 11.3 Summary outputs

COOP supports:
- derived summaries on demand
- persisted summary artifacts plus summary records

Output formats:
- `text`
- `markdown`
- `json`

### 11.4 Integrity

Published summary records capture:
- source record IDs
- source coverage boundary (`covers_through`)
- `content_hash` using SHA-256
- artifact path

This allows stale-summary detection.

Verification triggers:
- `coop doctor` checks for stale summaries (records newer than `covers_through`) and for `content_hash` mismatch against the current artifact file content
- `coop summarize ... --publish` reports if an existing published summary will be superseded

---

## 12. Events and Integration Surfaces

### 12.1 Events

Add events for the new execution-truth layer:
- `record.created`
- `record.resolved`
- `record.promoted`
- `record.superseded`
- `summary.published`
- `work.merged`
- `gate.evaluated` (future, when gate results become part of the record trail)

### 12.2 CLI

New command families implied by this architecture:
- `coop record ...`
- `coop summarize ...`
- `coop context-for ...`
- `coop work ...`
- `coop doctor`
- `coop run action <n>`
- `coop check drift ...` (future, reserved)
- `coop health ...` (future, reserved)
- `coop propose ...` (future, reserved for re-planning)

Existing command families affected:
- `coop next task` already supports DAG-based task selection; quality gate evaluation should be integrated into its output (surface gate warnings alongside task recommendations)

Named actions should support both task-scoped and non-task-scoped execution.
Examples:
- `coop run action release-testing --delivery MVP`
- `coop run action branch-review --base main --head feature/bill`

`coop doctor` should diagnose at minimum:
- workspace and project resolution
- task execution cache drift versus records
- dangling `record_refs` and `run_refs`
- tasks completed without implementation or verification records, as warnings
- summary staleness markers and content hash integrity
- reference hash integrity where configured
- principals referenced in records or runs but missing from project config
- quality gate evaluation for all configured gates
- context assembly config validity
- launcher and environment issues that materially affect COOP usage

### 12.3 MCP and API

The MCP and API layers must expose the same concepts:
- create, list, and show records
- summarize task, track, and system
- assemble and inspect execution context for a task or action
- evaluate quality gates for a task, track, or delivery
- inspect and merge work overlays when that surface is implemented
- inspect principal and role context where relevant
- invoke configured actions with explicit inputs
- pass git-ref and diff context into reviewer and tester flows
- bind MCP sessions to explicit principal identity

---

## 13. Merge and Conflict Strategy

### 13.1 Canonical files

Canonical task, idea, delivery, and record files remain Git-mergeable.

### 13.2 Record merges

Records merge by union because they are append-only.

Recommended `.gitattributes` entry for future rollout:

```gitattributes
.coop/projects/*/records/*.md merge=coop-record-union
```

### 13.3 Task execution cache merges

Task execution summary caches prefer recomputation from records after merge.
If recomputation is not available, use last-writer-wins on `updated` as a fallback only.

### 13.4 Overlay merges

Work overlays are replayed semantically rather than line-merged directly into canonical state.
This is the core benefit of the merge-work surface.

---

## 14. Index and Archive Strategy

### 14.1 Index

Indexes remain derived and project-scoped under:
- `.coop/projects/<project.id>/.index/`

They must include:
- task graph cache
- task execution summary cache
- record lookup indexes
- record linkage graph (for future drift detection, provenance, and handoff queries)
- summary staleness markers
- quality gate evaluation cache
- active overlay and work status once merge-work exists
- health metrics aggregates (future, for observability)

### 14.2 Archive

Archive remains a first-class future capability.
At minimum the architecture must reserve:
- `.coop/projects/<project.id>/history/records/`

Active queries should default to current state; archive-aware views should be explicit.

---

## 15. Future Capabilities Enabled by Records

This section documents architectural intentions that the record foundation must support. These are not implemented in the first release but shape schema and linking decisions now.

### 15.1 Automated drift detection

`coop check drift --task <id>` (future) will compare:
- the task's `origin.authority_refs` and `acceptance` criteria (reference intent)
- the task's implementation records and `execution_state.implementation_summary` (implemented state)

This comparison will use an LLM to identify semantic gaps and deviations that were not explicitly recorded. The output will be a draft deviation or followup record that a human or authorized agent can review and promote.

Required record foundations:
- `reference_refs` on implementation records must reliably point back to the authority sections
- `origin.snapshot_sha256` on tasks must be populated so drift detection can determine whether the reference itself changed
- deviation records must support a `decision_ref` field so intentional deviations can be distinguished from accidental drift

### 15.2 Agent handoff context (smart mode)

The first release provides mechanical context assembly (Section 6). A future release will add LLM-powered smart context:
- relevance-filtered authority excerpts instead of full sections
- LLM-summarized upstream state instead of raw implementation summaries
- risk-aware context that highlights upstream findings most likely to affect the target task

Required foundations:
- `links.caused_by` must be populated on regression records
- `related_tasks` must be used for cross-task impact records
- `record_refs` must link related records across tasks

### 15.3 Re-planning proposals

Agents and humans discover during execution that the plan needs to change: a task should be split, a dependency is missing, an estimate is wrong, the approach in the spec is unworkable.

A future `coop propose` command family will let principals submit plan mutations through COOP:
- `coop propose split-task <id>` — propose splitting a task into subtasks
- `coop propose add-dependency <task> --on <task>` — propose a new dependency
- `coop propose revise-estimate <task>` — propose an estimate revision
- `coop propose new-task` — propose a task that emerged from execution

Re-planning proposals are a natural extension of the merge-work overlay model. They are semantic planning mutations, not file-level changes.

In the first release, this is handled through followup records and manual task creation. The `propose` surface is reserved.

### 15.4 Regression provenance

At track and system summary scope, the system should be able to trace regressions to their causal implementation. When a regression record on task B includes `links.caused_by: [REC-104]` pointing to an implementation record on task A, summaries should surface this causal chain.

Required record foundations:
- `links.caused_by` must be consistently populated
- summary aggregation logic must traverse `caused_by` links across tasks within the same track or delivery

### 15.5 Decision-deviation linkage

Intentional deviations (scope cuts, architectural pivots, accepted tech debt) are qualitatively different from accidental drift. The system must distinguish them.

Required record foundations:
- deviation records must support a `decision_ref` field pointing to a decision record ID
- summary outputs must separate intentional deviations (those with a `decision_ref`) from unresolved deviations (those without)

### 15.6 Observability and project health

`coop health` (future) will derive project health metrics from records and task state:
- **velocity**: tasks completed and records created per unit time
- **drift rate**: deviation records per implementation record, trending over time
- **verification coverage**: percentage of completed tasks with `verification_status: passed`
- **finding resolution rate**: time from record creation to resolution for regressions and blocks
- **rework rate**: frequency of `in_review -> todo` transitions

These metrics are all derivable from existing record and task data. The index strategy (Section 14.1) reserves space for temporal health aggregates.

---

## 16. Architectural Boundaries

COOP is the planning, execution truth, and delivery control layer. It is not an orchestrator, a real-time collaboration platform, or a hosted service. This section defines what belongs inside COOP and what belongs in adjacent layers.

### 16.1 What COOP owns

- task graph, DAG-based scheduling, and `coop next task` selection
- execution context assembly and output contract
- record creation, storage, and linkage
- summary generation and drift analysis
- quality gate evaluation
- identity, authorization, and principal attribution
- merge-work and collaboration control
- all CLI, MCP, and API surfaces for the above

### 16.2 What belongs in adjacent layers (not in COOP core)

#### Workflow orchestration engine

A full DAG executor that automatically picks the next task, assigns it to an agent, chains execution, and loops until the delivery is complete is a valuable capability. It should be built as a thin orchestration layer **on top of** COOP, not inside it.

COOP already provides the primitives this layer needs: `coop next task` for DAG selection, `coop context-for` for handoff, `coop record` for result capture, quality gates for progression. The orchestrator consumes these primitives and adds scheduling, retry logic, parallelism, and agent dispatch.

This separation matters because the orchestrator may be a hosted service, a CI pipeline, a local script, or a third-party tool. COOP should not assume or constrain the orchestration model.

#### Real-time collaboration and presence

COOP is git-based and asynchronous by design. Real-time features like presence indicators, live cursors, or synchronous editing belong in a premium hosted layer above COOP, not inside the core.

The merge-work model supports async collaboration natively. Real-time sync, if ever needed, should be a premium capability that reads and writes through COOP surfaces, not a replacement for the git-based truth model.

#### Agent capability registry

Knowing which agent is best at which language, framework, or task type is useful for intelligent task assignment. But maintaining a capability registry is premature for the current phase. The principal model with its optional `capabilities` field is a sufficient hook. A dedicated capability-matching and routing layer can be built later when there is enough data from execution records to inform it.

#### Hosted identity and multi-tenant auth

COOP identity is project-local and git-portable. Organization-wide identity federation, SSO, and hosted multi-tenant auth are enterprise features that belong in a hosted layer above COOP, not in the core protocol.

---

## 17. Migration and Compatibility

This architecture implies a new schema and documentation baseline.

The next doc and schema updates should include:
- task schema update for `execution_state`
- run schema update for non-task action targets
- new record schema including `decision_ref` and linkage fields
- config update for `id_prefixes.record`
- config update for `identities` and role mapping
- config update for named `actions`
- config update for `quality_gates`
- config update for `context_assembly`
- future config update for collaboration mode and overlay policy

This should be treated as the v3 architecture baseline even if package semver does not immediately jump to 3.x.

---

## 18. Immediate Follow-on Specs

This architecture should be followed by these detailed specs:

1. task schema v3
   - `execution_state`
   - project-scoped paths
   - execution cache rendering and validation

2. execution records and summaries
   - command behavior
   - schema
   - cache rules
   - linkage fields for future drift detection and provenance

3. identities, roles, and authorization
   - principal model
   - policy model
   - role semantics

4. action and diff-aware execution
   - action config schema
   - git-ref and diff inputs
   - reviewer, tester, and release flows
   - run target model for non-task actions

5. context assembly protocol
   - context package schema
   - assembly rules and config
   - execution contract (input, output, liveness)

6. quality gates
   - gate condition types and evaluation
   - config schema
   - enforcement model and progressive strictness
   - integration with lifecycle transitions and delivery commits

7. merge-work collaboration surface
   - overlay schema
   - replay rules
   - merge semantics
   - admin and canonical application flow

---

## Appendix A. Glossary

- **Action:** A named, config-defined execution surface such as `release-testing` or `branch-review`.
- **Agent Handoff Context:** A synthesized execution briefing assembled from upstream records for an agent picking up dependent work. Mechanical assembly in first release; smart mode is a future capability.
- **Context Assembly:** The protocol by which COOP assembles a deterministic execution context package before task or action execution begins.
- **Decision Ref:** A link from a deviation record to the decision record that authorized the deviation.
- **Drift Detection:** Automated comparison of reference intent against implemented state using records and LLM analysis. Future capability.
- **Execution Contract:** The formalized input, output, and liveness agreement between COOP and an executor (human or agent).
- **Execution State:** The compact task-level cache of current execution truth derived from records.
- **Principal:** A first-class human, agent, or service identity used by COOP.
- **Quality Gate:** A named, configurable condition that must be satisfied before a task, track, or delivery can advance to the next lifecycle stage.
- **Record:** An append-only semantic SDLC ledger entry capturing implementation, verification, deviation, regression, review, or summary facts.
- **Reference Change:** A record describing that the authority or reference document changed while work was in progress.
- **Regression Provenance:** The causal chain from a regression record back to the implementation record that introduced it, via `links.caused_by`. Future capability.
- **Re-planning Proposal:** A structured plan mutation submitted by an agent or human through COOP. Future capability.
- **Run:** A low-level execution telemetry log for `coop run ...` invocations.
- **Summary Artifact:** A human-readable published output derived from records and linked by a summary record.
- **Work Overlay:** A user-scoped proposed mutation set replayed later onto canonical state.
