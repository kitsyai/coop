# COOP v3 Design Rationale

**Status:** Context and rationale document  
**Date:** 2026-03-22

This document captures why COOP v3 exists, which product problems it is meant to solve, what tradeoffs it is intentionally making, and what architectural additions are being introduced to support that direction.

It is not the canonical implementation spec. The canonical v3 design documents remain:
- `docs/coop_architecture_v3.md`
- `docs/coop_task_schema_v3.md`
- `docs/coop_records.md`
- `docs/coop_identity_actions.md`

---

## 1. Why V3 Exists

COOP started as a Git-native planning and execution layer. In real usage, that was not enough.

The core problem is that software intent degrades as work moves through the delivery lifecycle.

A team starts with an original idea, plan, or architecture document. That is the intended system, or **A**.

Then the work is decomposed:
- ideas become tasks
- tasks become implementation work
- implementation introduces local decisions and shortcuts
- verification introduces regressions, blockers, and findings
- user feedback creates another round of change

By the time the system reaches production, the delivered system is **B**.

The problem is not that A changed. Change is normal. The problem is that the system usually loses the ability to explain:
- how A became B
- where the drift happened
- which changes were intentional
- which changes were accidental
- which tasks or implementations introduced regressions
- whether the final system still matches the reference intent closely enough

That is the core reason for COOP v3.

---

## 2. Core Problems To Solve

### 2.1 Reference Intent vs Implemented Reality

Users create ideas, plans, and architecture docs as reference material. COOP then creates tasks from those sources and uses them as execution guidance.

Once execution starts, additional truth appears that is usually not captured well enough:
- what was actually implemented
- what tests and checks were run
- what caveats or compromises were introduced
- what regressions or limitations were found
- what follow-up work emerged

COOP needs a first-class way to compare:
- what the reference docs asked for
- what the implementation actually became over time

This is the purpose of records, summaries, and future drift detection.

### 2.2 Role-Separated AI Execution

AI agents are no longer just one-off assistants. They can act in different roles:
- implementer
- reviewer
- tester
- release signer

COOP needs an identity and role surface so the same underlying agent family can operate under different policies and responsibilities.

This is the purpose of principals, roles, named actions, and authorization.

### 2.3 Multi-User and Multi-Agent Mutation Safety

In a git-first system, multiple users and agents changing `.coop` state creates conflict pressure.

The problem is not only file conflicts. It is semantic conflict:
- two users transition the same task differently
- two agents add different findings to the same work item
- one user changes planning intent while another records execution truth

COOP needs a collaboration model that can later separate individual proposed mutations from canonical state and replay them deliberately.

This is the purpose of the merge-work direction.

---

## 3. Is The Problem Real?

Yes.

The A -> B drift problem is one of the most persistent problems in software delivery.

Most tools do not model it.
They stop at workflow state:
- backlog
- in progress
- done

They do not ask:
- did implementation still match the original plan?
- where did the plan drift?
- what is the cumulative drift across a delivery?
- which implementation caused which regression?
- what is the latest execution truth for this part of the system?

That gap becomes even more important in AI-assisted delivery, because machines can generate large amounts of code and change quickly, but teams still need traceability, reviewability, and deterministic control.

---

## 4. Why This Is Worth Building

COOP v3 introduces a capability that mainstream planning tools generally do not provide:

### 4.1 Execution Truth As A First-Class Ledger

COOP aims to store not only workflow state, but execution truth:
- implementation claims
- verification claims
- deviations
- regressions
- review notes
- follow-up findings
- summary artifacts

### 4.2 Reference-vs-Reality Diff

COOP aims to answer:
- the reference docs asked for X
- the system currently is Y
- here are the gaps, accepted deviations, unresolved deviations, regressions, and follow-ups

### 4.3 Role-Separated AI Workflows

COOP aims to support different AI roles under explicit policy:
- Codex as implementer
- Codex or Claude as reviewer
- Gemini as tester
- CI or a human as release signer

This is a good fit for the AI coding era and should remain one of COOP's core architectural strengths.

---

## 5. Risks And Design Discipline

The problem is real, but the solution carries real risks.

### 5.1 Adoption Friction

Records only work if they are created consistently.

That is difficult for humans alone.
It is much more realistic in an AI-assisted workflow, because agents can be taught to emit records as part of their normal operating procedure.

### 5.2 Summary Complexity

Task-level summaries are straightforward.
Track-level and system-level summaries are harder.
If the aggregation logic is weak, the output becomes misleading rather than useful.

This is why COOP v3 must keep clear boundaries between:
- tasks
- runs
- records
- summaries
- decisions

### 5.3 Too Much In One Release

