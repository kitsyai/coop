export function renderBasicHelp(): string {
  return [
    "COOP Basics",
    "",
    "Day-to-day commands:",
    "- `coop current`: show working context, active work, and the next ready task",
    "- `coop use track <id>` / `coop use delivery <id>` / `coop use reset`: manage working scope defaults",
    "- `coop list tracks` / `coop list deliveries`: inspect valid named values before assigning them",
    "- `coop naming`: inspect per-entity ID rules and naming tokens",
    "- `coop naming preview \"Title\" --entity task`: preview the generated ID before creating an item; templates support `TITLE##` like `TITLE18`, `TITLE8`, or `TITLE08`",
    "- `coop naming reset task`: reset one entity's naming template to the default",
    "- `coop next task` or `coop pick task`: choose work from COOP",
    "- `coop show <id>`: inspect a task, idea, or delivery",
    "- `coop list tasks --track <id>`: browse scoped work",
    "- `coop update <id> --track <id> --delivery <id>`: update task metadata",
    "- `coop comment <id> --message \"...\"`: append a task comment",
    "- `coop log-time <id> --hours 2 --kind worked`: append time spent",
    "- `coop alias remove <id> <alias>`: remove a shorthand alias from a task or idea",
    "- `coop review task <id>` / `coop complete task <id>`: move work through lifecycle",
    "- `coop help-ai --initial-prompt --strict --repo C:/path/to/repo --delivery MVP --command coop.cmd`: hand off COOP context to an agent",
    "",
    "Use `coop <command> --help` for detailed flags.",
  ].join("\n");
}
