---
id: PM-V3-SUMMARIZE-2
title: Add track and system summary rollups
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p2
track: V3
depends_on:
  - PM-V3-SUMMARIZE-1
acceptance:
  - Add track and system summaries that aggregate per-task summaries rather than
    concatenating raw records.
  - Surface upstream deviations that affect downstream work through shared
    authority or derived refs.
  - Support delivery and task-set filters for track and system summary
    generation.
tests_required:
  - Track summary aggregation regression
  - Cross-task deviation impact coverage
  - Delivery-filtered summary coverage
origin:
  authority_refs:
    - docs/coop_records.md
    - docs/coop_architecture_v3.md
    - docs/coop_v3_design_rationale.md
---
Extend summaries beyond a single task once task-scope truth is stable.

Scope:
- coop summarize track <id>
- coop summarize system
- delivery and task-set filtering plus rollup logic
