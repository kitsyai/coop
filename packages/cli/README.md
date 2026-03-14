# @kitsy/coop

CLI package for COOP.

Current implemented command families:
- `coop`
- `coop init`
- `coop create task ...`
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
- `coop plan capacity <track>`
- `coop status [--today <date>]`
- `coop view kanban`
- `coop view timeline --delivery <name>`
- `coop migrate --dry-run --to 2`
- `coop alias ...`
- `coop list alias [pattern]`
- `coop config index.data yaml|json`
- `coop config id.naming "<TYPE>-<USER>-<YYMMDD>-<RAND>"`

Known limitations:
- `run` and `ext` are placeholders for future phases.
- Authorization is advisory and config-driven (`.coop/config.yml -> authorization`).
- Plugin runtime supports manifest triggers under `.coop/plugins/*.yml` (webhook + console actions).

