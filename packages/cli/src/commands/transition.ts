import path from "node:path";

import {
  type PluginActionGitHubPr,
  TaskStatus,
  check_permission,
  load_auth_config,
  load_graph,
  parseTaskFile,
  run_plugins_for_event,
  transition,
  validateStructural,
  writeTask,
} from "@kitsy/coop-core";
import type { Command } from "commander";

import { executeGitHubPluginAction } from "../integrations/github";
import { resolveReference } from "../utils/aliases";
import { coopDir, defaultCoopAuthor, readCoopConfig, resolveRepoRoot } from "../utils/repo";

type TransitionTaskOptions = {
  actor?: string;
  user?: string;
  force?: boolean;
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
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(async (id: string, status: string, options: TransitionTaskOptions) => {
      const target = status.toLowerCase();
      if (!Object.values(TaskStatus).includes(target as (typeof TaskStatus)[keyof typeof TaskStatus])) {
        throw new Error(`Invalid target status '${status}'.`);
      }

      const root = resolveRepoRoot();
      const coopPath = coopDir(root);
      const graph = load_graph(coopPath);
      const reference = resolveReference(root, id, "task");
      const existing = graph.nodes.get(reference.id);
      if (!existing) {
        throw new Error(`Task '${reference.id}' not found.`);
      }
      const user = options.user?.trim() || defaultCoopAuthor(root);
      const auth = load_auth_config(readCoopConfig(root).raw);
      const allowed = check_permission(user, "transition_task", {
        config: auth,
        taskOwner: existing.assignee ?? null,
      });
      if (!allowed) {
        if (!options.force) {
          throw new Error(
            `User '${user}' is not permitted to transition task '${reference.id}'. Re-run with --force to override.`,
          );
        }
        console.warn(`[COOP][auth] override: user '${user}' forced transition_task on '${reference.id}'.`);
      }

      const filePath = path.join(root, ...reference.file.split("/"));
      const parsed = parseTaskFile(filePath);
      const result = transition(parsed.task, target as (typeof TaskStatus)[keyof typeof TaskStatus], {
        actor: options.actor ?? user,
        dependencyStatuses: dependencyStatusMapForTask(reference.id, graph),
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
      const event = {
        type: "task.transitioned" as const,
        timestamp: new Date().toISOString(),
        payload: {
          task_id: result.task.id,
          from: parsed.task.status,
          to: result.task.status,
          actor: options.actor ?? user,
        },
      };
      const pluginResults = await run_plugins_for_event(coopPath, event, {
        graph: load_graph(coopPath),
        action_handlers: {
          github_pr: async (plugin, trigger, action) =>
            executeGitHubPluginAction(root, plugin, trigger, action as PluginActionGitHubPr, result.task.id),
        },
      });
      for (const pluginResult of pluginResults) {
        if (!pluginResult.success) {
          console.warn(`[COOP][plugin:${pluginResult.plugin_id}] ${pluginResult.error ?? "trigger execution failed."}`);
        }
      }

      console.log(`Updated ${result.task.id}: ${parsed.task.status} -> ${result.task.status}`);
    });
}
