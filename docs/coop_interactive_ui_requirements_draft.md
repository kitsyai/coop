# COOP Interactive UI Requirements Draft

Status: Draft
Last Updated: 2026-03-18
Owner: TBD
Purpose: Capture the future requirements for evolving COOP UI from a read-only local dashboard into a full interactive product surface.

## 1. Context

Current state:
- `coop ui` launches a local read-only dashboard.
- The dashboard reads indexed COOP data and visualizes status, delivery health, burndown, capacity, and dependency graph.
- Most operational workflows still live in the CLI.

Target state:
- The UI becomes a first-class operating surface for COOP.
- A user should be able to perform nearly everything currently possible in the CLI, plus richer graph editing, simulations, AI-assisted workflows, and MCP-facing operations.
- The UI should evolve into a production-grade local application for managing products and projects end-to-end, not remain a lightweight dashboard.

## 2. Non-Negotiable Architectural Constraint

This future UI cannot remain a pure static SPA if it needs to:
- create or edit `.coop` files
- mutate the dependency graph
- run planning simulations
- invoke AI providers
- run local commands or sandboxed task execution
- expose or manage MCP tools/resources
- coordinate Git actions, hooks, merge workflows, and local indexing

Recommended direction:
- Keep a browser-based UI for presentation and interaction.
- Add a local COOP application service written in Node.js that owns filesystem access, command execution, indexing, AI calls, and MCP integration.
- The UI should call that local service through a stable internal API instead of writing files directly from the browser.
- Reuse `packages/core` for business rules and, where practical, reuse `packages/cli` command logic through shared service modules instead of duplicating behavior in the UI.

This means the long-term product is better modeled as:
- UI shell: React app
- Local app/service layer: Node runtime
- Shared domain logic: `@kitsy/coop-core`
- Optional external integration layer: MCP server, API server, GitHub/webhook integrations

## 3. Product Goals

The interactive UI should let a user:
- initialize and configure a COOP workspace
- create, edit, and organize work items visually
- inspect and modify the task graph safely
- define tracks, resources, deliveries, and milestones
- run planning analysis and simulations without dropping to terminal
- manage AI-assisted decomposition and execution flows
- inspect runs, logs, risks, events, and capacity history
- manage MCP and integration surfaces from the same product

## 4. Primary User Roles

Primary roles:
- Individual developer
- Tech lead
- Project manager / delivery owner
- AI operator / agent supervisor
- Platform maintainer / repo admin

Secondary roles:
- Stakeholder / viewer
- Integration engineer

## 5. Design Principles

The future UI should be:
- local-first
- Git-native
- transparent about every write operation
- safe by default for graph mutations and workflow transitions
- parity-oriented with CLI, but not limited by CLI ergonomics
- explainable when AI or planning outputs are produced
- composable enough for future enterprise overlays

## 6. Functional Scope

### 6.1 Workspace Shell

The UI should provide:
- repo/workspace selector when multiple repos are available
- health banner for `.coop` initialization and index freshness
- clear mode indicators: read-only, editable, simulation, execution
- global search across tasks, ideas, deliveries, tracks, aliases, resources, runs
- recent activity stream
- command palette for power users

### 6.2 Entity Management

The UI should support full CRUD for:
- ideas
- tasks
- tracks
- deliveries
- milestones
- resource profiles
- aliases
- plugins
- config entries where safe

Expected behavior:
- forms should support both minimal quick-create and advanced edit flows
- defaults should be pulled from `.coop/config.yml`
- validation should use the same schema and business rules as core/CLI
- write previews should show affected files before applying changes
- destructive actions should require explicit confirmation

### 6.3 Task Management

Task UI should support:
- quick create with minimal fields
- rich detail editor for title, description, type, status, track, estimate, risk, runbook, dependencies, assignee, acceptance criteria, context, resources
- inline state transitions
- assignment and reassignment
- alias management
- backlog grooming actions
- parent/child or grouped views if introduced later
- batch operations across selected tasks

Views needed:
- list/table view
- board/kanban view
- detail drawer/page
- backlog triage view
- risk-focused view
- agent-ready queue view

### 6.4 Idea Management

