---
id: PM-RENA-CONF-1
title: Rename surface and explicit config visibility
type: feature
status: todo
created: 2026-03-20
updated: 2026-03-20
priority: p1
track: backlog
depends_on: []
acceptance:
  - Idea/task rename works without manual file edits
  - Config list shows configured values
  - Config list --all shows effective defaults
  - Init surfaces defaults explicitly
tests_required:
  - CLI rename E2E
  - Config list integration
  - Index consistency regression
origin:
  authority_refs:
    - .coop/projects/coop/ideas/IDEA-RENA-CONF-VISI-1.md
---

## Objective

Add first-class rename support for COOP entities and improve config discovery so developers can inspect configured values and effective values without guessing.

## Scope

- add coop rename surface for at least ideas and tasks
- add config discovery commands for configured-only and effective-with-defaults views
- expose sensible defaults explicitly in generated project config during init
