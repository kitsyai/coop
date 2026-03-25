import type { Command } from "commander";

import { resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { loadTaskEntry, taskEffectivePriority } from "../utils/work-items";
import { readWorkingContext } from "../utils/working-context";

type PromptFormat = "text" | "markdown" | "json";

function buildPayload(root: string, id: string) {
  const { parsed } = loadTaskEntry(root, id);
  const context = readWorkingContext(root, resolveCoopHome());
  const task = parsed.task;
  return {
    task: {
      id: task.id,
      title: task.title,
      status: task.status,
      type: task.type,
      track: task.track ?? null,
      delivery_tracks: task.delivery_tracks ?? [],
      delivery: task.delivery ?? null,
      priority: task.priority ?? null,
      effective_priority: taskEffectivePriority(task, context.track),
      fix_versions: task.fix_versions ?? [],
      released_in: task.released_in ?? [],
      acceptance: task.acceptance ?? [],
      tests_required: task.tests_required ?? [],
      refs: {
        authority: task.origin?.authority_refs ?? [],
        derived: task.origin?.derived_refs ?? [],
      },
      execution: task.execution ?? null,
    },
    working_context: context,
    body: parsed.body.trim(),
  };
}

function renderMarkdown(payload: ReturnType<typeof buildPayload>): string {
  const lines = [
    `# Task Prompt: ${payload.task.id}`,
    "",
    `- Title: ${payload.task.title}`,
    `- Status: ${payload.task.status}`,
    `- Type: ${payload.task.type}`,
    `- Home track: ${payload.task.track ?? "-"}`,
    `- Delivery tracks: ${payload.task.delivery_tracks.length > 0 ? payload.task.delivery_tracks.join(", ") : "-"}`,
    `- Delivery: ${payload.task.delivery ?? "-"}`,
    `- Effective priority: ${payload.task.effective_priority}`,
    `- Fix versions: ${payload.task.fix_versions.length > 0 ? payload.task.fix_versions.join(", ") : "-"}`,
    `- Released in: ${payload.task.released_in.length > 0 ? payload.task.released_in.join(", ") : "-"}`,
    "",
    "## Acceptance",
    ...(payload.task.acceptance.length > 0 ? payload.task.acceptance.map((entry) => `- ${entry}`) : ["- none"]),
    "",
    "## Tests Required",
    ...(payload.task.tests_required.length > 0 ? payload.task.tests_required.map((entry) => `- ${entry}`) : ["- none"]),
    "",
    "## Refs",
    `- Authority: ${payload.task.refs.authority.length > 0 ? payload.task.refs.authority.join(", ") : "-"}`,
    `- Derived: ${payload.task.refs.derived.length > 0 ? payload.task.refs.derived.join(", ") : "-"}`,
    "",
    "## Working Context",
    `- Track: ${payload.working_context.track ?? "-"}`,
    `- Delivery: ${payload.working_context.delivery ?? "-"}`,
    `- Version: ${payload.working_context.version ?? "-"}`,
    "",
    "## Task Body",
    payload.body || "-",
  ];
  if (payload.task.execution) {
    lines.push("", "## Execution Hints", "```json", JSON.stringify(payload.task.execution, null, 2), "```");
  }
  return `${lines.join("\n")}\n`;
}

export function registerPromptCommand(program: Command): void {
  program
    .command("prompt")
    .description("Generate a manual agent prompt from a task")
    .command("task")
    .argument("<id>", "Task id or alias")
    .option("--format <format>", "text|markdown|json", "text")
    .action((id: string, options: { format?: PromptFormat }) => {
      const root = resolveRepoRoot();
      const payload = buildPayload(root, id);
      const format = options.format ?? "text";
      if (format === "json") {
        console.log(JSON.stringify(payload, null, 2));
        return;
      }
      const markdown = renderMarkdown(payload);
      console.log(markdown);
    });
}
