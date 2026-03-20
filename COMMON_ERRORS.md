# COOP Common Errors

Common CLI and integration failures, what they mean, and what to check first.

## `Missing .coop directory at ... Run 'coop init'.`

Meaning:
- the current repository is not initialized for COOP

Fix:
```bash
coop init
```

If the workspace has multiple projects:
```bash
coop project list
coop project use <id>
```

## `Task 'XYZ' not found.`

Meaning:
- the task id or alias does not resolve to an existing task file

Check:
- typo in task id
- alias not created
- command run from wrong repository

Useful commands:
```bash
coop list tasks
coop list alias
```

## `coop` resolves to `coop.ps1` and PowerShell blocks it

Meaning:
- global npm installed the normal Windows shims
- PowerShell is preferring `coop.ps1`
- the current shell or agent session has stricter script execution policy than your interactive shell

Fix:
```powershell
coop.cmd --help
coop.cmd help-ai --format json
```

For automation on Windows:
- prefer `coop.cmd` in PowerShell-based agents
- or wrap `coop` in your PowerShell profile to call `coop.cmd`

## `Invalid target status '...'`

Meaning:
- the requested status is outside the supported task state machine

Use one of:
- `todo`
- `in_progress`
- `blocked`
- `in_review`
- `done`
- `canceled`

## `Invalid transition X -> Y. Allowed: ...`

Meaning:
- the target status is valid in general, but not valid from the task's current state

Example:
- `todo -> done` is not allowed directly

Fix:
- move through the expected path, for example:
```bash
coop start task PM-101
coop review task PM-101
coop complete task PM-101
```

## `blocked -> todo requires all dependencies resolved.`

Meaning:
- the task still has dependencies not in `done` or `canceled`

Fix:
- inspect dependencies
- complete or cancel the dependency tasks first

Useful commands:
```bash
coop show task PM-101
coop graph validate
coop graph next
```

## `User '...' is not permitted to ...`

Meaning:
- advisory authorization denied the operation

Fix:
- use a user mapped to the correct role in `.coop/projects/<project.id>/config.yml`
- or override explicitly if you intend to bypass the advisory check

Example:
```bash
coop transition task PM-101 in_review --user lead-user
coop transition task PM-101 in_review --user viewer-user --force
```

## `Task failed structural validation: ...`

Meaning:
- the task being created or updated violates schema rules

Common causes:
- bad id format
- missing required fields
- invalid enum values
- filename/id mismatch

Useful command:
```bash
coop graph validate
```

## `Scope include task '...' does not exist.`

Meaning:
- a delivery was created with a task id that is not present under the active project's `tasks/`

Fix:
- create the task first
- or correct the scope list

## `GitHub integration requires environment variable 'GITHUB_TOKEN'.`

Meaning:
- GitHub PR sync was triggered but the token env var is not available

Fix:
```powershell
$env:GITHUB_TOKEN="..."
```

Also confirm:
- `.coop/projects/<project.id>/config.yml -> github.token_env`

## `GitHub integration requires github.owner and github.repo ...`

Meaning:
- COOP could not resolve the target GitHub repository from config or git remote

Fix:
- set `github.owner` and `github.repo` in `.coop/projects/<project.id>/config.yml`
- or configure `origin` to a GitHub remote

## `No linked GitHub PR for ...; merge skipped.`

Meaning:
- task moved to `done`, but COOP has no stored PR metadata on that task

Typical cause:
- task was never transitioned to `in_review`
- or GitHub PR creation failed earlier

Fix:
- inspect the task
- move it through `in_review` first

## `Invalid GitHub webhook signature.`

Meaning:
- inbound GitHub webhook did not match `GITHUB_WEBHOOK_SECRET`

Fix:
- ensure GitHub webhook secret matches local env
- confirm `.coop/projects/<project.id>/config.yml -> github.webhook_secret_env`

## `No COOP task linked to PR #...`

Meaning:
- GitHub webhook arrived, but no task in the active project's `tasks/` has matching stored PR metadata

Typical cause:
- PR was created outside COOP
- task metadata was not written
- wrong repository received the webhook

## `External task 'external:repo/TASK' could not be reached.`

Meaning:
- COOP tried to resolve a cross-repo dependency through the configured API server and the remote was unavailable

Check:
- remote repo API server is running
- `.coop/projects/<project.id>/config.yml -> api.remotes.<repo>.base_url`
- network/port correctness

Typical local command:
```bash
coop serve --port 3847
```

## `No API base URL configured for external repo '...'`

Meaning:
- a task uses `external:repo/TASK`, but there is no matching entry under `.coop/projects/<project.id>/config.yml -> api.remotes`

Fix:
- add the remote repo mapping to config

## `Task PM-101 is in_progress; expected in_review for GitHub sync.`

Meaning:
- a GitHub review or merge webhook arrived before COOP considered the task review-ready

Fix:
- transition the task to `in_review` first
- then let webhook sync complete the `done` transition

## `Plugin action 'github_pr' requires a registered action handler.`

Meaning:
- the plugin manifest is valid, but it was executed in a context that did not wire the GitHub handler

Typical cause:
- custom internal code path calling plugin execution directly

Fix:
- use the CLI transition/webhook paths
- or register the GitHub plugin action handler in your integration code

## `stack trace saved: ...`

Meaning:
- COOP handled the error and stored the full stack in workspace `.coop/logs/cli.log`
- outside a workspace, the fallback path is `~/.coop/logs/cli.log` or `COOP_HOME/logs/cli.log`

Useful commands:
```bash
coop log --last
coop log --last --verbose
```

## `[plugin:vite:css] ... use '@tailwindcss/postcss'`

Meaning:
- the installed COOP UI package is older than the Tailwind 4 PostCSS layout expected by your repo

Fix:
- upgrade to COOP `2.0.0` or newer
- reinstall dependencies so `@tailwindcss/postcss` is present

## `Multiple COOP projects found. Pass --project <id> or run 'coop project use <id>'.`

Meaning:
- the workspace has more than one COOP project and the command could not infer which one to use

Fix:
```bash
coop project list
coop project use <id>
# or for a one-off command
coop --project <id> list tasks
```
