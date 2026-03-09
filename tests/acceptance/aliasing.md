# Alias Acceptance

## A1. Add and normalize aliases

Commands:

```bash
coop create task "Wire payments"
coop alias <TASK_ID> PAY_UPI FOOD_RECEP-1
```

Expected:

- aliases are stored in task frontmatter under `aliases`
- `PAY_UPI` is normalized to `PAY.UPI`
- `FOOD_RECEP-1` is normalized to `FOOD.RECEP-1`

## A2. Resolve by alias

Commands:

```bash
coop show task PAY_UPI
coop transition task PAY_UPI in_progress
```

Expected:

- both commands resolve alias to the mapped task id
- task status transition succeeds for valid path

## A3. Wildcard list

Command:

```bash
coop list alias PAY*
```

Expected:

- output includes aliases that match `PAY*`
- output includes mapped `ID`, `Type`, and file path

## A4. Alias uniqueness

Commands:

```bash
coop alias <TASK_A> PAY_UPI
coop alias <TASK_B> PAY_UPI
```

Expected:

- second command fails
- error says alias is already mapped

## A5. Configurable index format

Commands:

```bash
coop config index.data yaml
coop alias list
coop config index.data json
coop alias list
```

Expected:

- yaml mode writes `.coop/.index/aliases.yml`
- json mode writes `.coop/.index/aliases.json`
- opposite format file is removed on switch

## A6. Configurable ID naming strategy

Commands:

```bash
coop config id.naming "<TRACK>-<SEQ>"
coop create task "Food one" --track food
coop create task "Food two" --track food
coop create task "Pay one" --track pay
```

Expected:

- task files are created as `FOOD-1.md`, `FOOD-2.md`, `PAY-1.md`
- sequence increments per rendered prefix
