---
id: PM-DOCTOR-1
title: Add coop doctor command
type: feature
status: todo
created: 2026-03-20
updated: 2026-03-20
priority: p1
track: backlog
depends_on: []
acceptance:
  - coop doctor validates workspace/project resolution and reports problems
    clearly
  - coop doctor checks graph health and index state
  - coop doctor supports machine-readable output for CI
  - coop doctor --strict returns non-zero on validation failures
tests_required:
  - CLI integration for doctor success path
  - CLI integration for doctor failure path
  - JSON output regression
---

## Objective

Add a first-class coop doctor command so developers and CI can run a single supported health check instead of stitching together lower-level commands.

## Scope

- add coop doctor
- add coop doctor --strict
- add coop doctor --json
- check workspace/project resolution, graph validity, and index state
- return CI-friendly non-zero exit codes on failures
