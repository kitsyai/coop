# COOP Identity, Roles, Actions, and Authorization Plan

**Status:** Proposed implementation plan  
**Date:** 2026-03-22  
**Depends on:** `docs/coop_architecture_v3.md`

---

## 1. Purpose

COOP currently treats actors mostly as free-form strings. That is insufficient for the next layer of orchestration.

The system now needs to support:
- multiple humans, agents, and services as first-class principals
- role-based execution such as implementer, reviewer, tester, and release-signer
- reuse of the same underlying agent CLI in multiple roles
- named actions such as `release-testing` and `branch-review`
- git-ref and diff-aware execution for review and test flows
- policy-driven authorization that can govern task transitions, record creation, action execution, delivery commits, and merge-work application

This document defines the pluggable identity and action layer that sits above COOP core planning entities and below workflow execution surfaces.

This layer is an enabler, not a differentiator. Its primary purpose is to ensure that records, summaries, and future capabilities like drift detection and agent handoff have reliable principal attribution and role-based execution semantics.

---

## 2. Design Principles

1. **Identity is an overlay, not a core planning requirement.**
   - solo and local repos can use COOP with minimal identity config
   - richer roles and policies become active only when configured

2. **Principals are first-class.**
   - humans, agents, and services are all principals
   - every workflow action should be attributable to a principal

3. **Roles are policy handles, not hardcoded executors.**
   - the same agent family may appear as multiple principals in different roles
   - roles drive authorization and workflow semantics

4. **Actions are named, configured behaviors.**
   - actions are config-defined, not standalone file-backed entities
   - not every run is a task run
   - review, release testing, branch diff analysis, and sign-off must be configurable first-class actions

5. **Git-aware execution context is required.**
   - reviewer and tester flows need refs, branch ranges, and diffs
   - this cannot be bolted on as ad hoc CLI flags later

6. **Authorization should be policy-driven and progressive.**
   - advisory at first
   - stricter enforcement later where Git server integration exists

---

## 3. Principal Model

### 3.1 Principal kinds

COOP supports three principal kinds:
- `human`
- `agent`
- `service`

Examples:
- `pkvsi` as a human principal
- `codex_impl` as an agent principal
- `codex_review` as another agent principal using the same underlying CLI
- `ci_github` as a service principal

### 3.2 Config shape

Project config should define principals explicitly:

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
      display_name: GitHub CI
      roles: [tester, release-signer]
```

### 3.3 Required principal fields

Each principal should support:
- `id`
- `kind`
- `display_name`
- `roles`
- `provider` for agent principals when applicable
- optional `capabilities`
- optional `policy_tags`
- optional `metadata`

### 3.4 Principal references across COOP

Principal IDs should be used consistently in:
- task transitions
- assignments
- records
- runs
- reviews
- action invocations
- merge-work overlays later

---

## 4. Role Model

### 4.1 Core roles

The initial recommended role set:
- `owner`
- `admin`
- `lead`
- `implementer`
- `reviewer`
- `tester`
- `release-signer`
- `viewer`

### 4.2 Role meaning

- `owner`: project or delivery accountability
- `admin`: highest COOP authority inside the project
- `lead`: planning and operational control without full admin powers
- `implementer`: may perform implementation work
- `reviewer`: may perform or approve review actions
- `tester`: may run verification and release testing actions
- `release-signer`: may approve release-level actions or delivery commits
- `viewer`: read-only access

### 4.3 Same provider, different role

The same underlying CLI or provider may back multiple principals with different roles.

Examples:
- `codex_impl` and `codex_review`
- `claude_review` and `claude_release_signer`

This is required so prompts, permissions, artifacts, and allowed actions can vary by role even when the binary is the same.

---

## 5. Authorization Model

### 5.1 Policy-driven configuration

Authorization is configured in project config and references principals and roles.

Recommended policy namespace:
- `task.transition`
- `task.review`
- `task.complete`
- `record.create`
- `record.promote`
- `summary.publish`
- `work.merge`
- `action.run.<name>`

Example:

```yaml
authorization:
  enabled: true
  policies:
    - action: task.transition
      requires_any_role: [implementer, lead, admin]
    - action: task.complete
      requires_any_role: [reviewer, lead, admin]
    - action: action.run.release-testing
      requires_any_role: [tester, lead, admin]
    - action: action.run.release-signoff
      requires_any_role: [release-signer, admin]
    - action: work.merge
      requires_any_role: [reviewer, lead, admin]
