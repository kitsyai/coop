import { TaskStatus, load_graph, parseTaskFile, transition, validateStructural, writeTask } from "@kitsy/coop-core";
import type { Command } from "commander";

import { coopDir, findTaskFileById, resolveRepoRoot } from "../utils/repo";

type TransitionTaskOptions = {
  actor?: string;
};

function dependencyStatusMapForTask(
  taskId: string,
  graph: ReturnType<typeof load_graph>,
): Map<string, (typeof TaskStatus)[keyof typeof TaskStatus]> {
  const task = graph.nodes.get(taskId);
  const statuses = new Map<string, (typeof TaskStatus)[keyof typeof TaskStatus]>();
  for (const depId of task?.depends_on ?? []) {
    const depTask = graph.nodes.get(depId);
    if (!depTask) continue;
    statuses.set(depId, depTask.status);
  }
  return statuses;
}

export function registerTransitionCommand(program: Command): void {
  const transitionCommand = program.command("transition").description("Transition COOP entities");

  transitionCommand
    .command("task")
    .description("Transition task status")
    .argument("<id>", "Task ID")
    .argument("<status>", "Target status")
    .option("--actor <actor>", "Actor performing the transition")
    .action((id: string, status: string, options: TransitionTaskOptions) => {
      const target = status.toLowerCase();
      if (!Object.values(TaskStatus).includes(target as (typeof TaskStatus)[keyof typeof TaskStatus])) {
        throw new Error(`Invalid target status '${status}'.`);
      }

      const root = resolveRepoRoot();
      const graph = load_graph(coopDir(root));
      const normalizedId = id.toUpperCase();
      const existing = graph.nodes.get(normalizedId);
      if (!existing) {
        throw new Error(`Task '${normalizedId}' not found.`);
      }

      const filePath = findTaskFileById(root, normalizedId);
      const parsed = parseTaskFile(filePath);
      const result = transition(parsed.task, target as (typeof TaskStatus)[keyof typeof TaskStatus], {
        actor: options.actor,
        dependencyStatuses: dependencyStatusMapForTask(normalizedId, graph),
      });

      if (!result.success) {
        throw new Error(result.error ?? "Transition failed.");
      }

      const structuralIssues = validateStructural(result.task, { filePath });
      if (structuralIssues.length > 0) {
        const errors = structuralIssues.map((issue) => `- ${issue.message}`).join("\n");
        throw new Error(`Updated task is structurally invalid:\n${errors}`);
      }

      writeTask(result.task, {
        body: parsed.body,
        raw: parsed.raw,
        filePath,
      });

      console.log(`Updated ${result.task.id}: ${parsed.task.status} -> ${result.task.status}`);
    });
}
