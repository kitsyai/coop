---
id: PM-V3-CONTEXT-1
title: Add context assembly and coop context-for
type: feature
status: todo
created: 2026-03-21
updated: 2026-03-21
priority: p1
track: V3
depends_on:
  - PM-V3-EXECUTION-1
acceptance:
  - Define and implement the canonical context assembly package for task and
    action execution.
  - Add coop context-for to assemble task, upstream execution summaries, open
    findings, decisions, and constraints.
  - Ensure the context package is stable enough to feed help-ai, MCP, and action
    execution flows.
tests_required:
  - Context assembly regression for a single task
  - Dependency-chain context coverage
  - Open findings and decision linkage coverage
origin:
  authority_refs:
    - docs/coop_architecture_v3.md
    - docs/coop_v3_design_rationale.md
    - docs/coop_records.md
---
Make execution context deterministic instead of leaving prompt assembly to each integration.

Scope:
- context package contract
- coop context-for
- upstream dependency and decision linkage
