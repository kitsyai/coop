---
id: PM-V3-RECORD-1
title: Implement record schema and storage model
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p0
track: V3
depends_on:
  - PM-V3-INFRA-1
acceptance:
  - Add the record entity model, frontmatter schema, and storage under
    project-scoped records directories.
  - Support record kinds, links, related_tasks, decision refs, git metadata, and
    summary-only fields.
  - Keep runs and records distinct while allowing explicit linkage between them.
tests_required:
  - Record parse/write round-trip coverage
  - Structural validation for required and conditional fields
  - Index rebuild coverage for records collection
origin:
  authority_refs:
    - docs/coop_architecture_v3.md
    - docs/coop_records.md
---
Add the core record model that captures execution truth without replacing runs.

Scope:
- model validation and serialization
- record directory scanning and indexing
- support for implementation, verification, deviation, regression, followup, summary, and related record kinds