```

### 5.2 Scope

Policies should be able to apply to:
- generic actions, such as `task.transition`
- specific named actions, such as `action.run.release-testing`
- delivery-scoped or track-scoped operations later

### 5.3 Enforcement model

First release:
- advisory by default
- clear CLI warnings or errors when a principal lacks permission
- `--force` overrides remain explicit and logged

Later:
- tighter enforcement via server-side hooks or hosted integrations

---

## 6. Action Model

### 6.1 Why actions exist

Not every meaningful workflow maps cleanly to a task runbook.

Examples that need first-class support:
- review a branch diff
- run release testing for a delivery
- generate a release sign-off summary
- analyze a PR before merge

These should be modeled as named actions.

### 6.2 Action kinds

Actions may be:
- task-scoped
- track-scoped
- delivery-scoped
- system-scoped
- diff-scoped

### 6.3 Action config shape

Project config should support:

```yaml
actions:
  release-testing:
    actor: gemini_test
    scope: delivery
    inputs:
      delivery: required
      diff: optional
    execution:
      mode: runbook
      commands:
        - pnpm test
        - pnpm exec playwright test
    outputs:
      record_kind: verification
      artifact: docs/execution/releases/{delivery}/release-test-report.md

  branch-review:
    actor: codex_review
    scope: diff
    inputs:
      base: required
      head: required
    execution:
      mode: review
    outputs:
      record_kind: review_note
      artifact: docs/execution/reviews/{head}-review.md
```

### 6.4 Action fields

Each action should support:
- `actor`
- `scope`
- `inputs`
- `execution.mode`
- `execution.commands` or provider strategy
- `outputs.record_kind`
- `outputs.artifact`
- optional `permissions`
- optional `constraints`
- optional `summary_template`

Actions are configuration, not persistent state entities. Their outcomes are represented through runs, records, and artifacts.

---

## 7. Diff-Aware Execution Context

### 7.1 Motivation

Reviewer and tester roles often need to inspect a delta, not the whole repository.

Examples:
- review changes between `main` and `feature/bill`
- test only what changed for a release branch
- summarize regressions introduced by a given PR range

### 7.2 Required inputs

COOP actions and task execution should support:
- `--base <ref>`
- `--head <ref>`
- `--diff <range>`
- later `--pr <id>` through integrations

### 7.3 Execution contract additions

Diff-aware actions should pass into the execution contract:
- resolved git refs
- changed file list
- diff summary
- optionally patch content or bounded excerpts

This context should be available to:
- agent reviewers
- agent testers
- release-signing workflows
- summary generation flows

---

## 8. CLI Surface

Target command families:

- `coop run task <id>`
- `coop run action <name>`
- `coop run action <name> --delivery <id>`
- `coop run action <name> --base <ref> --head <ref>`
- later alias-friendly forms such as `coop run release-testing`

Supporting commands:
- `coop list actions`
- `coop show action <name>`
- `coop list principals`
- `coop show principal <id>`

### 8.1 `coop list actions` output

`coop list actions` reads from project config and displays:

| Column | Source |
|---|---|
| Name | action key |
| Actor | `actor` principal ID |
| Scope | `scope` value |
| Record kind | `outputs.record_kind` if configured |
| Artifact | `outputs.artifact` template if configured |

### 8.2 `coop show action <name>` output

`coop show action <name>` displays the full action config including:
- actor and their resolved principal details
- scope and required inputs
- execution mode and commands
- outputs configuration
- permissions and constraints if present

---

## 9. Integration With Runs and Records

### 9.1 Run target model

The runtime must support both task and non-task action targets.

Recommended run target shape:

```yaml
target:
  type: task | action
  id: PLATFORM-AUTH-1
  name: release-testing
  scope: task | delivery | track | system | diff
  subject: MVP
