# COOP UI Prompt Pack

Version: 0.1
Date: 2026-03-18
Purpose: Prompt-by-prompt agent execution plan for building COOP UI as a full-operations local application.
Prerequisites:
- `docs/coop_interactive_ui_requirements_draft.md`
- `docs/coop_ui_execution_plan.md`
- `docs/coop_ui_screen_inventory.md`
- `docs/coop_architecture_v2.md`
- `docs/coop_task_schema_v2.md`
- `docs/coop_scheduler_spec_v2.md`

## How To Use This Document

Each section below is a self-contained implementation prompt for an AI coding agent. Run them in order unless explicitly split for parallel work later.

Conventions:
- keep business rules in shared code, not duplicated in browser-only code
- prefer reusing `@kitsy/coop-core`
- if CLI and UI need the same mutation behavior, factor shared service modules instead of duplicating logic
- every prompt should include tests where practical

---

# UI.1 Foundation And Local Service

## Prompt UI.1.1 - Local App Service Skeleton

```
Read docs/coop_ui_execution_plan.md, section UI.1.

Convert the current read-only UI into an application with a real local
service boundary.

Deliver:
1. Introduce a local app-service layer for the UI:
   - query handlers for workspace summary, tasks, deliveries, graph, logs
   - command handlers for future write operations (scaffold only if needed)
2. Refactor the current UI so browser code talks to the app-service API,
   not directly to Vite middleware file logic.
3. Keep the implementation local-only. No remote backend.
4. Preserve the current `coop ui` entrypoint.
5. Define typed request/response contracts shared across the UI and
   local service.

Exit criteria:
- `coop ui` still works
- current read-only pages use the new service boundary
- typecheck/build/tests pass
```

## Prompt UI.1.2 - App Shell And Routing

```
Read docs/coop_ui_screen_inventory.md, sections 1-3.

Build a production-grade application shell for COOP UI.

Deliver:
1. Route structure for:
   - Workspace
   - Ideas
   - Tasks
   - Graph
   - Deliveries
   - Planning
   - Runs
   - AI
   - MCP
   - Config
   - Logs
2. Persistent shell with:
   - navigation
   - header
   - workspace health indicator
   - command palette scaffold
   - notifications/toast system
3. Error boundaries and empty/loading/error states.
4. Preserve existing read-only pages inside the new shell.

Exit criteria:
- the app feels like a real application shell, not a single-page demo
- routes are in place even if some pages are placeholders
- tests cover route mounting and shell behavior
```

## Prompt UI.1.3 - Workspace State And Diagnostics

```
Extend the UI app-service and shell so COOP UI can display workspace
health and diagnostics.

Deliver:
1. Workspace summary API:
   - repo root
   - `.coop` initialized or not
   - index freshness
   - last generated time
   - counts for tasks, deliveries, runs
2. UI panels for:
   - workspace status
   - stale index warning
   - quick rebuild action
   - last error / diagnostics summary
3. Safe index rebuild action through the local service.

Exit criteria:
- a user can tell if the workspace is healthy
- stale indexes can be rebuilt from UI
- current read-only dashboard is integrated into the shell cleanly
```

---

# UI.2 Core Workspace Operations

## Prompt UI.2.1 - Task CRUD And Quick Create

