---
id: IDEA-NATU-LANG-COOP-1
title: Natural-language COOP command recommender
created: 2026-03-20
aliases:
  - IDEA-PKVSI-260320-EBEE3536
author: pkvsi
status: captured
tags:
  - dx
  - ai
  - cli
  - help
  - backlog
source: prompt-testing
linked_tasks: []
---

## Problem

Developers and weaker AI agents still need to translate natural-language intent into exact COOP commands. Even with `help-ai`, this creates command-guessing, documentation lookup, and prompt friction.

## Proposal

Add a natural-language command recommender to COOP. A developer or agent should be able to describe the desired outcome in plain language and receive the exact COOP commands to run, grounded in the current command surface and workspace state.

## Target UX

- `coop ask "I want to pick the next MVP task and start it"`
- `coop ask "How do I refine this task with a contract review doc?"`
- `coop ask "How do I create a task from stdin?"`

## Expected Output

- exact verified COOP commands
- brief explanation for each command
- prerequisites or config requirements
- optional alternatives when multiple valid flows exist
- machine-readable output mode for agents

## Why This Matters

- reduces command guessing for developers
- improves weaker-agent compliance with the actual COOP surface
- keeps COOP as the authority instead of relying on ad hoc prompt knowledge
- creates a better onboarding path for new users

## Acceptance Criteria

- Natural-language intent can be mapped to exact COOP commands without inventing unsupported commands.
- Recommendations are grounded in the current COOP capability catalog and workspace state.
- Output supports both human-readable and machine-readable formats.
- The surface is useful for both developers and AI agents.

## Notes

- This should be a command recommender, not a general chatbot.
- It should reuse `help-ai` and other structured capability metadata rather than duplicate command knowledge.
- Later it may support one-click or agent-triggered execution, but initial scope is recommendation only.
