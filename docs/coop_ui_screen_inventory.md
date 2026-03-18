# COOP UI Screen And Module Inventory

Status: Draft
Last Updated: 2026-03-18
Purpose: Concrete inventory of routes, screens, modules, and interaction surfaces required for a full-operations COOP application.

## 1. Application Areas

Top-level product areas:
- Workspace
- Backlog
- Ideas
- Tasks
- Graph
- Deliveries
- Milestones
- Planning
- Runs
- AI
- MCP
- Integrations
- Config
- Logs

## 2. Global Shell

Global shell should include:
- workspace selector
- global search
- command palette
- navigation rail/header
- activity/notification drawer
- index health indicator
- current mode indicator: read-only, editable, simulation, execution
- user/role context if authorization is enabled

## 3. Route Inventory

### 3.1 Workspace Home

Purpose:
- overall operating overview

Key panels:
- repo health
- task status summary
- delivery health summary
- recent runs and events
- quick actions

Primary actions:
- create item
- rebuild index
- open logs
- open planning studio

### 3.2 Ideas

Views:
- idea list
- idea detail
- idea quick create
- idea refinement form
- idea-to-task decomposition flow

Actions:
- create
- edit
- promote
- park
- reject
- decompose with AI
- link to delivery

### 3.3 Tasks

Views:
- task list/table
- task board/kanban
- task detail
- task bulk-edit view
- task risk view
- task alias view

Actions:
- create
- edit
- delete
- assign
- transition
- link dependencies
- add acceptance criteria
- configure runbook
- add/remove aliases

### 3.4 Tracks And Resources

Views:
- track list
- track detail/editor
- resource profile list
- capacity profile detail
- utilization overview

Actions:
- create/edit track
- set WIP
- attach capacity profiles
- create/edit human/AI/machine resources
- inspect effective capacity

### 3.5 Graph Studio

Views:
- full graph explorer
- delivery-scoped graph
- blocked-path explorer
- critical-path view
- graph diff view

Actions:
- add edge
- remove edge
- inspect blockers
- validate graph
- preview mutations
- apply mutation set

### 3.6 Deliveries

Views:
- delivery list
- delivery detail
- scope builder
- delivery comparison
- delivery risk register

Actions:
- create/edit delivery
- set scope
- change target date
- set status
- attach risks/governance data
- commit delivery if auth permits

### 3.7 Milestones

Views:
- milestone list
- milestone detail
- delivery milestone map

Actions:
- create/edit milestone
- map tasks to milestone
- update dates/status

Note:
- milestone schema is still to be finalized, but UI should reserve a clear surface for it

### 3.8 Planning Studio

Views:
- feasibility summary
- capacity heatmap
- burndown view
- velocity view
- what-if scenario builder
- Monte Carlo simulation view

Actions:
- run feasibility
- change scenario inputs
- compare baseline vs scenario
- save local scenario
- export report

### 3.9 Runs And Execution

Views:
- run queue/history
- run detail
- live execution panel
- artifact viewer
- failure diagnostics

Actions:
- dry-run task
- execute task
- inspect steps
- retry failed run
- review produced artifacts

### 3.10 AI Console

Views:
- provider config
- model selector
- provider diagnostics
- decomposition console
- execution oversight view
- token/cost dashboard

Actions:
- set provider/model
- test provider connectivity
- run AI decomposition
- approve/reject AI suggestions
- inspect prompts/logs where appropriate

### 3.11 MCP Console

Views:
- MCP status
- tools explorer
- resources explorer
- tool test harness
- event/activity panel

Actions:
- start/stop MCP
- inspect tool schema
- invoke tool in test mode
- inspect resource output

### 3.12 Integrations

Views:
- plugin list
- plugin detail
- webhook/event log
- integration health panel

Actions:
- enable/disable plugin
- edit manifest/config
- test webhook/integration connection
- inspect recent events

### 3.13 Config And Admin

Views:
- structured config editor
- raw YAML editor
- authorization policy editor
- migration/validation page
- schema/version health

Actions:
- edit config
- preview diff
- validate config
- run migration
- rebuild index

### 3.14 Logs And Diagnostics

Views:
- app log
- run log
- plugin log
- last error view
- verbose diagnostics panel

Actions:
- open latest error
- inspect stack trace
- filter logs
- export diagnostic bundle if needed later

## 4. Shared UI Modules

Reusable modules likely needed across screens:
- quick-create modal
- item editor drawer
- diff preview modal
- confirmation dialog
- graph canvas
- simulation result viewer
- log viewer
- audit/event timeline
- artifact viewer
- command palette
- search results panel

## 5. Data And Service Dependencies

The UI will need application APIs for:
- workspace state
- item CRUD
- graph queries and mutations
- delivery planning and simulation
- run execution lifecycle
- AI provider operations
- MCP operations
- config and validation
- logs and events

## 6. Route Prioritization Suggestion

Early interactive routes:
- Workspace Home
- Tasks
- Ideas
- Deliveries
- Graph Studio
- Planning Studio

Second wave:
- Runs
- AI Console
- Config/Admin

Third wave:
- MCP Console
- Integrations
- deeper governance/admin overlays

## 7. Production-Grade Expectations

A screen should not be considered complete unless it has:
- empty state
- loading state
- error state
- validation feedback
- confirmation rules for destructive actions
- clear write/audit behavior
- keyboard accessibility baseline

## 8. Open Questions For Later Refinement

Questions to settle during later design passes:
- which actions must stay CLI-first for scripting reasons
- whether graph editing should be freeform or guided-only
- how much Git context should be surfaced directly in UI
- how milestone UX should relate to deliveries and tasks
- whether AI and MCP should share an "Operations" area or remain separate