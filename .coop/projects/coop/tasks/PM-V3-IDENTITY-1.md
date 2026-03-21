---
id: PM-V3-IDENTITY-1
title: Add principal and role configuration model
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p1
track: V3
depends_on:
  - PM-V3-INFRA-1
acceptance:
  - Add principal and role configuration parsing for humans, agents, and
    services.
  - Support policy targets and advisory authorization checks using the v3
    namespace conventions.
  - Preserve actor attribution across tasks, runs, and records.
tests_required:
  - Config parsing and validation coverage for principals and roles
  - Policy namespace regression
  - Backward-compatible fallback behavior when identity config is absent
origin:
  authority_refs:
    - docs/coop_identity_actions.md
    - docs/coop_architecture_v3.md
---
Introduce the pluggable identity layer that v3 actions and records rely on.

Scope:
- principals
- roles
- policy target naming
- attribution wiring
