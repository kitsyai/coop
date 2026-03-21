# COOP v3 Review Brief

Use this brief before reviewing the v3 design docs.

## Review Goal

Review the proposed next-stage COOP architecture as a coherent change set, not as isolated features.

Documents to review together:
- `docs/coop_architecture_v3.md`
- `docs/coop_task_schema_v3.md`
- `docs/coop_records_plan.md`
- `docs/coop_identity_actions_plan.md`

## Product Problem This Change Set Solves

COOP currently does planning reasonably well, but it is still weak at:
- storing execution-time truth
- expressing multi-user and multi-agent collaboration safely
- handling richer reviewer, tester, and release workflows
- preserving the gap between reference intent and current implementation state over time

Right now, important execution context still leaks into:
- chat transcripts
- ad hoc docs
- agent responses
- implicit branch behavior

The goal of this change set is to make COOP robust enough to act as:
- the planning system of record
- the execution-truth ledger
- the orchestrator for human, agent, and CI roles
- the surface that can later support guarded multi-user mutation and merge workflows

## What Is Changing Architecturally

### 1. Architecture baseline moves to v3

The published v2 architecture no longer matches the actual COOP product shape.
The system already introduced:
- multi-project workspaces under `.coop/projects/<project.id>/...`
- richer task planning fields
- stronger agent-oriented CLI and help surfaces

v3 is the new baseline that explicitly adds:
- project-scoped execution records
- task, track, and system summaries
- principal, role, and named action concepts
- merge-work overlays for multi-user collaboration

### 2. Task schema aligns to v3

The old task schema still assumed the v2 world.
This review set now includes a task schema v3 that makes explicit:
- project-scoped task paths
- planning-time `execution` versus execution-time `execution_state`
- task rendering and validation expectations for record-linked execution truth

### 3. Execution truth becomes first-class

COOP separates:
- `tasks` for planning truth and current lifecycle state
- `runs` for low-level runtime telemetry
- `records` for semantic SDLC history

This is a deliberate design choice. Records do not replace runs.

### 4. Identity becomes a pluggable overlay

COOP introduces first-class principals:
- humans
- agents
- services

These principals can hold roles such as:
- implementer
- reviewer
- tester
- release-signer
- admin

The same underlying agent family may appear more than once as different principals.
Example:
- `codex_impl`
- `codex_review`

### 5. Named actions become first-class

Not every workflow is just `run task`.
COOP needs configured actions such as:
- `release-testing`
- `branch-review`
- later `release-signoff`

Actions should support delivery-scoped, diff-scoped, and system-scoped workflows, not just task-scoped work.

### 6. Collaboration moves toward replayable mutations

COOP introduces a merge-work direction where:
- users and agents can later work in user-scoped overlays
- canonical `.coop` state is merged intentionally by an authorized principal
- semantic replay is preferred over raw file conflict resolution

In this review set, merge-work is still reserved architecture and layout, not yet an active runtime surface.

## New Entities and Concepts To Evaluate

### Architecture v3 doc

Focus on whether the overall system boundaries are coherent:
- workspace layout
- tasks vs runs vs records
- principals, roles, and actions
- merge-work overlays
- index and archive implications
- doctor and integrity surfaces

### Task schema v3 doc

Focus on whether tasks are now aligned to the architecture:
- `execution_state` placement and meaning
- planning-time versus execution-time separation
- rendering and validation consequences

### Records plan

Focus on whether execution-time truth is modeled safely:
- record schema and storage
- task execution summary cache
- review, rework, regression, deviation, and reference-change scenarios
- task, track, and system summaries
- publishable summaries and integrity rules

### Identity and actions plan

Focus on whether role-based orchestration is sufficiently defined:
- principal model
- role model
- policy namespace
- named action model
- diff-aware review and testing context
- integration with runs, records, and later merge-work

## Review Questions

Please review this as a product and architecture change set.

Focus on:
1. structural contradictions or missing definitions that would block implementation
2. overlaps between entities or layers that are still ambiguous
3. missing high-frequency SDLC scenarios
4. weak boundaries between planning truth, execution truth, identity, actions, and collaboration
5. missing CLI, UI, MCP, or API implications
6. Git-native traceability, integrity, and merge concerns
7. whether these docs together are decision-complete enough to split into backlog tasks and a dedicated `v3` track

## Review Style Requested

- findings first
- ordered by severity
- concrete references to sections or missing concepts
- call out contradictions between the docs if any
- do not rewrite the docs unless a small example is necessary to explain a blocking issue
