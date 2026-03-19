type HelpFormat = "text" | "json" | "markdown";

type CommandEntry = {
  usage: string;
  purpose: string;
};

type CommandGroup = {
  name: string;
  description: string;
  commands: CommandEntry[];
};

type AiHelpCatalog = {
  purpose: string;
  selection_rules: string[];
  workspace_rules: string[];
  command_groups: CommandGroup[];
  provider_modes: Array<{ mode: string; values: string[]; notes: string }>;
  execution_model: string[];
};

const catalog: AiHelpCatalog = {
  purpose:
    "COOP is a Git-native planning, backlog, execution, and orchestration CLI. It stores canonical data in .coop/projects/<project.id>/ and should be treated as the source of truth for work selection and lifecycle state.",
  selection_rules: [
    "Use `coop project show` first to confirm the active workspace and project.",
    "Use `coop graph next --delivery <delivery>` or `coop next task` to choose work. Do not reprioritize outside COOP unless the user explicitly overrides it.",
    "Use `coop show task <id>` before implementation to read acceptance, tests_required, dependencies, and origin refs.",
    "Use `coop refine idea` or `coop refine task` when the task lacks planning detail. COOP owns canonical writes; agents should not edit `.coop` files directly.",
  ],
  workspace_rules: [
    "Global and local `coop` both operate on the nearest parent workspace containing `.coop/`.",
    "Single-project workspaces auto-select the only project.",
    "Multi-project workspaces require `--project <id>` or `coop project use <id>`.",
    "Canonical storage is under `.coop/projects/<project.id>/...`.",
  ],
  command_groups: [
    {
      name: "Workspace",
      description: "Initialize and select the active COOP project.",
      commands: [
        { usage: "coop init --yes", purpose: "Initialize a COOP workspace with repo-name defaults." },
        { usage: "coop project list", purpose: "List projects in the current workspace." },
        { usage: "coop project show", purpose: "Show the active project id, name, path, and layout." },
        { usage: "coop project use <id>", purpose: "Switch the active project in a multi-project workspace." },
      ],
    },
    {
      name: "Create",
      description: "Create ideas, tasks, tracks, and deliveries.",
      commands: [
        { usage: "coop create idea \"Subscription page\"", purpose: "Create an idea with a positional title." },
        { usage: "coop create idea --from-file idea-draft.yml", purpose: "Ingest a structured idea draft file." },
        { usage: "cat idea.md | coop create idea --stdin", purpose: "Ingest an idea draft from stdin." },
        { usage: "coop create task \"Implement webhook pipeline\"", purpose: "Create a task with defaults." },
        {
          usage:
            "coop create task --title \"Lock auth contract\" --acceptance \"Contract approved,Client mapping documented\" --tests-required \"Contract fixture test\" --authority-ref docs/webapp-mvp-plan.md#auth",
          purpose: "Create a planning-grade task with acceptance, tests, and origin refs.",
        },
        { usage: "coop create task --from-file task-draft.yml", purpose: "Ingest a structured task draft file." },
        { usage: "cat task.md | coop create task --stdin", purpose: "Ingest a task draft from stdin." },
        { usage: "coop create delivery --name MVP --scope PM-100,PM-101", purpose: "Create a delivery from task scope." },
      ],
    },
    {
      name: "Refine",
      description: "Use AI-backed planning to enrich ideas and tasks.",
      commands: [
        { usage: "coop refine idea IDEA-101", purpose: "Create a refinement draft from an idea." },
        { usage: "coop refine idea IDEA-101 --apply", purpose: "Refine an idea and apply the resulting draft." },
        { usage: "coop refine task PM-101", purpose: "Enrich a task with planning context and execution detail." },
        { usage: "coop refine task PM-101 --input-file docs/plan.md", purpose: "Use an additional planning brief during refinement." },
        { usage: "cat refinement.yml | coop apply draft --stdin", purpose: "Apply a refinement draft streamed from another process." },
      ],
    },
    {
      name: "Select And Start",
      description: "Pick the next ready task and move it into execution.",
      commands: [
        { usage: "coop next task", purpose: "Show the top ready task using the default track or full workspace context." },
        { usage: "coop graph next --delivery MVP", purpose: "Show the ready queue for a delivery with scores and blockers." },
        { usage: "coop pick task --delivery MVP --claim --actor dev1 --user lead-user", purpose: "Select the top ready task, optionally assign it, and move it to in_progress." },
        { usage: "coop start task PM-101 --claim --actor dev1 --user lead-user", purpose: "Start a specific task or the top ready task if no id is provided." },
      ],
    },
    {
      name: "Inspect",
      description: "Read backlog state, task details, and planning output.",
      commands: [
        { usage: "coop list tasks --status todo", purpose: "List tasks with filters." },
        { usage: "coop show task PM-101", purpose: "Show a task with acceptance, tests_required, refs, and runbook sections." },
        { usage: "coop show idea IDEA-101", purpose: "Show an idea." },
        { usage: "coop plan delivery MVP", purpose: "Run delivery feasibility analysis." },
        { usage: "coop plan delivery MVP --monte-carlo --iterations 5000", purpose: "Run probabilistic delivery forecasting." },
        { usage: "coop view velocity", purpose: "Show historical throughput." },
        { usage: "coop view burndown --delivery MVP", purpose: "Show burndown for a delivery." },
      ],
    },
    {
      name: "Execute And Integrate",
      description: "Hand execution to an AI provider or code-agent CLI and expose COOP through MCP/API.",
      commands: [
        { usage: "coop config ai.provider codex_cli", purpose: "Use the installed Codex CLI as the execution/refinement backend." },
        { usage: "coop config ai.provider claude_cli", purpose: "Use the installed Claude CLI as the execution/refinement backend." },
        { usage: "coop config ai.provider gemini_cli", purpose: "Use the installed Gemini CLI as the execution/refinement backend." },
        { usage: "coop run task PM-101 --dry-run", purpose: "Print the execution contract that would be sent to the agent." },
        { usage: "coop run task PM-101", purpose: "Execute a task through the configured AI provider." },
        { usage: "coop serve --port 3847", purpose: "Serve read-only COOP API endpoints for integrations and cross-repo dependencies." },
        { usage: "coop-mcp --repo C:/path/to/repo", purpose: "Expose COOP tools/resources over MCP stdio." },
      ],
    },
  ],
  provider_modes: [
    {
      mode: "API providers",
      values: ["openai", "anthropic", "gemini", "ollama", "mock"],
      notes: "Use direct API keys or local Ollama. Suitable for `refine` and `run task` without external coding CLIs.",
    },
    {
      mode: "CLI code agents",
      values: ["codex_cli", "claude_cli", "gemini_cli"],
      notes: "Use locally installed and authenticated agent CLIs. Suitable when the user has a subscription but not raw API keys.",
    },
  ],
  execution_model: [
    "Agents or services may send drafts through files or stdin, but COOP owns canonical writes.",
    "Use `coop create ... --from-file|--stdin` and `coop apply draft` instead of editing `.coop` task or idea files directly.",
    "Use `coop log --last --verbose` when command execution fails and the concise error points to a stack trace.",
  ],
};

