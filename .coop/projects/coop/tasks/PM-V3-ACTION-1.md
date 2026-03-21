---
id: PM-V3-ACTION-1
title: Add action configuration and non-task run targets
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p1
track: V3
depends_on:
  - PM-V3-IDENTITY-1
acceptance:
  - Add config-defined named actions with validated inputs, outputs, actor
    binding, and scope.
  - Extend the run model to support non-task triggers such as delivery-scoped or
    diff-scoped actions.
  - Define deterministic run and record creation behavior for coop run action.
tests_required:
  - Action config parsing coverage
  - Run target schema regression for task and action triggers
  - Automatic record creation coverage when outputs.record_kind is configured
origin:
  authority_refs:
    - docs/coop_identity_actions.md
    - docs/coop_architecture_v3.md
---
Add the runtime model for named actions without turning actions into file-backed entities.

Scope:
- action config schema
- run target extensions
- deterministic run versus record behavior
