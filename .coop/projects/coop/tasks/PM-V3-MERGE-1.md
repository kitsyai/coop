---
id: PM-V3-MERGE-1
title: Reserve merge-work layout and reconciliation scaffolding
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p2
track: V3
depends_on:
  - PM-V3-IDENTITY-1
acceptance:
  - Reserve the user-scoped merge-work layout without making overlays active yet.
  - Add clear guardrails that merge-work is layout-only in the first release.
  - Capture reconciliation hooks and admin-owned finalization points for later
    overlay work.
tests_required:
  - Workspace layout regression for reserved merge-work paths
  - Doctor regression for inactive overlay paths
  - Documentation regression for reserved-only behavior
origin:
  authority_refs:
    - docs/coop_architecture_v3.md
    - docs/coop_v3_design_rationale.md
---
Prepare the repository layout for multi-user replayable COOP mutations without shipping overlay semantics prematurely.

Scope:
- reserved directories
- inactive overlay guardrails
- future reconciliation hooks
