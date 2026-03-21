---
id: PM-V3-ACTION-2
title: Add coop run action with diff-aware execution context
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p1
track: V3
depends_on:
  - PM-V3-ACTION-1
  - PM-V3-CONTEXT-1
acceptance:
  - Add coop run action <name> for named actions with delivery, task, and git
    diff context inputs.
  - Support git-ref and diff-aware review or testing actions without overloading
    task runs.
  - Enforce advisory role checks before action execution.
tests_required:
  - CLI integration for named action execution
  - Diff-aware context coverage for base/head input
  - Authorization regression for disallowed principals
origin:
  authority_refs:
    - docs/coop_identity_actions.md
    - docs/coop_architecture_v3.md
---
Let COOP drive reviewer and tester style actions through the same runtime contract used for task execution.

Scope:
- coop run action <name>
- diff-aware context assembly
- role-aware action execution
