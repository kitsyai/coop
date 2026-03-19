# COOP Planning Discipline and Agent Workflow Plan

**Status:** Proposed implementation plan
**Date:** 2026-03-19
**Scope:** Long-term COOP authoring model, planning discipline, AI-assisted refinement, task picking, CLI-agent adapters, Git-native provenance, and archival strategy

---

## 1. Purpose

This document defines how COOP should evolve from a Git-native task tracker into a **planning-grade, agent-ready execution system**.

The target is not only "store tasks in Git". The target is:

- capture the same level of planning discipline currently achieved through structured Markdown planning workflows
- make tasks execution-ready for both humans and coding agents
- let developers choose between:
  - COOP as a planning/control layer over their existing agent workflow
  - COOP as the primary operator that refines, selects, and executes work through AI
- preserve Git-first immutability and project evolution history
- keep the CLI and UI intuitive enough that users do not have to guess where planning information belongs

This plan is based on real usage findings from:

- `heypkv-webapp`
- prior structured planning in `workd/docs/`

---

## 2. Product Goals

COOP should support two valid usage modes.

### Mode A: Planning Layer Over Existing Agent Workflows

Users already write prompts to Codex, Claude, Gemini, or ChatGPT. COOP should improve this flow by:

- refining ideas and tasks into execution-ready work items
- preserving authority documents, plan lineage, and acceptance criteria
- selecting the right task in dependency order
- exposing the context an agent needs to execute safely

In this mode, COOP is not replacing the agent. It is making planning and execution more disciplined.

### Mode B: Agent Operating Plane

Users should also be able to let COOP do the planning and execution orchestration:

- `coop refine idea`
- `coop refine task`
- `coop next task`
- `coop pick task`
- `coop run task`

In this mode, COOP becomes the interaction surface and chooses between provider APIs, local runtimes, or external coding-agent adapters.

---

## 3. Design Principles

### 3.1 DX First

Users should not have to guess:

- where acceptance criteria belong
- how to link tasks to authority docs
- where to store tests required
- how to distinguish immutable source context from execution-time notes

### 3.2 Git First

COOP should lean into Git rather than simulate a database product:

- task evolution should be inspectable through Git history
- planning lineage should be explicit in task metadata
- users should be able to answer:
  - what changed
  - why it changed
  - which plan/doc authorized it
  - what the task originally meant

### 3.3 Structured Where It Matters

Machine-relevant planning fields should be structured.
Narrative richness should remain in Markdown body sections.

### 3.4 Human Reviewable AI

AI-assisted refinement should be:

- proposed
- reviewable
- confirm/apply based
- fully written through COOP parsers/writers

Agents should not need to mutate task files directly to enrich planning context.

### 3.5 COOP Owns Canonical Writes

Structured drafts may come from:

- files on disk
- stdin / shell pipes
- MCP or API payloads
- external agent outputs

But canonical COOP task files must still be written only by COOP after:

- parse
- validate
- normalize
- preview / apply

This preserves schema discipline without blocking streaming or service-driven workflows.

### 3.6 Future-Proof Agent Integration

COOP should support both:

- direct provider API execution
- external coding-agent adapters (`codex`, `claude`, `gemini`)

This must be a first-class architectural decision, not an afterthought.

---

## 4. Current State Assessment

### 4.1 What COOP Already Has

COOP already provides:

- Git-native task files
- dependency graph and readiness engine
- delivery planning
- execution context and runbook model
- AI provider adapters for:
  - OpenAI
  - Anthropic
  - Gemini
  - Ollama
- `coop create task --from IDEA --ai`
- `coop run task`
- MCP and API surfaces
- provider-backed task execution plumbing
- rich free-form task body
- open `enterprise` metadata preservation

### 4.2 What COOP Is Missing

The major gaps are:

1. **Planning-grade task authoring**
   - acceptance criteria are not first-class
   - tests required are not first-class
   - origin / traceability is not first-class

2. **Refinement UX**
   - no `coop refine idea`
   - no `coop refine task`
   - no confirm/apply planning workflow

3. **Task selection UX**
   - `graph next` exists, but there is no ergonomic `pick` / `next task` / `start task` flow

4. **Adapter layer for coding-agent CLIs**
   - current execution uses provider-backed LLM completion
   - there is no adapter abstraction for:
     - Codex CLI
     - Claude Code / Claude CLI
     - Gemini CLI

5. **Git-native provenance model**
   - COOP stores files in Git, but does not yet formally model source lineage strongly enough

