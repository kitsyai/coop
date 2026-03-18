# COOP UI Execution Plan

Version: 0.1
Date: 2026-03-18
Purpose: Sequential implementation plan for evolving COOP UI from a read-only dashboard into a production-grade, full-operations local application.

## 1. Target Outcome

COOP UI is not just a dashboard. The target is a full local application that can manage products and projects end-to-end using the same rules and source of truth as the CLI.

End-state expectations:
- a user can operate COOP primarily from the UI for daily work
- the UI supports creation, editing, planning, graph management, AI execution, and integration operations
- the UI remains Git-native and file-backed through `.coop/`
- business rules remain centralized in shared code, not duplicated in the browser

## 2. Required Architecture

Recommended runtime model:
- React UI for presentation and interaction
- local Node application service for filesystem access, command execution, graph mutation, indexing, simulations, AI, MCP, and integrations
- shared domain logic from `@kitsy/coop-core`
- shared app-service modules reused by CLI and UI where practical

This means future UI work should avoid a browser-only implementation for write paths.

## 3. Program Structure

Suggested phase order:
- UI.1 Foundation and local application service
- UI.2 Core workspace operations
- UI.3 Graph studio
- UI.4 Planning and simulation studio
- UI.5 AI operations console
- UI.6 MCP and integration console
- UI.7 Admin, governance, and config
- UI.8 Hardening and production release

## UI.1 Foundation And Local Service

Goal:
- convert the current read-only dashboard into an application shell with a real local service boundary

Deliver:
- app shell with route structure, navigation, layout system, notifications, error handling
- local service host inside `packages/ui` or a dedicated package if needed
- typed internal API between UI and local service
- repository/workspace detection
- index freshness/status surface
- command bus or service layer for mutations
- shared query layer for tasks, deliveries, graph, runs, logs, config

Exit criteria:
- UI can read from the local service instead of raw Vite middleware
- all read-only dashboard pages use the same typed application API
- index refresh and error states are visible in UI

## UI.2 Core Workspace Operations

Goal:
- reach parity with the major non-simulation CLI workflows

Deliver:
- create/edit/delete flows for ideas, tasks, tracks, deliveries, milestones, aliases, resource profiles
- quick-create flows with progressive disclosure
- list/detail/board views
- transition and assignment actions
- config-aware forms and validation
- write previews and confirmations
- local audit trail panel for write operations

CLI parity target:
- `init`
- `create`
- `assign`
- `list`
- `show`
- `transition`
- `alias`
- core `config`
- core `index`
- core `log`

Exit criteria:
- a user can manage normal daily backlog operations without dropping to terminal
- all writes use the same validation and file-writing rules as shared core/app-service

## UI.3 Graph Studio

Goal:
- make graph inspection and mutation first-class UI workflows

Deliver:
- dependency graph explorer with filters by delivery, track, status, assignee
- critical path overlays
- graph editor for add/remove dependencies
- blocked chain exploration
- cycle detection and remediation guidance
- graph diff preview before apply
- semantic validation panel
- graph layout persistence if useful

Exit criteria:
- a user can safely inspect and edit task dependencies in UI
- invalid graph changes are blocked before write

## UI.4 Planning And Simulation Studio

Goal:
- expose planning intelligence visually, not as terminal reports only

Deliver:
- delivery feasibility page
- capacity heatmap page
- burndown and velocity pages
- what-if scenario builder
- Monte Carlo controls and result viewer
- baseline vs scenario comparison workspace
- export/shareable report output where feasible
- saved scenarios for local review

CLI parity target:
- `plan delivery`
- `plan capacity`
- `view velocity`
- `view burndown`
- `view capacity`
- `view timeline`
- Monte Carlo and what-if flows

Exit criteria:
- a project lead can run planning and scenario analysis entirely from the UI
- simulation outputs are explainable and reproducible

## UI.5 AI Operations Console

Goal:
- make AI-assisted planning and execution visible, controllable, and auditable

Deliver:
- provider/model configuration surfaces
- provider diagnostics and connectivity checks
- AI-assisted decomposition flow from idea to tasks
- run dry-run and execution flows
- run stream/log/artifact viewer
- token/cost/capacity views
- approval gates before write/execution actions
- error inspection and retry flows

CLI parity target:
- `create task --from <idea> --ai`
- `run task`
- AI provider config flows

Exit criteria:
- a user can supervise AI-assisted work from UI without losing auditability
- the UI clearly distinguishes between suggestion, simulation, and execution

## UI.6 MCP And Integration Console

Goal:
- expose platform operations as application surfaces, not raw config only

Deliver:
- MCP server status/start/stop controls
- tool/resource inspection and test harness
- integration/plugin listing and config views
- webhook/integration event visibility
- future GitHub/API server integration management hooks

Exit criteria:
- a maintainer can inspect and operate MCP/integration surfaces locally from the UI

## UI.7 Admin, Governance, And Config

Goal:
- make advanced workspace management possible without hiding the file-backed model

Deliver:
- structured config editors
- raw YAML editors for advanced users
- authorization/role mapping views
- plugin manifest management
- delivery governance metadata surfaces
- migration and validation tools
- schema/version health surfaces

Exit criteria:
- a repo maintainer can manage workspace policy and configuration from UI safely

## UI.8 Hardening And Production Release

Goal:
- make the UI shippable as a production-grade application

Deliver:
- design-system cleanup and consistency pass
- accessibility pass
- keyboard shortcut system
- error telemetry/log diagnostics
- performance profiling for large repos
- test strategy for UI + local service + integration flows
- package/release model for installed `coop ui`
- documentation and operator guide

Exit criteria:
- the UI is stable under realistic repo sizes and workflows
- release/install story is clear and repeatable

## 4. Cross-Cutting Requirements

All UI phases must preserve:
- local-first operation
- Git-native file ownership under `.coop/`
- shared business rules with core
- no duplicated domain logic in browser-only code
- explicit user confirmation for destructive or execution-heavy operations
- readable logs and diagnostics

## 5. Suggested Quality Gates

After each UI phase:
- UI typecheck passes
- workspace build passes
- test suite passes
- at least one end-to-end UI smoke flow exists for the new capability
- docs updated for new routes and command parity

## 6. Open Implementation Decisions

To resolve before heavy UI expansion:
- whether to keep the local service embedded in `packages/ui` or move to a dedicated app-service package
- whether to wrap the UI in Tauri/Electron later for a more application-like install/runtime model
- how much CLI logic should be reused directly versus factored into shared service modules
- whether long-running operations should use polling, event streams, or both

## 7. Recommended Next Step

Before implementing large interactive surfaces, do UI.1 first:
- establish the local application service boundary
- move current read-only data loading onto that boundary
- define the internal command/query contracts

That will prevent the future UI from becoming a second, inconsistent implementation of COOP logic.