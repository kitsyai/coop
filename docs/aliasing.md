# COOP Alias Model

COOP IDs are conflict-resistant by default (`PREFIX-ACTOR-YYMMDD-RANDOM`).
Aliases provide memorable names for day-to-day usage.

## Canonical Alias Rules

- aliases are case-insensitive and stored in uppercase
- `_` is normalized to `.`
- `-` is preserved as part of the alias
- allowed characters: `A-Z`, `0-9`, `.`, `-`
- aliases are globally unique across tasks and ideas
- aliases cannot conflict with any item ID

Examples:

- `PAY_UPI` => `PAY.UPI`
- `FOOD_RECEP-1` => `FOOD.RECEP-1`
- `RECEP-1.FOOD` remains `RECEP-1.FOOD`

## Commands

```bash
# add aliases
coop alias PM-USER-260310-AB12CD34 PAY_UPI FOOD_RECEP-1
coop alias add IDEA-USER-260310-FA12BC34 FIN-0

# remove aliases
coop alias rm PAY_UPI FOOD_RECEP-1

# list aliases (wildcard supported)
coop alias list PAY*
coop list alias PAY*

# resolve alias target
coop alias show PAY_UPI
```

## ID Or Alias Resolution

Commands that accept item identifiers also accept aliases:

- `coop show task <idOrAlias>`
- `coop show idea <idOrAlias>`
- `coop transition task <idOrAlias> <status>`
- `coop alias add|rm <idOrAlias> ...`

Resolution order:

1. exact ID match
2. exact alias match

## Alias Index Format

Alias lookup data is stored in `.coop/.index/`:

- `.coop/.index/aliases.yml` when `index.data: yaml`
- `.coop/.index/aliases.json` when `index.data: json`

Configure format using:

```bash
coop config index.data yaml
coop config index.data json
```

Changing the config rebuilds the alias index in the selected format.

## ID Naming Strategy

COOP IDs are generated from `id.naming` in `.coop/config.yml`.
Default:

```yaml
id:
  naming: "<TYPE>-<USER>-<YYMMDD>-<RAND>"
  seq_padding: 0
```

You can switch to sequential forms:

```bash
coop config id.naming "<TRACK>-<SEQ>"
```

With task `--track food`, IDs become `FOOD-1`, `FOOD-2`, etc.
