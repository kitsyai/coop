---
id: PM-V3-SUMMARIZE-1
title: Add task summaries and summary publishing
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p1
track: V3
depends_on:
  - PM-V3-EXECUTION-1
acceptance:
  - Add task-scope summarize commands that compare reference intent against
    implemented state.
  - Support publish mode that writes a summary record plus an artifact under the
    configured artifact directory.
  - Include summary integrity metadata such as source_record_ids,
    covers_through, and content_hash.
tests_required:
  - Task summary output regression
  - Summary publish artifact coverage
  - Hash and stale-summary verification coverage
origin:
  authority_refs:
    - docs/coop_records.md
    - docs/coop_architecture_v3.md
---
Deliver the first user-visible A to B diff surface at task scope.

Scope:
- coop summarize task <id>
- coop summarize task <id> --publish
- summary record integrity metadata