6. **Archive strategy**
   - no first-class archive/compaction model for keeping active indexes focused on live work

---

## 5. Recommended Task Authoring Model

The current schema is close, but not sufficient for long-term DX.

### 5.1 Add Small First-Class Planning Fields

Add these to task frontmatter:

```yaml
acceptance:
  - ...

tests_required:
  - ...

origin:
  authority_refs:
    - docs/webapp-mvp-plan.md#phase-a
  derived_refs:
    - docs/derived/mvp-review.md#auth
  promoted_from:
    - IDEA-101
  promoted_to: []
  snapshot_sha256: <optional>
```

### 5.2 Keep These As Markdown Body Sections

The body should use a clear recommended structure:

```markdown
## Objective
## Scope
## Constraints
## References
## Refinement Notes
```

### 5.3 Why This Split

These become machine-first:

- `acceptance`
- `tests_required`
- `origin`

These remain narrative:

- objective
- scope
- constraints
- references
- refinement notes

This gives strong DX without turning tasks into giant nested schema objects.

---

## 6. CLI and UI Authoring Expectations

COOP should be explicit about where data goes.

### 6.1 CLI

The CLI should support:

- `coop create task`
- `coop create task --from-file`
- `coop create task --stdin`
- `coop refine idea`
- `coop refine task`
- `coop apply draft`
- `coop update task`
- `coop add-ref task`
- `coop add-note task`
- `coop next task`
- `coop pick task`
- `coop start task`

Users should never need to wonder:

- whether something belongs in body or frontmatter
- whether a field belongs under `enterprise`
- how to link authority docs

Agents and services should also be able to stream structured drafts to COOP without creating temporary files first.

### 6.2 UI

The UI should expose explicit fields and editors for:

- acceptance criteria
- tests required
- authority refs / derived refs
- context paths / files / tasks
- runbook
- task selection and pick/start flows

The UI should not be a raw file editor.

---

## 7. Refinement Workflows

### 7.1 `coop refine idea <id>`

Purpose:

- turn an idea into a planned task set and draft graph

Behavior:

1. load the idea
2. gather linked docs and repo context
3. build a planning prompt
4. call the selected refinement backend
5. produce:
   - proposed tasks
   - dependencies
   - acceptance
   - tests required
   - origin refs
   - body sections
6. show a review/apply diff
7. write through COOP writer only
8. rebuild graph/index

### 7.2 `coop refine task <id>`

Purpose:

- turn a drafted task into an execution-ready task

Behavior:

1. load the task
2. follow `origin.authority_refs`
3. gather codebase and dependency context
4. build a refinement prompt
5. propose:
   - clarified acceptance
   - tests required
   - execution context
   - runbook
   - references
   - missing dependency links
6. show review/apply diff
7. write through COOP writer only

### 7.3 Required UX Rule

Refinement must always support:

- preview
- confirm/apply
- deterministic fallback when AI is unavailable

### 7.4 Draft Ingestion Model

COOP should support draft ingestion from both files and streams.

Examples:

- `coop create task --from-file draft.yml`
- `coop create task --stdin < draft.yml`
- `cat draft.yml | coop create task --stdin`
- `coop refine task PM-101 --input-file brief.md`
- `cat brief.md | coop refine task PM-101 --stdin`
- `coop apply draft --from-file .coop/tmp/refinements/PM-101.yml`
- `some-agent | coop apply draft --stdin`

Rules:

1. input files or stdin payloads are draft inputs, not source of truth
2. COOP parses and validates the input against a supported draft schema
3. COOP shows the normalized apply plan or diff
4. COOP writes the canonical task files itself
5. canonical `.coop/projects/<id>/tasks/*.md` files are never directly replaced by streamed content

---

## 8. Task Picking and Start-Work Flows

### 8.1 `coop next task`

Human-friendly wrapper over readiness ordering.

Behavior:

- defaults to active project
- optionally uses default delivery/track from config
- returns the single top ready task
- explains why that task is next

### 8.2 `coop pick task`

Operational action, not just read-only listing.

Behavior:

- selects the top ready task
- optionally filters by track/delivery/executor
- optionally assigns it
- optionally moves it to `in_progress`
- prints execution brief and context

### 8.3 `coop start task`

High-level ergonomic entry point.

Possible flow:

1. pick top task
2. transition to `in_progress`
3. render execution brief
4. optionally invoke:
   - external coding agent adapter
   - `coop run task`