```
Read docs/coop_interactive_ui_requirements_draft.md, sections 6.2 and 6.3.

Implement task creation and editing in COOP UI.

Deliver:
1. Task list/table page with filters and search.
2. Quick-create task flow with minimal required fields.
3. Full task editor with progressive disclosure for advanced fields.
4. Shared mutation logic that writes `.coop/tasks/*.md` using existing
   parser/writer/core rules.
5. Validation and preview before save.
6. Delete/archive flow if supported by the current model; otherwise use
   safe transition patterns and document limits.

Exit criteria:
- a user can create and edit tasks from UI
- written task files are valid and match CLI/core expectations
- tests cover create/edit flows and invalid input
```

## Prompt UI.2.2 - Idea CRUD And Promotion Flow

```
Read docs/coop_interactive_ui_requirements_draft.md, section 6.4.

Implement idea management in COOP UI.

Deliver:
1. Idea list and detail screens.
2. Quick-create idea flow.
3. Edit/update lifecycle actions for idea states.
4. Promotion flow from idea to task creation entrypoint.
5. Placeholder hook for future AI decomposition from idea.

Exit criteria:
- ideas are manageable from UI end-to-end
- promotion flow is visually clear and compatible with future AI work
- tests cover create/edit/promote behavior
```

## Prompt UI.2.3 - Track, Resource, Delivery, And Milestone CRUD

```
Read docs/coop_ui_screen_inventory.md sections 3.4-3.7.

Implement the core planning entities in the UI.

Deliver:
1. Track list/detail/create/edit flows.
2. Resource profile list/detail/create/edit flows.
3. Delivery list/detail/create/edit flows.
4. Milestone UI scaffolding and storage integration if milestones are
   available in the current schema; otherwise create a visible placeholder
   that documents the schema dependency.
5. Delivery scope builder using task selection.

Exit criteria:
- a user can manage tracks/resources/deliveries from UI
- delivery scope can be composed visually
- shared validation is reused
```

## Prompt UI.2.4 - Transition, Assignment, Alias, And Audit UX

```
Implement the main operational actions for day-to-day use.

Deliver:
1. Inline task transition actions.
2. Assignment/reassignment actions.
3. Alias management UI.
4. Write preview / confirmation dialog.
5. Local audit/history panel for recent UI actions.
6. Honor authorization policy if enabled in config.

Exit criteria:
- daily backlog operations can be done without CLI
- authorization failures are surfaced clearly
- audit visibility exists for UI-triggered operations
```

---

# UI.3 Graph Studio

## Prompt UI.3.1 - Graph Explorer

```
Read docs/coop_interactive_ui_requirements_draft.md, section 6.7.

Expand the current graph page into a real graph explorer.

Deliver:
1. Filters by delivery, track, status, assignee.
2. Node detail inspector.
3. Critical path overlay.
4. Blocked-chain exploration.
5. Better layout and navigation controls (zoom/pan/reset/filter).

Exit criteria:
- graph exploration is useful on real project graphs
- users can inspect dependency structure without terminal commands
```

## Prompt UI.3.2 - Graph Editing And Validation

```
Implement safe graph editing in the UI.

Deliver:
1. Add dependency edge.
2. Remove dependency edge.
3. Validation preview before save.
4. Cycle detection and user-facing error explanations.
5. Graph diff / semantic change preview.
6. Undo/redo within the current session before apply.

Exit criteria:
- invalid graph changes are blocked
- valid graph changes update the underlying task files correctly
- tests cover graph mutation safety
```

---

# UI.4 Planning And Simulation Studio

## Prompt UI.4.1 - Delivery Planning Studio

```
Read docs/coop_ui_execution_plan.md, section UI.4.

Build a planning workspace around deliveries.

Deliver:
1. Delivery feasibility screen.
2. Critical path visualization integrated with delivery scope.
3. Capacity heatmap view.
4. Burndown and velocity views inside the planning area.
5. Report-style summary panel.

Exit criteria:
- a project lead can inspect planning state from one workspace
- existing planning outputs are represented clearly in UI
```

## Prompt UI.4.2 - What-If Scenario Builder

```
Implement interactive what-if analysis in the UI.

Deliver:
1. Scenario controls for:
   - remove task from scope
   - add member/capacity
   - target date change
   - priority change
2. Baseline vs scenario comparison view.
3. Non-destructive local scenario saves.
4. Clear apply-vs-discard behavior.

Exit criteria:
- a user can run and compare what-if scenarios without CLI
- scenario changes do not mutate real delivery data unless explicitly applied
```

## Prompt UI.4.3 - Monte Carlo Simulation UI

```
Implement Monte Carlo simulation controls and results.

Deliver:
1. Controls for iterations, seed, worker usage if supported.
2. Result views for percentiles and summary interpretation.
3. Progress state while simulation runs.
4. Exportable report snapshot.
5. Error handling for invalid/large runs.

Exit criteria:
- Monte Carlo is accessible and understandable from UI
- output matches core simulation behavior
```

---

# UI.5 AI Operations Console

## Prompt UI.5.1 - Provider Config And Diagnostics

```
Read docs/coop_interactive_ui_requirements_draft.md, section 6.9.

Implement AI provider management in UI.

Deliver:
1. Provider/model configuration screen.
2. Support for OpenAI, Anthropic, Gemini, Ollama, and mock/local modes.
3. Diagnostics panel for connectivity and config completeness.
4. Safe handling of secrets/config references.

Exit criteria:
- a user can configure AI providers from UI safely
- provider health and misconfiguration are visible
```

## Prompt UI.5.2 - AI Decomposition UX

```
Implement AI-assisted decomposition from ideas to tasks in the UI.

Deliver:
1. Idea-to-task decomposition flow.
2. Review/approve/edit generated tasks before write.
3. Visibility into provider/model used.
4. Error and retry handling.

Exit criteria:
- users can invoke decomposition and review output before persistence
- output is auditable and editable
```

## Prompt UI.5.3 - Run Execution Console

```
Implement a UI console for task execution and run oversight.

Deliver:
1. Dry-run and execute controls.
2. Live run progress surface.
3. Step-by-step logs and artifacts.
4. Token/cost/capacity display where available.
5. Failure diagnostics and rerun flows.

Exit criteria:
- a user can supervise task execution from UI
- logs and artifacts are inspectable without CLI
```

---

# UI.6 MCP And Integration Console

## Prompt UI.6.1 - MCP Console

```
Read docs/coop_ui_screen_inventory.md, section 3.11.

Implement the MCP console in COOP UI.

Deliver:
1. MCP server status/start/stop controls.
2. Tool list and resource list views.
3. Tool invocation test harness.
4. Resource payload inspector.
5. Error/activity panel.

Exit criteria:
- a maintainer can inspect and operate MCP locally from the UI
```

## Prompt UI.6.2 - Integrations And Plugins Console

```
Implement the integration/plugin management area.

Deliver:
1. Plugin list/detail views.
2. Webhook/event history panel.
3. Config editing for plugins.
4. Health/status indicators.
5. Extensible structure for future GitHub/API/notification integrations.

Exit criteria:
- plugin/integration state is visible and manageable from UI
```

---

# UI.7 Admin, Governance, And Config

## Prompt UI.7.1 - Structured Config Editor

```
Read docs/coop_interactive_ui_requirements_draft.md, sections 6.11 and 6.12.

Implement structured configuration editing in UI.

Deliver:
1. Editors for common config areas:
   - ID naming
   - index format
   - AI config
   - authorization config
   - planning defaults
2. Diff preview before save.
3. Shared validation and error reporting.
4. Raw YAML fallback editor for advanced users.

Exit criteria:
- common config changes are manageable without hand-editing YAML
- advanced users still have raw control when needed
```

## Prompt UI.7.2 - Logs, Events, And Diagnostics Center

```
Implement the diagnostics center.

Deliver:
1. CLI/app log viewer.
2. Run log viewer.
3. Plugin event log viewer.
4. Last error panel with stack trace access.
5. Delivery-at-risk and related event history if available.

Exit criteria:
- users can inspect operational history and failures directly from UI
```

---

# UI.8 Hardening And Production Release

## Prompt UI.8.1 - Design, Accessibility, And Keyboard Pass

```
Perform a production hardening pass on COOP UI.

Deliver:
1. design consistency pass across all routes
2. accessibility improvements
3. keyboard shortcuts and command palette improvements
4. mobile-tolerant viewing and desktop-first authoring polish
5. error-state and empty-state consistency

Exit criteria:
- the UI feels coherent and usable as a real product
```

## Prompt UI.8.2 - Performance, Testing, And Release Hardening

```
Prepare COOP UI for production-grade use.

Deliver:
1. large-workspace performance pass
2. UI integration and end-to-end test coverage for critical flows
3. startup and runtime stability improvements
4. release/install documentation for `coop ui`
5. hardening of the local service lifecycle and recovery behavior

Exit criteria:
- the UI is reliable on realistic repos and workflows
- release/install expectations are documented clearly
```

---

## Recommended Order Relative To Main COOP Roadmap

Current main roadmap status:
- Phase 5 ends at 5.4
- next item in the main execution plan is Phase 6.1 MCP Server

Recommended sequencing:
1. Get the UI documents reviewed.
2. Continue the main COOP roadmap with Phase 6.1, 6.2, and 6.3.
3. After that, begin the UI program with UI.1.1.

Reason:
- the platform and MCP work will clarify some service boundaries the UI will later need
- UI should not race ahead and invent parallel infrastructure that Phase 6 is about to define