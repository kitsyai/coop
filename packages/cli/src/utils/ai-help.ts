import path from "node:path";

type HelpFormat = "text" | "json" | "markdown";
type PromptRigour = "strict" | "balanced" | "light";
type HelpTopic = "state-transitions" | "artifacts" | "post-execution" | "selection" | "naming";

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
  allowed_lifecycle_commands: string[];
  lifecycle_requirements: string[];
  unsupported_command_warnings: string[];
  artifact_policy: {
    config_key: string;
    default_dir: string;
    required_for: string[];
    guidance: string[];
  };
  command_groups: CommandGroup[];
  provider_modes: Array<{ mode: string; values: string[]; notes: string }>;
  execution_model: string[];
  post_execution_rules: string[];
};

const catalog: AiHelpCatalog = {
  purpose:
    "COOP is a Git-native planning, backlog, execution, and orchestration CLI. It stores canonical data in .coop/projects/<project.id>/ and should be treated as the source of truth for work selection and lifecycle state.",
  selection_rules: [
    "Use `coop project show` first to confirm the active workspace and project.",
    "Use `coop use show` to inspect the current user-local working defaults for track, delivery, and version.",
    "When a command accepts an entity reference, the entity noun is optional: `coop show PM-100` and `coop show task PM-100` are equivalent. Keep the explicit noun only when it clarifies intent or when no shorthand exists yet.",
    "Before assigning `track` or `delivery` values to tasks, inspect or create named entities with `coop list tracks`, `coop list deliveries`, `coop create track`, and `coop create delivery`.",
    "Track and delivery references accept exact ids, stable short ids, and unique case-insensitive names.",
    "Use `coop graph next --delivery <delivery>` or `coop next` to choose work. Do not reprioritize outside COOP unless the user explicitly overrides it.",
    "Commands resolve selection scope from: explicit CLI arg, then `coop use` working context, then shared project defaults.",
    "Use `coop list tasks --all` to ignore current `coop use` task-scope defaults temporarily while browsing the full backlog.",
    "Use `--track` for the workstream lens (home track or delivery_tracks). Use `--delivery` for release/scope membership.",
    "Use `coop show <id>` or `coop show task <id>` before implementation to read acceptance, tests_required, dependencies, origin refs, and task metadata.",
    "Use `coop refine idea` or `coop refine task` when the task lacks planning detail. COOP owns canonical writes; agents should not edit `.coop` files directly.",
  ],
  workspace_rules: [
    "Global and local `coop` both operate on the nearest parent workspace containing `.coop/`.",
    "Single-project workspaces auto-select the only project.",
    "Multi-project workspaces require `--project <id>` or `coop project use <id>`.",
    "Canonical storage is under `.coop/projects/<project.id>/...`.",
  ],
  allowed_lifecycle_commands: [
    "coop start <id>",
    "coop start task <id>",
    "coop review <id>",
    "coop review task <id>",
    "coop complete <id>",
    "coop complete task <id>",
    "coop block <id>",
    "coop block task <id>",
    "coop unblock <id>",
    "coop unblock task <id>",
    "coop cancel <id>",
    "coop cancel task <id>",
    "coop reopen <id>",
    "coop reopen task <id>",
    "coop transition task <id> <status>",
  ],
  lifecycle_requirements: [
    "`coop start <id>` and `coop start task <id>` move a ready task into `in_progress`.",
    "`coop start <id>` can also resume a blocked task directly into `in_progress` when `blocked -> in_progress` is allowed; that is a direct transition, not an auto-hop.",
    "`coop review <id>` / `coop review task <id>` require the task to already be `in_progress` and move it to `in_review`.",
    "`coop complete <id>` / `coop complete task <id>` requires the task to already be `in_review` and moves it to `done`.",
    "`coop block <id>`, `coop unblock <id>`, `coop cancel <id>`, and `coop reopen <id>` target universal recovery states by default.",
    "`coop unblock <id>` always means `blocked -> todo`; it does not restore a previous status.",
    "Actual multi-step recovery auto-hops write a transition audit record; ordinary direct transitions do not.",
    "Task status transitions can be customized per workspace through `coop workflow transitions ...` or `workflow.task_transitions` in COOP config.",
    "Do not call `coop complete task <id>` directly from `in_progress` unless COOP explicitly adds that transition later.",
    "Commands without an entity reference, such as `coop next`, remain task-first workflow surfaces rather than generic entity actions.",
  ],
  unsupported_command_warnings: [
    "Do not invent COOP commands such as `coop complete` when they are not present in `help-ai` output.",
    "If a desired lifecycle action is not represented by an allowed command, state that explicitly instead of paraphrasing.",
    "Quote exact COOP command names from `coop help-ai --format json` before proposing them.",
  ],
  artifact_policy: {
    config_key: "artifacts.dir",
    default_dir: "docs",
    required_for: ["contract reviews", "spike findings", "audit notes", "planning artifacts"],
    guidance: [
      "Write agent-produced artifacts under the configured artifact directory.",
      "If `artifacts.dir` is unset, use `docs`.",
      "Do not invent ad hoc artifact paths outside the configured directory unless the user explicitly asks for a different location.",
    ],
  },
  command_groups: [
    {
      name: "Workspace",
      description: "Initialize and select the active COOP project.",
      commands: [
        { usage: "coop init --yes", purpose: "Initialize a COOP workspace with repo-name defaults." },
        { usage: "coop init --naming <TYPE>-<TITLE16>-<SEQ>", purpose: "Initialize a workspace with an explicit ID naming template." },
        { usage: "coop project list", purpose: "List projects in the current workspace." },
        { usage: "coop project show", purpose: "Show the active project id, name, path, and layout." },
        { usage: "coop project use <id>", purpose: "Switch the active project in a multi-project workspace." },
        { usage: "coop use show", purpose: "Show the user-local working defaults for track, delivery, and version." },
        { usage: "coop use track <id>", purpose: "Set the default working track for commands that can infer scope." },
        { usage: "coop use delivery <id>", purpose: "Set the default working delivery for commands that need delivery scope." },
        { usage: "coop use version <id>", purpose: "Set the default working version for promotion and prompt generation." },
        { usage: "coop use reset", purpose: "Clear the user-local working track, delivery, and version defaults." },
        { usage: "coop list tracks", purpose: "List valid named tracks before assigning or updating task track values." },
        { usage: "coop list deliveries", purpose: "List valid named deliveries before assigning or updating task delivery values." },
        { usage: "coop current", purpose: "Show the active project, working context, my active tasks, and the next ready task." },
        { usage: "coop naming", purpose: "Explain the effective per-entity naming rules, custom tokens, and examples." },
        { usage: "coop naming preview \"Natural-language COOP command recommender\" --entity task", purpose: "Preview the generated ID before creating an item." },
        { usage: "coop naming set task <TYPE>-<TITLE8>-<SEQ>", purpose: "Set one entity's naming template without editing config by hand; `TITLE##` supports arbitrary 1-2 digit caps." },
        { usage: "coop naming reset task", purpose: "Reset one entity's naming template back to the default." },
        { usage: "coop naming token create proj", purpose: "Create a custom naming token." },
        { usage: "coop naming token remove proj", purpose: "Delete a custom naming token." },
        { usage: "coop naming token value add proj UX", purpose: "Register an allowed value for a naming token." },
        { usage: "coop naming token value remove proj UX", purpose: "Remove an allowed value from a naming token." },
        { usage: "coop naming token default set proj UX", purpose: "Set a default value for a custom naming token so create/preview can omit the CLI flag." },
        { usage: "coop naming token default clear proj", purpose: "Clear a default custom-token value." },
        { usage: "coop config workflow.task-transitions.in_review done,todo,blocked", purpose: "Customize allowed task transitions for one source status." },
        { usage: "coop workflow transitions show", purpose: "Show the effective task transition map for the workspace." },
        { usage: "coop workflow transitions add blocked in_progress", purpose: "Add a task transition edge without editing config by hand." },
        { usage: "coop workflow transitions reset --all", purpose: "Reset all transition overrides back to the built-in defaults." },
      ],
    },
    {
      name: "Create",
      description: "Create ideas, tasks, tracks, and deliveries.",
      commands: [
        { usage: "coop create idea \"Subscription page\"", purpose: "Create an idea with a positional title." },
        { usage: "coop create idea --from-file idea-draft.yml", purpose: "Ingest a structured idea draft file; COOP keeps only recognized fields, synthesizes canonical metadata, and warns on ignored fields." },
        { usage: "cat idea.md | coop create idea --stdin", purpose: "Ingest an idea draft from stdin with the same schema-filtered behavior." },
        { usage: "coop create task \"Implement webhook pipeline\"", purpose: "Create a task with defaults." },
        { usage: "coop create task \"UX: Auth user journey\" --id UX-AUTH-1", purpose: "Create a task with an explicit primary ID." },
        { usage: "coop create task \"UX: Auth user journey\" --proj UX --feat AUTH", purpose: "Create a task using configured naming tokens." },
        { usage: "coop create task --title \"Lock auth contract\" --track MVP --delivery MVP", purpose: "Create a task directly inside a track and delivery scope." },
        { usage: "coop create track MVP", purpose: "Create a named track with slug-style default ID." },
        {
          usage:
            "coop create task --title \"Lock auth contract\" --acceptance \"Contract approved, client mapping documented\" --acceptance \"Rollback path documented\" --tests-required \"Contract fixture test\" --authority-ref docs/webapp-mvp-plan.md#auth",
          purpose: "Create a planning-grade task with repeatable free-text acceptance/tests fields and origin refs.",
        },
        { usage: "coop create task --from-file task-draft.yml", purpose: "Ingest a structured task draft file; COOP keeps only recognized fields, synthesizes canonical metadata, and warns on ignored fields." },
        { usage: "cat task.md | coop create task --stdin", purpose: "Ingest a task draft from stdin with the same schema-filtered behavior." },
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
        { usage: "cat refinement.yml | coop apply draft --stdin", purpose: "Apply a refinement draft streamed from another process; unknown draft fields are ignored with warnings." },
      ],
    },
    {
      name: "Select And Start",
      description: "Pick the next ready task and move it into execution.",
      commands: [
        { usage: "coop next", purpose: "Show the top ready task using the default track or full workspace context." },
        { usage: "coop graph next --delivery MVP", purpose: "Show the ready queue for a delivery with scores and blockers." },
        { usage: "coop pick PM-101 --promote --claim --actor dev1 --user lead-user", purpose: "Select a specific task, optionally promote it in the current context, assign it, and move it to in_progress." },
        { usage: "coop pick --delivery MVP --claim --actor dev1 --user lead-user", purpose: "Select the top ready task, optionally assign it, and move it to in_progress." },
        { usage: "coop start PM-101 --promote --claim --actor dev1 --user lead-user", purpose: "Start a specific task or the top ready task if no id is provided." },
        { usage: "coop promote task PM-101", purpose: "Promote a task using the current working track/version context; the promoted task moves to the top of that selection lens." },
        { usage: "coop review PM-101", purpose: "Move an in-progress task into in_review using a DX-friendly verb." },
        { usage: "coop complete PM-101", purpose: "Move a task in review into done using a DX-friendly verb." },
        { usage: "coop block PM-101", purpose: "Mark a task as blocked." },
        { usage: "coop unblock PM-101", purpose: "Move a blocked task back to todo." },
        { usage: "coop cancel PM-101", purpose: "Cancel a task." },
        { usage: "coop reopen PM-101", purpose: "Move a canceled task back to todo." },
        { usage: "coop workflow transitions show blocked", purpose: "Inspect the currently effective allowed targets for a source status." },
      ],
    },
    {
      name: "Inspect",
      description: "Read backlog state, task details, and planning output.",
      commands: [
        { usage: "coop list tasks --status todo", purpose: "List tasks with filters." },
        { usage: "coop list tasks --completed", purpose: "List done tasks with a convenience flag instead of `--status done`." },
        { usage: "coop list tasks --all", purpose: "List tasks across all tracks/deliveries/versions without applying current `coop use` defaults." },
        { usage: "coop list tracks", purpose: "List valid named tracks." },
        { usage: "coop list deliveries", purpose: "List valid named deliveries." },
        { usage: "coop list tasks --track MVP --delivery MVP --ready --columns id,title,p,assignee,score", purpose: "List ready tasks with lean columns and score visible." },
        { usage: "coop list tasks --mine", purpose: "List tasks assigned to the current default COOP author." },
        { usage: "coop search \"auth and login form\"", purpose: "Run deterministic non-AI search across tasks, ideas, and deliveries." },
        { usage: "coop search \"auth\" --open", purpose: "Require a single match and print the resolved summary row." },
        { usage: "coop show PM-101", purpose: "Resolve a task, idea, or delivery by reference without an extra entity noun." },
        { usage: "coop show PM-101 --compact", purpose: "Show a smaller summary view for a large task." },
        { usage: "coop show task PM-101", purpose: "Show a task with acceptance, tests_required, refs, and runbook sections." },
        { usage: "coop show idea IDEA-101", purpose: "Show an idea." },
        { usage: "coop deps PM-101", purpose: "Show task dependencies and reverse dependencies with status and title." },
        { usage: "coop prompt PM-101 --format markdown", purpose: "Generate a manual handoff prompt from a task and current working context." },
        { usage: "coop update PM-101 --track MVP --delivery MVP", purpose: "Update a task's home track or primary delivery without editing `.coop` files directly." },
        { usage: "coop update PM-101 --add-delivery-track MVP --priority-in MVP:p0", purpose: "Add a contributing track lens and scoped priority override." },
        { usage: "coop update PM-101 --priority p1 --add-fix-version v2", purpose: "Update task metadata without editing `.coop` files directly." },
        { usage: "coop update PM-101 --acceptance-set \"Contract approved, client mapping documented\" --acceptance-set \"Rollback path documented\"", purpose: "Replace the full acceptance list with repeatable free-text entries; useful when an older task was created with the wrong parsing." },
        { usage: "coop update PM-101 --tests-set \"Contract fixture test\" --tests-set \"Integration smoke\"", purpose: "Replace the full tests_required list with repeatable entries." },
        { usage: "coop update PM-101 --authority-ref-set docs/spec.md#auth --derived-ref-set docs/plan.md#scope", purpose: "Replace the full origin reference lists without editing task files directly." },
        { usage: "coop update PM-101 --deps-set PM-201 --deps-set PM-202 --delivery-tracks-set MVP", purpose: "Replace identifier-based list fields such as depends_on and delivery_tracks." },
        { usage: "coop update IDEA-101 --linked-tasks-set PM-101 --linked-tasks-set PM-102", purpose: "Replace the full linked_tasks list on an idea." },
        { usage: "coop rename PM-101 APPS-TRUTH-TABLE", purpose: "Add a stable human-facing alias without changing the canonical id or breaking existing references." },
        { usage: "coop comment PM-101 --message \"Needs API review\"", purpose: "Append a comment to a task." },
        { usage: "coop log-time PM-101 --hours 2 --kind worked --note \"pairing\"", purpose: "Append a planned or worked time log to a task." },
        { usage: "coop alias remove PM-101 PAY.UPI", purpose: "Remove an alias from a task or idea." },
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
        { usage: "coop help-ai --selection --format markdown", purpose: "Show the focused rules for deterministic task selection and workspace resolution." },
        { usage: "coop help-ai --state-transitions --format json", purpose: "Show exact lifecycle commands, prerequisites, and warnings against invented transitions." },
        { usage: "coop help-ai --artifacts --format markdown", purpose: "Show where contract-review, audit, and planning artifacts must be written." },
        { usage: "coop help-ai --post-execution --format markdown", purpose: "Show what an agent must do after finishing the selected task." },
        { usage: "coop help-ai --naming --format markdown", purpose: "Show naming guidance when IDs and naming templates matter." },
        { usage: "coop help-ai --initial-prompt --strict --repo C:/path/to/repo --delivery MVP --command coop.cmd", purpose: "Generate a strict agent bootstrap prompt for a repository and delivery." },
        { usage: "coop help-ai --initial-prompt --rigour balanced --repo C:/path/to/repo --delivery MVP --command coop.cmd", purpose: "Generate the recommended balanced agent bootstrap prompt for day-to-day implementation work." },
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
    "Draft files are input bundles, not raw frontmatter passthrough. COOP keeps only recognized fields, fills canonical metadata itself, and warns when it ignores unknown fields.",
    "For task creation, repeat `--acceptance`, `--tests-required`, `--authority-ref`, and `--derived-ref` to append multiple entries. Commas inside one value are preserved.",
    "Use `coop update`, `coop comment`, and `coop log-time` for task mutations instead of manually editing task files.",
    "When a mutable list field needs correction, prefer the `--...-set` variants on `coop update` over manual file edits. This applies to acceptance, tests_required, authority_refs, derived_refs, depends_on, delivery_tracks, tags, fix_versions, released_in, and idea linked_tasks.",
    "Use `coop log --last --verbose` when command execution fails and the concise error points to a stack trace.",
    "If a workflow depends on stable human-readable IDs, inspect `coop naming` or `coop config id.naming` before creating items.",
  ],
  post_execution_rules: [
    "After completing the currently selected task, stop and wait instead of automatically selecting the next task.",
    "Do not auto-start a second task in the same run unless the user explicitly asks you to continue.",
    "If you changed task state in COOP, report the exact command used and the resulting new state before doing anything else.",
  ],
};

export function getAiHelpCatalog(): AiHelpCatalog {
  return catalog;
}

type InitialPromptOptions = {
  repoPath?: string;
  delivery?: string;
  track?: string;
  commandName?: string;
  rigour?: PromptRigour;
  artifactsDir?: string;
};

function renderTopicPayload(topic: HelpTopic): Record<string, unknown> {
  if (topic === "state-transitions") {
    return {
      topic,
      allowed_lifecycle_commands: catalog.allowed_lifecycle_commands,
      lifecycle_requirements: catalog.lifecycle_requirements,
      warnings: catalog.unsupported_command_warnings,
    };
  }
  if (topic === "artifacts") {
    return {
      topic,
      artifact_policy: catalog.artifact_policy,
    };
  }
  if (topic === "post-execution") {
    return {
      topic,
      post_execution_rules: catalog.post_execution_rules,
    };
  }
  if (topic === "selection") {
    return {
      topic,
      selection_rules: catalog.selection_rules,
      workspace_rules: catalog.workspace_rules,
    };
  }
  return {
    topic,
    naming_guidance: [
      "Use `coop naming` to inspect per-entity templates, custom tokens, and examples.",
      "Use `coop naming preview \"<title>\" --entity <entity>` before creating a new item if predictable IDs matter.",
      "Use `coop naming set <entity> <template>` to update one entity's naming rule.",
      "Built-in title tokens support `TITLE##` with a 1-2 digit cap, such as `TITLE18`, `TITLE12`, `TITLE8`, `TITLE08`, `TITLE4`, or `TITLE02`.",
      "Use `coop naming reset <entity>` to revert one entity back to the default naming template.",
      "Use `coop naming token create <token>`, `coop naming token remove <token>`, and `coop naming token value add|remove <token> <value>` before passing custom token flags like `--proj UX`.",
    ],
  };
}

export function renderAiHelpTopic(format: HelpFormat, topic: HelpTopic): string {
  const payload = renderTopicPayload(topic);
  if (format === "json") {
    return `${JSON.stringify(payload, null, 2)}\n`;
  }

  const lines: string[] = [];
  const bullet = (value: string): string => `- ${value}`;
  const title = topic
    .split("-")
    .map((part) => part.slice(0, 1).toUpperCase() + part.slice(1))
    .join(" ");
  lines.push(format === "markdown" ? `# COOP AI Help: ${title}` : `COOP AI Help: ${title}`, "");

  if (topic === "state-transitions") {
    lines.push(format === "markdown" ? "## Allowed Lifecycle Commands" : "Allowed Lifecycle Commands");
    for (const item of catalog.allowed_lifecycle_commands) {
      lines.push(bullet(`\`${item}\``));
    }
    lines.push("");
    lines.push(format === "markdown" ? "## Lifecycle Requirements" : "Lifecycle Requirements");
    for (const item of catalog.lifecycle_requirements) {
      lines.push(bullet(item));
    }
    lines.push("");
    lines.push(format === "markdown" ? "## Warnings" : "Warnings");
    for (const item of catalog.unsupported_command_warnings) {
      lines.push(bullet(item));
    }
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  if (topic === "artifacts") {
    lines.push(bullet(`Config key: \`${catalog.artifact_policy.config_key}\``));
    lines.push(bullet(`Default dir: \`${catalog.artifact_policy.default_dir}\``));
    lines.push(bullet(`Required for: ${catalog.artifact_policy.required_for.join(", ")}`));
    for (const item of catalog.artifact_policy.guidance) {
      lines.push(bullet(item));
    }
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  if (topic === "post-execution") {
    for (const item of catalog.post_execution_rules) {
      lines.push(bullet(item));
    }
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  if (topic === "selection") {
    lines.push(format === "markdown" ? "## Selection Rules" : "Selection Rules");
    for (const item of catalog.selection_rules) {
      lines.push(bullet(item));
    }
    lines.push("");
    lines.push(format === "markdown" ? "## Workspace Rules" : "Workspace Rules");
    for (const item of catalog.workspace_rules) {
      lines.push(bullet(item));
    }
    lines.push("");
    return `${lines.join("\n")}\n`;
  }

  for (const item of renderTopicPayload("naming").naming_guidance as string[]) {
    lines.push(bullet(item));
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}

function normalizeRepoPath(repoPath?: string): string {
  return repoPath ? path.resolve(repoPath) : process.cwd();
}

function formatSelectionCommand(commandName: string, delivery?: string, track?: string): string {
  if (delivery) {
    return `${commandName} graph next --delivery ${delivery}`;
  }
  if (track) {
    return `${commandName} next --track ${track}`;
  }
  return `${commandName} next`;
}

function renderInitialPrompt(options: InitialPromptOptions = {}): string {
  const rigour = options.rigour ?? "balanced";
  const repoPath = normalizeRepoPath(options.repoPath);
  const commandName = options.commandName?.trim() || "coop";
  const artifactsDir = options.artifactsDir?.trim() || "docs";
  const selectionCommand = formatSelectionCommand(commandName, options.delivery, options.track);
  const planningCommand = options.delivery
    ? `${commandName} plan delivery ${options.delivery}`
    : `${commandName} status`;
  const scopeLine = options.delivery
    ? `- Active delivery: ${options.delivery}`
    : options.track
      ? `- Active track: ${options.track}`
      : "- Work scope: use the workspace default track or delivery context from COOP";

  const lines: string[] = [
    `You are working in:`,
    repoPath,
    "",
    "COOP is the source of truth for backlog, planning, and execution in this repository.",
    "",
    "Before doing anything else:",
    `1. Run \`${commandName} help-ai --format markdown\``,
    `2. Run \`${commandName} project show\``,
    `3. Run \`${selectionCommand}\``,
    `4. Run \`${planningCommand}\``,
    "",
    "Context:",
    scopeLine,
    `- Artifact directory: ${artifactsDir}`,
    "",
    "Rules:",
    "- Learn COOP capabilities from `coop help-ai` before proposing commands.",
    `- If you are unsure how to pick work, run \`${commandName} help-ai --selection --format markdown\`.`,
    `- If you are unsure about lifecycle changes, run \`${commandName} help-ai --state-transitions --format markdown\`.`,
    `- If you are unsure where artifacts should go, run \`${commandName} help-ai --artifacts --format markdown\`.`,
    `- If you are unsure whether to continue after a task, run \`${commandName} help-ai --post-execution --format markdown\`.`,
    `- Use \`${commandName} use show\` to inspect current working track, delivery, and version defaults before selecting work.`,
    "- Use only commands that actually exist in COOP. Do not invent command names.",
    "- Do not reprioritize work outside COOP unless the user explicitly overrides it.",
    "- Select only the first ready task from the COOP readiness output.",
    "- Inspect the selected task with `coop show <id>` before implementation.",
    "- Do not create, edit, move, or normalize files directly inside `.coop/`; use COOP commands, MCP, or API surfaces so COOP remains the canonical writer.",
    "- Respect lifecycle prerequisites: use `coop review task <id>` before `coop complete task <id>`; do not complete directly from `in_progress`.",
    "- Use `coop promote <id>` or `coop pick/start --promote` when the selected task must be escalated inside the active track/version context.",
    "- Use `coop update <id>`, `coop comment <id>`, and `coop log-time <id>` for task metadata changes; do not hand-edit task frontmatter.",
    `- Write any contract-review, audit, or planning artifact under \`${artifactsDir}\` unless the user explicitly chooses another location.`,
  ];

  if (rigour === "strict") {
    lines.push(
      "- Before mentioning a COOP command, verify the exact command name from `coop help-ai --format json`.",
      "- If a needed workflow is not supported by an exact COOP command, say that explicitly instead of inventing one.",
      "- Do not switch to another task unless COOP state changes or the user explicitly redirects you.",
      "- After executing or completing the selected task, stop and wait for user confirmation before picking another task.",
    );
  } else if (rigour === "balanced") {
    lines.push(
      "- Prefer exact COOP commands from `coop help-ai --format json` when describing next actions.",
      "- If COOP lacks a named command for a desired action, state the limitation plainly.",
      "- After finishing the selected task, report the resulting COOP state before proposing follow-up work.",
    );
  } else {
    lines.push("- Keep COOP as the authority for task selection and lifecycle state.");
  }

  lines.push(
    "",
    "Output format:",
    "- Active project",
    "- Selected task",
    "- Why selected",
    "- Task acceptance/tests/refs summary",
    "- Immediate implementation steps",
    "",
    "Do not start code changes until you have reported the selected task and plan."
  );

  return `${lines.join("\n")}\n`;
}

export function renderAiHelp(format: HelpFormat): string {
  if (format === "json") {
    return `${JSON.stringify(catalog, null, 2)}\n`;
  }

  const lines: string[] = [];
  const heading = format === "markdown" ? "# COOP AI Help" : "COOP AI Help";
  lines.push(heading, "");
  lines.push(catalog.purpose, "");
  lines.push("Fast agent handoff:");
  lines.push("- `coop help-ai --initial-prompt --strict --repo C:/path/to/repo --delivery MVP --command coop.cmd`");
  lines.push("");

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

  lines.push(format === "markdown" ? "## Allowed Lifecycle Commands" : "Allowed Lifecycle Commands");
  for (const item of catalog.allowed_lifecycle_commands) {
    lines.push(bullet(`\`${item}\``));
  }
  lines.push("");

  lines.push(format === "markdown" ? "## Lifecycle Requirements" : "Lifecycle Requirements");
  for (const item of catalog.lifecycle_requirements) {
    lines.push(bullet(item));
  }
  lines.push("");

  lines.push(format === "markdown" ? "## Unsupported / Invented Command Warnings" : "Unsupported / Invented Command Warnings");
  for (const item of catalog.unsupported_command_warnings) {
    lines.push(bullet(item));
  }
  lines.push("");

  lines.push(format === "markdown" ? "## Artifact Policy" : "Artifact Policy");
  lines.push(`${format === "markdown" ? "- " : "- "}Config key: \`${catalog.artifact_policy.config_key}\``);
  lines.push(`${format === "markdown" ? "- " : "- "}Default dir: \`${catalog.artifact_policy.default_dir}\``);
  lines.push(`${format === "markdown" ? "- " : "- "}Required for: ${catalog.artifact_policy.required_for.join(", ")}`);
  for (const item of catalog.artifact_policy.guidance) {
    lines.push(bullet(item));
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

  lines.push(format === "markdown" ? "## Post-Execution Rules" : "Post-Execution Rules");
  for (const item of catalog.post_execution_rules) {
    lines.push(bullet(item));
  }
  lines.push("");

  return `${lines.join("\n")}\n`;
}

export function renderAiInitialPrompt(options: InitialPromptOptions = {}): string {
  return renderInitialPrompt(options);
}
