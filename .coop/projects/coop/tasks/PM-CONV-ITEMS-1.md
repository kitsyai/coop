---
id: PM-CONV-ITEMS-1
title: Support converting ideas and tasks
type: feature
status: todo
created: 2026-03-20
updated: 2026-03-20
priority: p2
track: backlog
depends_on: []
acceptance:
  - Idea-to-task conversion preserves context and links
  - Task-to-idea conversion preserves context and links
  - Indexes remain consistent after conversion
tests_required:
  - CLI conversion E2E
  - Alias preservation regression
---

## Objective

Support safe backlog-shape conversion between ideas and tasks so straightforward implementation work does not get stranded as ideas and refined concepts can be demoted back to ideas when appropriate.

## Scope

- convert idea to task through a first-class COOP command
- convert task to idea through a first-class COOP command
- preserve lineage, aliases, and references during conversion