Idea UI should support:
- idea capture with minimal prompt-like entry
- richer refinement later
- promotion from idea to task set
- AI-assisted decomposition from idea to tasks
- linking ideas to deliveries and strategic themes
- parked/rejected/promoted filtering

### 6.5 Track And Resource Management

The UI should support:
- creation and editing of tracks
- WIP limit management
- capacity profile selection
- human, AI, and machine resource profile management
- effective capacity preview and impact explanation
- utilization history and hot-spot detection

### 6.6 Delivery And Milestone Management

The UI should support:
- creating deliveries and milestones
- defining scope through visual task selection
- editing target dates, statuses, budgets, risks, and governance metadata
- comparing deliveries
- milestone breakdown within a delivery
- delivery readiness and feasibility summaries
- commit/approval workflow if authorization is enabled

Views needed:
- delivery summary page
- milestone timeline
- scope explorer
- delivery comparison view
- risk register view

### 6.7 Graph Editing And Visualization

Graph editing is a core future requirement.

The UI should support:
- full dependency graph visualization
- critical path highlighting
- delivery-scope subgraph views
- drag-assisted node organization for readability
- dependency creation/removal with guardrails
- validation before graph mutations are committed
- blocked-path exploration
- cycle detection with actionable remediation
- graph diff view between current and proposed changes

Editing rules:
- graph writes must go through core validation
- invalid edges must be rejected with clear reasons
- write preview should show exact file diffs or semantic changes
- large graph operations should support undo/redo within the UI session before save

### 6.8 Planning, Forecasting, And Simulation

The UI should expose all major planning capabilities, including:
- delivery feasibility analysis
- critical path view
- capacity heatmap
- burndown view
- historical velocity trends
- Monte Carlo simulation controls
- what-if scenario builder
- scenario comparison views
- saved scenarios for later discussion

Monte Carlo UI requirements:
- configure iterations, seed, worker usage if applicable
- show percentile outputs and interpretation
- explain assumptions and input model
- allow export of report snapshot

What-if UI requirements:
- remove task from scope
- add member or capacity
- change target date
- change priority
- compare baseline vs scenario side-by-side
- save scenario locally without mutating real delivery unless explicitly applied

### 6.9 AI-Assisted Workflows

The UI should expose AI features already present or planned in COOP:
- AI-assisted task decomposition
- provider/model selection
- provider health and configuration status
- task execution contracts
- run previews and dry-runs
- live execution status
- run artifacts, logs, and audit trail
- token/cost/capacity awareness
- human approval checkpoints

The UI should support multiple providers:
- OpenAI
- Anthropic
- Gemini
- Ollama
- future providers through plugin/provider architecture

AI safety requirements:
- explicit confirmation before write/execution actions
- clear distinction between suggestion, simulation, and real execution
- visible provenance for AI-generated outputs
- stored logs for failures and stack traces
- verbose inspection mode for advanced users

### 6.10 MCP And Integration Surfaces

The UI should support future MCP capabilities, including:
- starting/stopping MCP server
- viewing exposed tools and resources
- inspecting resource payloads
- testing tool invocation locally
- managing integration configuration
- showing connected clients or recent MCP activity if feasible

The UI should also be ready for future integrations such as:
- GitHub PR automation
- webhook plugins
- API server management
- notifications and external systems

### 6.11 Config And Admin Surfaces

The UI should eventually provide safe editors for:
- project config
- ID naming strategy
- alias index format
- AI provider and model config
- authorization policy mappings
- plugin manifests
- default estimation and planning settings
- velocity window and simulation defaults

Config editing requirements:
- structured editors for common settings
- raw YAML editor for advanced users
- diff preview before save
- schema validation and error reporting

### 6.12 Logs, Events, And Auditability

The UI should provide:
- run log viewer
- CLI/application log viewer
- event stream viewer
- plugin event log viewer
- delivery-at-risk event history
- who changed what and when, where available
- last error / verbose diagnostics panel

## 7. CLI Parity Target

The UI should ultimately cover or supersede the major CLI families:
- `init`
- `create`
- `assign`
- `list`
- `show`
- `transition`
- `graph`
- `index`
- `log`
- `migrate`
- `plan`
- `run`
- `status`
- `view`
- `config`
- `alias`
- future `serve`, `mcp`, `ext`, integration commands

