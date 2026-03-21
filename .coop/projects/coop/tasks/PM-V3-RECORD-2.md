---
id: PM-V3-RECORD-2
title: Add coop record command surface
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p0
track: V3
depends_on:
  - PM-V3-RECORD-1
acceptance:
  - Add manual record creation commands for implementation, verification,
    deviation, regression, followup, block, review-note, and reference-change.
  - Add record lifecycle operations to resolve, supersede, and promote records.
  - Support authority refs, related tasks, decision refs, artifacts, and
    command/test/file metadata on the CLI.
tests_required:
  - CLI integration for each record creation verb
  - CLI regression for resolve, supersede, and promote
  - Invalid input coverage for conditional fields
origin:
  authority_refs:
    - docs/coop_records.md
    - docs/coop_architecture_v3.md
---
Expose the execution-truth ledger through first-class CLI commands.

Scope:
- coop record ...
- coop show record
- coop list records
- coop resolve|supersede|promote record ...
