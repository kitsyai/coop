---
id: PM-V3-EXECUTION-1
title: Add task execution state cache and recomputation
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p0
track: V3
depends_on:
  - PM-V3-RECORD-1
  - PM-V3-RECORD-2
acceptance:
  - Extend tasks with execution_state as a sibling of execution.
  - Update task caches eagerly from record writes and recompute them during
    index rebuild when needed.
  - Reset verification posture correctly on rework and record supersession.
tests_required:
  - Cache update regression after record creation
  - Rework cycle coverage for in_review to todo
  - Recompute coverage during index rebuild
origin:
  authority_refs:
    - docs/coop_task_schema_v3.md
    - docs/coop_records.md
---
Make task files reflect the latest execution truth without storing full history in the task itself.

Scope:
- execution_state model
- recomputation rules
- rework and supersede invalidation rules