Guideline:
- if a workflow is available in CLI and makes sense visually, it should eventually have a UI surface
- terminal-only workflows may still remain for scripting and automation
- UI must not fork behavior from CLI/core rules

## 8. UX Expectations

The future UI should support:
- quick-create from anywhere
- keyboard shortcuts for common operations
- multi-pane workflows for planning and graph editing
- mobile-tolerant viewing, but desktop-first authoring
- clear split between local state and persisted state
- optimistic UI only when rollback is safe
- export options for planning artifacts and reports

Important UX rule:
- advanced power should not require filling massive forms up front
- every major create flow should support a minimal path first, then progressive disclosure

## 9. Technical Requirements

### 9.1 Required Local Service Capabilities

The local service behind the UI will likely need to own:
- filesystem read/write for `.coop`
- index build/rebuild
- validation and migration execution
- graph mutation and verification
- simulation execution
- run/task execution management
- AI provider invocation
- MCP server lifecycle management
- structured log access

### 9.2 Shared Domain Layer

The UI must use shared domain logic from core for:
- parsing and writing entities
- graph validation
- planning and feasibility rules
- velocity and risk detection
- simulation engines
- event semantics
- config interpretation

### 9.3 Data Access Model

Recommended API categories between UI and local service:
- query APIs: read snapshot, entity details, graph, logs, runs, config
- command APIs: create/update/delete/transition/assign/index/rebuild/simulate/execute
- stream APIs: events, run progress, logs, simulation progress

### 9.4 Persistence Model

The source of truth remains:
- `.coop/` files in the repo

Derived caches/indexes may remain in:
- `.coop/.index/`
- future SQLite or other local cache if introduced later

### 9.5 Security Model

For local mode:
- no fake browser-only security assumptions
- all write actions should be explicit and attributable
- auth/authorization rules should still be enforced if enabled in config

For future shared or remote mode:
- network auth and role enforcement can be layered on top, but the domain policy should still be consistent

## 10. Suggested Delivery Stages For UI Evolution

### Stage A: Interactive Workspace Basics
- entity CRUD for ideas, tasks, tracks, deliveries
- editable forms
- improved list/kanban/detail screens
- config-aware create flows
- local service foundation

### Stage B: Graph And Planning Studio
- editable graph
- delivery scope builder
- capacity editor
- critical path and feasibility studio
- what-if scenarios and Monte Carlo controls

### Stage C: AI Operations Console
- provider setup and diagnostics
- AI decomposition flows
- run execution UI
- audit/log viewer
- capacity and token visibility

### Stage D: Platform Console
- MCP management
- integration/plugin management
- webhook and API surfaces
- advanced governance and enterprise overlays

## 11. Open Questions To Refine Later

Questions still to resolve:
- Should the interactive UI remain a browser app with local service, or evolve into a desktop wrapper such as Tauri/Electron?
- Should all edits route through a command bus that mirrors CLI commands exactly, or should there be direct service-level mutations that CLI also reuses?
- What is the right boundary between read-only public views and write-capable admin/operator views?
- How much Git functionality should be embedded in UI versus delegated to existing Git tooling?
- How much MCP functionality should be directly managed in UI versus exposed as diagnostics only?
- Should milestones become first-class schema entities or remain delivery metadata until later?

## 12. Explicit Non-Goals For The Current Read-Only UI

The current shipped UI does not yet provide:
- create/edit/delete operations
- graph mutation
- simulation controls in-browser
- AI execution controls
- MCP controls
- auth/session model
- collaborative live multi-user experience

This draft is intentionally forward-looking and should not be interpreted as current implementation status.

## 13. Exit Criteria For The Future Interactive UI Program

The UI effort should be considered mature when a user can:
- manage a COOP workspace without needing the CLI for common workflows
- create and edit tasks, tracks, deliveries, and milestones visually
- inspect and safely modify the dependency graph
- run feasibility, Monte Carlo, and what-if simulations from the UI
- invoke AI-assisted decomposition and execution flows with auditability
- manage or inspect MCP/integration surfaces from the same product
- trust that UI behavior matches the same core rules as CLI and automation
