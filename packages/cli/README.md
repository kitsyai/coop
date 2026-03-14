# @kitsy/coop

CLI package for COOP.

Current implemented command families:
- `coop`
- `coop init`
- `coop create task ...`
- `coop create idea ...`
- `coop create track ...`
- `coop create delivery ... [--commit] [--user <user>] [--force]`
- `coop list tasks|ideas|alias ...`
- `coop show task|idea ...`
- `coop transition task ... [--user <user>] [--force]`
- `coop graph validate|next|show|critical-path ...`
- `coop plan delivery <name>`
- `coop plan capacity <track>`
- `coop view kanban`
- `coop view timeline --delivery <name>`
- `coop migrate --dry-run --to 2`
- `coop alias ...`
- `coop list alias [pattern]`
- `coop config index.data yaml|json`
- `coop config id.naming "<TYPE>-<USER>-<YYMMDD>-<RAND>"`

Known limitations:
- `run`, `assign`, `index`, `status`, `ext` are placeholders for future phases.
- Full indexing engine (Prompt 3.4) is not implemented yet.
- Authorization is advisory and config-driven (`.coop/config.yml -> authorization`).

