# COOP Architecture v3

**Status:** Proposed architecture baseline  
**Date:** 2026-03-22  
**Supersedes:** `docs/coop_architecture_v2.md` for future work once accepted

---

## 1. Purpose

COOP has moved beyond the architecture captured in v2.

The current product already introduced:
- multi-project workspaces under `.coop/projects/<project.id>/...`
- richer task planning fields such as `acceptance`, `tests_required`, and `origin`
- stronger agent-oriented CLI and help surfaces

The next architectural baseline also needs to absorb:
- execution-phase records
- task, track, and system summaries
- a first-class identity and role surface for humans, agents, and services
- named actions and diff-aware execution
- a merge-work model for multi-user mutation control and safer collaboration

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

---

## 6. Identity, Roles, Principals, and Actions

### 6.1 Principals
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

### 6.2 Identity surface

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

### 6.3 Roles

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

### 6.4 Named actions

COOP supports named actions as first-class configured behaviors.

An action is not a standalone file-backed entity. It is project configuration that defines a reusable execution surface.

An action may represent:
- task execution
- branch or PR review
- release testing
- release sign-off
- environment checks

Target CLI shape:
- `coop run task <id>`
- `coop run action <name>`
- later alias-friendly forms such as `coop run release-testing`

### 6.5 Diff-aware execution context

Actions and task execution support git-aware context inputs such as:
- `--base <ref>`
- `--head <ref>`
- `--diff <range>`
- `--pr <id>` later through integrations

This is required for reviewer and tester roles.

### 6.6 Authorization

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
- `action.run.<name>`

---

## 7. Merge-Work Model

### 7.1 Problem

In multi-user or multi-agent collaboration, direct canonical `.coop` mutation creates conflict pressure:
- status changes
- assignments
- record creation
- scope changes
- review findings
- summary publication

Even if Git can merge files, the semantic result may be ambiguous.

### 7.2 Model

Introduce a merge-work surface built around user-scoped overlays.

Canonical state remains under:
- `tasks/`
- `ideas/`
- `deliveries/`
- `records/`

User-scoped proposed mutations live under:
- `.coop/projects/<project.id>/work/users/<principal-id>/...`

These overlays are replayable deltas, not independent copies of the entire canonical backlog.

### 7.3 Current phase boundary

In the current phase, the `work/users/...` layout is reserved only.

That means:
- directories may exist in the architecture and workspace scaffolding
- no production read or write paths should depend on overlays yet
- records, identities, and actions remain overlay-unaware until a dedicated merge-work spec lands

### 7.4 Intended overlay content

Examples for the later merge-work spec:
- task transition proposals
- assignment proposals
- record drafts
- review decisions
- follow-up promotions
- summary publication drafts
- delivery scope proposals

### 7.5 Intended merge-work workflow

Typical guarded collaboration flow:

1. user or agent records work in their own overlay
2. `coop work diff` shows semantic delta against canonical state
3. authorized principal runs `coop merge work <principal-id>`
4. COOP replays valid deltas onto canonical state
5. resulting canonical files are written once by COOP

This gives Git-like rebase and cherry-pick semantics at the COOP mutation layer.

---

## 8. Records and Summaries

### 8.1 Records

Add project-scoped records under:
- `.coop/projects/<project.id>/records/`

Records are append-only semantic execution history.

### 8.2 Summary scopes

The first release supports:
- `task`
- `track`
- `system`

Do not use `module` until COOP defines a real module entity.

### 8.3 Summary outputs

COOP supports:
- derived summaries on demand
- persisted summary artifacts plus summary records

Output formats:
- `text`
- `markdown`
- `json`

### 8.4 Integrity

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

## 9. Events and Integration Surfaces

### 9.1 Events

Add events for the new execution-truth layer:
- `record.created`
- `record.resolved`
- `record.promoted`
- `record.superseded`
- `summary.published`
- `work.merged`

### 9.2 CLI

New command families implied by this architecture:
- `coop record ...`
- `coop summarize ...`
- `coop work ...`
- `coop doctor`
- `coop run action <name>`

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
- launcher and environment issues that materially affect COOP usage

### 9.3 MCP and API

The MCP and API layers must expose the same concepts:
- create, list, and show records
- summarize task, track, and system
- inspect and merge work overlays when that surface is implemented
- inspect principal and role context where relevant
- invoke configured actions with explicit inputs
- pass git-ref and diff context into reviewer and tester flows
- bind MCP sessions to explicit principal identity

---

## 10. Merge and Conflict Strategy

### 10.1 Canonical files

Canonical task, idea, delivery, and record files remain Git-mergeable.

### 10.2 Record merges

Records merge by union because they are append-only.

Recommended `.gitattributes` entry for future rollout:

```gitattributes
.coop/projects/*/records/*.md merge=coop-record-union
```

### 10.3 Task execution cache merges

Task execution summary caches prefer recomputation from records after merge.
If recomputation is not available, use last-writer-wins on `updated` as a fallback only.

### 10.4 Overlay merges

Work overlays are replayed semantically rather than line-merged directly into canonical state.
This is the core benefit of the merge-work surface.

---

## 11. Index and Archive Strategy

### 11.1 Index

Indexes remain derived and project-scoped under:
- `.coop/projects/<project.id>/.index/`

They must include:
- task graph cache
- task execution summary cache
- record lookup indexes
- summary staleness markers
- active overlay and work status once merge-work exists

### 11.2 Archive

Archive remains a first-class future capability.
At minimum the architecture must reserve:
- `.coop/projects/<project.id>/history/records/`

Active queries should default to current state; archive-aware views should be explicit.

---

## 12. Migration and Compatibility

This architecture implies a new schema and documentation baseline.

The next doc and schema updates should include:
- task schema update for `execution_state`
- run schema update for non-task action targets
- new record schema
- config update for `id_prefixes.record`
- config update for `identities` and role mapping
- config update for named `actions`
- future config update for collaboration mode and overlay policy

This should be treated as the v3 architecture baseline even if package semver does not immediately jump to 3.x.

---

## 13. Immediate Follow-on Specs

This architecture should be followed by these detailed specs:

1. task schema v3
   - `execution_state`
   - project-scoped paths
   - execution cache rendering and validation

2. execution records and summaries
   - command behavior
   - schema
   - cache rules

3. identities, roles, and authorization
   - principal model
   - policy model
   - role semantics

4. action and diff-aware execution
   - action config schema
   - git-ref and diff inputs
   - reviewer, tester, and release flows
   - run target model for non-task actions

5. merge-work collaboration surface
   - overlay schema
   - replay rules
   - merge semantics
   - admin and canonical application flow

---

## Appendix A. Glossary

- **Action:** A named, config-defined execution surface such as `release-testing` or `branch-review`.
- **Execution State:** The compact task-level cache of current execution truth derived from records.
- **Principal:** A first-class human, agent, or service identity used by COOP.
- **Record:** An append-only semantic SDLC ledger entry capturing implementation, verification, deviation, regression, review, or summary facts.
- **Reference Change:** A record describing that the authority or reference document changed while work was in progress.
- **Run:** A low-level execution telemetry log for `coop run ...` invocations.
- **Summary Artifact:** A human-readable published output derived from records and linked by a summary record.
- **Work Overlay:** A user-scoped proposed mutation set replayed later onto canonical state.