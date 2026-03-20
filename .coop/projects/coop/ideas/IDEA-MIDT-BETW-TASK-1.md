---
id: IDEA-MIDT-BETW-TASK-1
title: Evaluate a construct between idea and task
created: 2026-03-20
aliases: []
author: pkvsi
status: captured
tags:
  - product-model
  - backlog
  - planning
  - workflow
source: backlog-followup
linked_tasks: []
---

## Problem

COOP currently has idea, 	ask, 	rack, and delivery, but no first-class construct for work that is more concrete than an idea and larger than a directly executable task.

## Proposal

Evaluate whether COOP needs an intermediate construct such as epic, initiative, feature-set, or package-of-work.

## Questions

- Is this actually needed, or can deliveries plus tasks cover the use case?
- If needed, should the construct be generic or opinionated?
- How should it relate to ideas, tasks, tracks, and deliveries?
- Does it primarily help planning, backlog shape, reporting, or AI execution context?
- What migration and DX cost would adding it create?

## Acceptance Criteria

- We can clearly decide whether the construct is necessary.
- If necessary, we can define its responsibility boundary against idea, task, track, and delivery.
- If unnecessary, we can document the recommended modeling pattern using existing constructs.

## Notes

- Do not implement the construct until the modeling case is clear.
- This is a product-model evaluation item, not an implementation task yet.