```

Rules:
- task runs use `target.type=task` and `target.id`
- named actions use `target.type=action`, `target.name`, and scoped `subject`
- future run schema should treat this target block as canonical instead of assuming `task: <id>` only

### 9.2 Deterministic run and record rule

Every `coop run task ...` invocation creates a run.
Every `coop run action ...` invocation creates a run.

A record is also created when the action config declares `outputs.record_kind`.
If no `outputs.record_kind` is configured, the run remains the only canonical runtime artifact.

This rule is deterministic: the presence of `outputs.record_kind` in the action config is the sole trigger. Auto-created records follow the same schema and `execution_state` cache-update rules as manual records (see records plan, Sections 5.3 and 8.4).

### 9.3 Records

Named actions usually emit records as their semantic outcome.

Examples:
- review actions emit `review_note`
- release testing emits `verification`
- branch regression analysis emits `regression`
- reference drift inspection may emit `deviation` or `reference_change`

### 9.4 Summary linkage

Actions that generate published human-readable output should also be able to create summary records or link to existing records.

---

## 10. MCP and API Surface

MCP and API should expose:
- list and show principals
- list and show actions
- run named actions
- pass diff-aware inputs
- inspect resulting runs and records

### 10.1 MCP principal binding

MCP sessions must bind to an explicit principal identity for authorization and audit.

Mechanism: the MCP `initialize` request should include a `principal_id` parameter, validated against the project's `identities.principals` config. If the provided `principal_id` is not recognized, the session receives `viewer`-equivalent access and a warning is logged. If no `principal_id` is provided, the session defaults to `viewer` access.

This binding persists for the duration of the MCP session. All runs, records, and actions invoked through the session are attributed to the bound principal.

---

## 11. Merge-Work Interaction

Identity and actions must integrate with merge-work later.

Examples:
- an implementer agent writes overlay proposals
- a reviewer principal merges overlay state into canonical task and record files
- a tester action emits verification records before release merge
- a release-signer principal approves final delivery commit or sign-off action

This makes merge-work enforceable by role instead of just by convention.

Current phase note:
- merge-work remains reserved layout and future surface only
- identity and action work in the first phase does not require overlay-aware runtime behavior yet

---

## 12. Review and Release Scenarios

### 12.1 Same agent family, different roles

Supported scenario:
- use Codex as implementer
- use Codex again as reviewer through a different principal
- use Gemini as tester

### 12.2 Branch review

Supported scenario:
- `coop run action branch-review --base main --head feature/bill`
- actor principal: `codex_review` or `claude_review`
- output: review note record and optional review artifact

### 12.3 Release testing

Supported scenario:
- `coop run action release-testing --delivery MVP`
- actor principal: `gemini_test`
- output: verification record, run log, and release-test artifact

### 12.4 Release sign-off

Future scenario:
- `coop run action release-signoff --delivery MVP`
- actor principal: `ci_github` or an authorized reviewer principal
- output: summary or approval record plus sign-off artifact

---

## 13. Test Plan

- principals of kind human, agent, and service parse and validate correctly
- the same provider family can back multiple principals with distinct roles
- authorization checks evaluate namespaced action targets correctly
- `run action` supports task, delivery, and diff scopes
- diff-aware inputs resolve correctly into execution context
- action execution emits runs and or records deterministically as configured
- auto-created records follow the same schema and cache-update rules as manual records
- `list actions` displays name, actor, scope, record kind, and artifact for all configured actions
- `show action` displays full action config with resolved principal details
- MCP sessions bind principal identity via `initialize` and attribute all operations to the bound principal
- MCP sessions with unrecognized principals fall back to viewer access
- `coop doctor` warns on principals referenced in records or runs but missing from project config
- merge-work interactions respect role policies when that surface lands

---

## 14. Implementation Phasing

Recommended task split:

1. principal schema and config parsing
2. role model and validation
3. authorization policy engine in advisory mode
4. action config schema and validation
5. run target model for non-task actions
6. `coop run action` command surface and diff-aware inputs
7. `list actions` and `show action` commands
8. MCP and API identity binding
9. help-ai and UX integration

---

## 15. Out of Scope For First Release

- hosted identity providers
- cryptographic signing of principals
- mandatory multi-tenant auth
- organization-wide federated role catalogs
- PR provider-specific action syntax beyond generic ref and diff inputs