export function getAiHelpCatalog(): AiHelpCatalog {
  return catalog;
}

export function renderAiHelp(format: HelpFormat): string {
  if (format === "json") {
    return `${JSON.stringify(catalog, null, 2)}\n`;
  }

  const lines: string[] = [];
  const heading = format === "markdown" ? "# COOP AI Help" : "COOP AI Help";
  lines.push(heading, "");
  lines.push(catalog.purpose, "");

  const bullet = (value: string): string => (format === "markdown" ? `- ${value}` : `- ${value}`);

  lines.push(format === "markdown" ? "## Selection Rules" : "Selection Rules");
  for (const rule of catalog.selection_rules) {
    lines.push(bullet(rule));
  }
  lines.push("");

  lines.push(format === "markdown" ? "## Workspace Rules" : "Workspace Rules");
  for (const rule of catalog.workspace_rules) {
    lines.push(bullet(rule));
  }
  lines.push("");

  for (const group of catalog.command_groups) {
    lines.push(format === "markdown" ? `## ${group.name}` : group.name);
    lines.push(group.description);
    for (const command of group.commands) {
      lines.push(`${format === "markdown" ? "- " : "- "}\`${command.usage}\`: ${command.purpose}`);
    }
    lines.push("");
  }

  lines.push(format === "markdown" ? "## Provider Modes" : "Provider Modes");
  for (const mode of catalog.provider_modes) {
    lines.push(`${format === "markdown" ? "- " : "- "}${mode.mode}: ${mode.values.join(", ")}`);
    lines.push(`  ${mode.notes}`);
  }
  lines.push("");

  lines.push(format === "markdown" ? "## Execution Model" : "Execution Model");
  for (const item of catalog.execution_model) {
    lines.push(bullet(item));
  }
  lines.push("");

  return `${lines.join("\n")}\n`;
}
