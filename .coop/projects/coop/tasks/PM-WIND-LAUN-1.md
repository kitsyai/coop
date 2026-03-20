---
id: PM-WIND-LAUN-1
title: Harden Windows launcher diagnostics and agent guidance
type: feature
status: todo
created: 2026-03-20
updated: 2026-03-20
priority: p1
track: backlog
depends_on:
  - PM-DOCTOR-1
acceptance:
  - COOP documents and explains why npm global CLIs resolve to .ps1 first in
    PowerShell and when that fails under restricted execution policy
  - coop doctor reports Windows PowerShell launcher resolution, execution-policy
    risk, and the recommended invocation form for the current shell
  - help-ai bootstrap prompts and focused help surfaces emit the right launcher
    guidance for Windows PowerShell sessions without agents needing to discover
    it after a failure
  - human-facing usage docs explain the launcher behavior and the supported
    workaround without blaming COOP bin packaging for npm shim behavior
tests_required:
  - doctor integration coverage for Windows launcher diagnostics
  - help-ai regression coverage for Windows-specific launcher wording
  - documentation regression for launcher guidance
---

## Objective

Make COOP diagnose and teach Windows launcher behavior up front so agents do not
first learn about `coop.cmd` only after a failed `coop.ps1` invocation.

## Scope

- analyze launcher resolution for npm global installs under Windows PowerShell
- surface the result through `coop doctor`
- improve `help-ai` bootstrap and focused help so agent sessions choose the
  correct launcher earlier
- keep the explanation technically accurate: npm global shims are the platform
  constraint, not a COOP-specific bin bug

## Notes

- this is a DX and diagnostics task, not a native launcher distribution task
- the goal is to stop agents from discovering `.cmd` reactively and then
  rewriting all Node CLI calls after the first failure
