---
id: PM-V3-INFRA-1
title: Implement v3 schema and migration baseline
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p0
track: V3
depends_on: []
acceptance:
  - Add the v3 schema-version and migration path without breaking existing
    workspaces.
  - Implement the accepted executor migration from ai to agent with
    backward-compatible reads and normalized writes.
  - Align workspace plumbing, validators, and documentation references with the
    canonical v3 doc set.
tests_required:
  - Schema migration fixture coverage
  - Backward-compat validation for existing task files
  - CLI regression for migrated workspace loading
origin:
  authority_refs:
    - docs/coop_architecture_v3.md
    - docs/coop_task_schema_v3.md
    - docs/coop_v3_design_rationale.md
---
Establish the v3 implementation baseline in core and CLI.

Scope:
- bump schema handling to v3
- preserve compatibility with existing v2 repositories during migration
- normalize executor values to gent on write while still accepting legacy i
- wire canonical docs as the implementation authority set
