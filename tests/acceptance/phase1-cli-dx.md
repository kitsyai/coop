# Phase 1 CLI DX Acceptance

This checklist captures manual acceptance scenarios and expected outcomes for the current Phase 1 CLI surface.

## A1. Short create commands

Command:

```bash
coop create idea "subscribe page"
```

Expected:

- command succeeds without prompting for optional fields
- one new file is created in `.coop/ideas/`
- generated id uses distributed format (`IDEA-<ACTOR>-<YYMMDD>-<TOKEN>`)
- title is written as `subscribe page`

## A2. Distributed ID strategy

Commands:

```bash
coop create task "first task"
coop create task "second task"
```

Expected:

- both commands succeed
- two unique files are created under `.coop/tasks/`
- ids are not simple sequential counters like `PM-1`, `PM-2`
- ids include actor/date/random token segments

## A3. Error output and stack trace behavior

Command:

```bash
coop transition task PM-MISSING done
```

Expected:

- command exits non-zero
- terminal shows concise message (`[COOP] ...`)
- terminal does not dump full stack trace by default
- terminal points to saved log location

Follow-up:

```bash
coop log --last
coop log --last --verbose
```

Expected:

- `--last` shows latest error message and command
- `--verbose` includes stack trace

## Automated Coverage Mapping

Automated by:

- `packages/cli/src/__tests__/e2e/phase1.test.ts`
  - `supports short create commands with positional title and defaults`
  - `uses distributed non-sequential task IDs by default`
  - `prints concise errors and stores stack traces in log`