Records, identity/actions, and merge-work are three meaningful changes.
The correct response is not to remove them arbitrarily, but to make the rollout disciplined:
- records first
- identity/actions as enabling infrastructure
- merge-work reserved before implementation

---

## 6. Product Positioning

COOP should be framed as:

**A Git-native planning and execution truth layer for AI-assisted software delivery.**

More concretely:
- AI talks to COOP for planning, context, and task selection
- COOP talks to AI for planning and execution
- COOP preserves the chain from reference intent to delivered reality

The strongest differentiator is not role-based access by itself.
The strongest differentiator is:
- execution truth
- reference-vs-reality understanding
- deterministic planning and delivery with AI in the loop

---

## 7. V3 Vision

COOP v3 is built around this vision:

**COOP is an AI coding enabler that helps teams plan, execute, and deliver deterministic products through AI.**

That means:
- COOP must assemble execution context deliberately
- COOP must define what executors receive and what they return
- COOP must capture what actually happened during execution
- COOP must make drift, regressions, and rework visible
- COOP must support human, agent, and CI principals cleanly

---

## 8. Architectural Additions In V3

### 8.1 Context Assembly Protocol

When an agent picks up a task, it should not receive only a task file.

COOP should assemble a canonical execution context package containing:
- the task itself
- authority and derived references
- upstream implementation summaries
- open findings on dependencies
- relevant decision records
- execution permissions and constraints
- expected outputs and acceptance bar

This is how COOP keeps execution deterministic across different agent backends.

### 8.2 Execution Contract

COOP needs a formal contract between itself and the executor.

That contract includes:
- input contract: context, permissions, constraints, success criteria
- output contract: status, changed files, execution summary, structured recordable results
- liveness contract: progress, timeout, and failure handling for long-running work

Without this, every agent integration becomes inconsistent.

### 8.3 Re-Planning Surface

Execution discovers planning mistakes.
COOP needs a way for agents and humans to propose plan changes through COOP itself.

Examples:
- split this task
- revise this estimate
- add this missing dependency
- create this new follow-up task

This is a future surface, but it should be anticipated now.

### 8.4 Quality Gates

Lifecycle state alone is too weak.
COOP needs configurable progression rules so that movement through task, track, delivery, and release stages can be evaluated against quality conditions.

Examples:
- do not mark task done without verification
- do not commit delivery with unresolved deviations
- do not run release signoff unless release testing passed

### 8.5 Observability And Health

COOP should eventually be able to answer:
- how fast is the project moving?
- is drift increasing or decreasing?
- what percentage of completed tasks are properly verified?
- how often are tasks rejected and reworked?

These are health questions, not just planning questions.

---

## 9. Important Future Capabilities Enabled By V3

These are not necessarily first-release features, but the architecture should support them from the start.

### 9.1 Automated Drift Detection

A future `coop check drift` surface should compare reference intent against implemented state and propose deviation or follow-up findings.

### 9.2 Agent Handoff Context

A future `coop context-for <task-id>` surface should assemble a concise, execution-ready packet for the next agent or developer picking up related work.

### 9.3 Decision-Linked Deviations

Intentional deviations should be tied to explicit decisions so summaries can separate approved scope shifts from accidental drift.

### 9.4 Regression Provenance

The system should eventually trace regressions back to the implementation record that introduced them.

---

## 10. What COOP Should Not Become

V3 should remain disciplined about product boundaries.

COOP should **not** become:

### 10.1 A Workflow Orchestration Engine

COOP should remain the planning and truth layer.
A separate orchestration layer may later sit on top of COOP, but COOP itself should not become a full autonomous execution scheduler.

### 10.2 A Real-Time Collaboration Tool

COOP is git-first and asynchronous.
Live presence, cursors, or synchronous editing are not core COOP concerns.

### 10.3 A Capability Registry Product

It is enough for now to allow optional capability metadata on principals.
A full intelligence layer for agent selection can come later if needed.

---

## 11. Immediate Priority Guidance

The right near-term implementation order is:

1. records and task-level execution truth
2. identity and actions as enabling infrastructure
3. context assembly and execution contract surfaces
4. quality gates
5. track/system summaries
6. merge-work later

This keeps COOP grounded in the real problem while avoiding premature complexity.

---

## 12. Why This Document Exists

This document exists so future v3 work does not lose the original motivation.

The architecture, schema, records plan, and identity plan define **how** COOP v3 should work.
This brief defines **why** those changes exist and what product problem they are meant to solve.

If implementation choices later conflict with this brief, the question to ask is:

- does the change improve COOP's ability to preserve execution truth and explain how A became B?
- does it strengthen deterministic AI-assisted delivery?
- does it keep COOP within its intended product boundary?

If the answer is no, the change is probably heading in the wrong direction.