---

## 9. Agent Integration Architecture

COOP should support two execution backends.

### 9.1 Provider API Backend

Backends:

- OpenAI
- Anthropic
- Gemini
- Ollama

Use case:

- users with API keys
- predictable integration
- lower friction for headless automation

### 9.2 External Coding-Agent Adapter Backend

Backends:

- Codex CLI
- Claude Code / Claude CLI
- Gemini CLI

Use case:

- users with subscription-based coding-agent access
- no API key requirement
- local interactive environments

### 9.3 Adapter Layer Requirements

Introduce a separate adapter abstraction:

```ts
interface PlanningAgentAdapter {
  refineIdea(input): Promise<RefinementProposal>
  refineTask(input): Promise<RefinementProposal>
}

interface ExecutionAgentAdapter {
  executeTask(input): Promise<ExecutionResult>
}
```

Adapters should support:

- direct provider-backed execution
- external CLI invocation
- mock/deterministic testing mode

This separation is important.
Planning adapters and execution adapters are related but not identical.

---

## 10. Git-Native Immutability and Provenance

COOP should not try to out-Git Git.

### 10.1 What COOP Should Model

COOP should model:

- authority docs that define the task
- derived docs that refined it
- idea/task promotion lineage
- optional source snapshot hash

### 10.2 What Git Should Provide

Git should provide:

- file history
- diffs
- blame/evolution
- commit-linked change narrative

### 10.3 Principle

COOP should make provenance explicit enough that Git history is meaningful.

Users should be able to answer:

- which authority doc created this task
- what derived planning documents influenced it
- how it evolved across commits

without needing a separate planning database.

---

## 11. Archive Strategy

COOP should later support explicit archival to keep active indexes fast.

### 11.1 Targets for Archival

- completed tasks
- old releases
- stale reference docs
- historical decisions

### 11.2 Archive Principles

- archival must preserve Git history
- archival should reduce active index size
- archived items must remain queryable on demand
- active commands should default to live workspace, not full history

### 11.3 Likely Future Commands

- `coop archive task <id>`
- `coop archive release <id>`
- `coop archive sweep`
- `coop view archive`

Archive is not immediate priority, but the task model and index strategy should not block it.

---

## 12. Recommended Implementation Phases

### Phase A — Planning Model Upgrade

Implement:

- additive task schema changes:
  - `acceptance`
  - `tests_required`
  - `origin`
- parser/writer/validator updates
- `show task` and GitHub PR generation updates
- task body convention docs

Exit:

- COOP tasks can store planning-grade context without custom enterprise guessing

### Phase B — Refinement Commands

Implement:

- `coop refine idea`
- `coop refine task`
- draft ingestion from file and stdin
- `coop apply draft`
- proposal/review/apply flow
- provider-backed planning refinement

Exit:

- developers can refine through COOP from prompts, files, or streamed agent/service output instead of external Markdown handoffs

### Phase C — Pick / Start UX

Implement:

- `coop next task`
- `coop pick task`
- `coop start task`

Exit:

- users can reliably move from backlog to execution without manual graph interpretation

### Phase D — External Coding-Agent Adapters

Implement:

- adapter abstraction
- Codex adapter
- Claude adapter
- Gemini adapter

Exit:

- users can use COOP even when they only have subscription-based agent access

### Phase E — UI Planning and Execution Surfaces

Implement:

- planning-grade task editor
- refine/pick/start flows in UI
- AI provider and adapter configuration

Exit:

- full interactive planning and execution without file editing

### Phase F — Archive and Index Optimization

Implement:

- archival model
- archive-aware indexes
- active vs archived query surfaces

Exit:

- large workspaces remain fast without losing project history

---

## 13. Near-Term Recommendation

The next implementation move should be **Phase A**, not adapter work.

Reason:

- adapter layer without a strong authoring model only automates weak tasks
- first fix the task model and planning discipline
- then refinement and selection UX
- then execution adapters

This order optimizes for COOP’s long-term quality, not just the shortest path.

---

## 14. Success Criteria

COOP succeeds here when:

1. a planned task carries enough structured context that an agent can execute without guessing
2. users do not need to hand-edit Markdown files to enrich planning data
3. the same task can be:
   - planned by COOP
   - selected by COOP
   - executed via provider API or external coding agent
4. Git history shows how the task and its supporting references evolved
5. UI and CLI both expose the same planning concepts clearly

---

**End of Document**
