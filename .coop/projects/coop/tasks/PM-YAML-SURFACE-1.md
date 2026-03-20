---
id: PM-YAML-SURFACE-1
title: Add YAML output and YAML-facing surfaces
type: feature
status: todo
created: 2026-03-20
updated: 2026-03-20
priority: p2
track: backlog
depends_on: []
acceptance:
  - CLI surfaces that currently support json/markdown can support yaml where
    appropriate
  - help and machine-readable command outputs document yaml support explicitly
  - YAML output remains stable enough for agent and service consumption
tests_required:
  - CLI output format regression
  - YAML parseability test coverage
---

## Objective

Expand COOP machine-facing surfaces to support YAML in addition to markdown and JSON where that improves interoperability for developers, services, and agents.

## Scope

- add --yaml or --format yaml where appropriate on machine-readable surfaces
- document supported YAML output modes clearly
- keep canonical write ownership inside COOP
