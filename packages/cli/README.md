# @kitsy/coop

CLI package for COOP.

Current implemented command families:
- `coop`
- `coop init`
- `coop create task ...`
- `coop create task --from <idea> --ai`
- `coop create idea ...`
- `coop create track ...`
- `coop create delivery ... [--commit] [--user <user>] [--force]`
- `coop assign task <id> --to <assignee> [--actor <actor>]`
- `coop list tasks|ideas|alias ...`
- `coop show task|idea ...`
- `coop transition task ... [--user <user>] [--force]`
- `coop graph validate|next|show|critical-path ...`
- `coop index status|rebuild`
- `coop plan delivery <name>`
- `coop plan delivery <name> --monte-carlo [--iterations <n>]`
- `coop plan capacity <track>`
- `coop status [--today <date>]`
- `coop view kanban`
- `coop view timeline --delivery <name>`
- `coop view velocity [--today <date>]`
- `coop view burndown --delivery <name> [--today <date>]`
- `coop view capacity [--today <date>]`
- `coop ui [--host <host>] [--port <port>] [--no-open]`
- `coop migrate --dry-run --to 2`
- `coop alias ...`
- `coop list alias [pattern]`
- `coop config index.data yaml|json`
- `coop config id.naming "<TYPE>-<USER>-<YYMMDD>-<RAND>"`
- `coop config ai.provider mock|openai|anthropic|gemini|ollama`
- `coop config ai.model <model-name>`
- `coop run task <id> [--step <step>] [--dry-run]`

Known limitations:
- `ext` is still a placeholder for future phases.
- Provider-backed AI is supported for `openai`, `anthropic`, `gemini`, and `ollama` via `.coop/config.yml` + env vars.
- Authorization is advisory and config-driven (`.coop/config.yml -> authorization`).
- Plugin runtime supports manifest triggers under `.coop/plugins/*.yml` (webhook + console actions).
- `coop ui` is read-only and depends on local `.coop/.index` data. The command rebuilds stale indexes before launch.

Provider config quick example:
```yaml
ai:
  provider: openai
  model: gpt-5-mini
  openai:
    api_key_env: OPENAI_API_KEY
```

