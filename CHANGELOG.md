# Changelog

## 2.0.1

- added explicit project identity flags to `coop init`: `--name`, `--id`, `--aliases`, `--yes`, and `--interactive`
- made `coop init --yes` use the repo folder name and its slugified id by default
- added the same explicit identity surface to `coop migrate workspace-layout --to v2`
- improved v2 migration ergonomics so project naming is explicit during upgrade, not only during fresh init

## 2.0.0

- introduced the COOP v2 multi-project workspace layout under `.coop/projects/<project.id>/...`
- added workspace-level config with `current_project` selection and automatic single-project resolution
- added `coop project list|create|use|show` for managing multiple COOP projects in one workspace
- added explicit v1 -> v2 migration via `coop migrate workspace-layout --to v2`
- updated CLI, UI, MCP, API, hooks, and index handling to resolve the active project instead of assuming a flat `.coop/*` layout
- preserved legacy flat-layout detection only for migration and compatibility reads
- updated the test suite and operator docs for the v2 layout

## 1.1.0

- fixed Windows/local-installed `coop` launcher behavior by shipping a dedicated bin wrapper
- kept both local and global `coop` usage workspace-local by resolving the nearest parent `.coop/` as well as `.git/`
- added `.coop/.ignore` and `.coop/.gitignore` during `coop init` so logs and temp files stay out of git by default
- moved non-workspace CLI error logs to `~/.coop/logs/cli.log` (or `COOP_HOME/logs/cli.log`)
- fixed `coop ui` for Tailwind 4 / PostCSS by switching to `@tailwindcss/postcss`

## 1.0.0

Initial production-grade COOP release.

Included:
- core task, idea, delivery, track, resource, parser, validator, graph, and planning engine
- CLI workflow for creation, graph operations, planning, status, config, aliases, AI execution scaffolding, GitHub sync, webhook receiver, and read-only API server
- Monte Carlo forecasting, what-if analysis, velocity/risk views
- read-only UI
- MCP server with task/planning tools and workspace resource
- cross-repo dependency resolution through the COOP API server
- workspace identity via `project.name`, `project.id`, and `project.aliases`
