---
id: PM-V3-GATE-1
title: Add quality gates and v3 doctor checks
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p1
track: V3
depends_on:
  - PM-V3-EXECUTION-1
  - PM-V3-IDENTITY-1
  - PM-V3-ACTION-1
acceptance:
  - Add configurable advisory quality gates for task, delivery, and action
    progression.
  - Extend coop doctor to validate execution_state drift, missing records, stale
    summaries, and identity references.
  - Surface actionable warnings when tasks advance without required
    implementation or verification records.
tests_required:
  - Doctor regression for record and cache drift
  - Quality gate advisory coverage
  - Identity reference diagnostics coverage
origin:
  authority_refs:
    - docs/coop_architecture_v3.md
    - docs/coop_records.md
    - docs/coop_identity_actions.md
    - docs/coop_v3_design_rationale.md
---
Turn v3 execution truth into enforceable delivery discipline.

Scope:
- quality gate config model
- doctor coverage for v3 surfaces
- progression warnings and strictness controls
