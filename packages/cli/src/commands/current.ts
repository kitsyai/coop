import type { Command } from "commander";

import { resolveCoopHome, resolveRepoRoot, readCoopIdentity, defaultCoopAuthor } from "../utils/repo";
import { readWorkingContext } from "../utils/working-context";
import { loadTasks } from "../utils/repo";
import { formatSelectedTask, selectTopReadyTask } from "../utils/taskflow";

function contextValue(value?: string): string {
  return value?.trim() || "unset";
}

function selectionScope(context: { track?: string; delivery?: string }): string {
  if (context.delivery?.trim()) {
    return `delivery '${context.delivery.trim()}'`;
  }
  if (context.track?.trim()) {
    return `track '${context.track.trim()}'`;
  }
  return "workspace-wide (no working track or delivery set)";
}

function selectionReason(context: { track?: string; delivery?: string }, score: number): string {
  if (context.delivery?.trim()) {
    return `top ready task for delivery '${context.delivery.trim()}' with score ${score.toFixed(1)}`;
  }
  if (context.track?.trim()) {
    return `top ready task for track '${context.track.trim()}' with score ${score.toFixed(1)}`;
  }
  return `top ready task across the workspace with score ${score.toFixed(1)}`;
}

export function registerCurrentCommand(program: Command): void {
  program
    .command("current")
    .description("Show active project, working context, my in-progress tasks, and the next ready task")
    .action(() => {
      const root = resolveRepoRoot();
      const identity = readCoopIdentity(root);
      const context = readWorkingContext(root, resolveCoopHome());
      const actor = defaultCoopAuthor(root);
      const inProgress = loadTasks(root).filter(
        (task) => task.assignee === actor && (task.status === "in_progress" || task.status === "in_review"),
      );

      console.log(`Project: ${identity.name} (${identity.id})`);
      console.log(`Actor: ${actor}`);
      console.log("");
      console.log("Working Context:");
      console.log(`- Track: ${contextValue(context.track)}`);
      console.log(`- Delivery: ${contextValue(context.delivery)}`);
      console.log(`- Version: ${contextValue(context.version)}`);
      if (!context.track?.trim() && !context.delivery?.trim()) {
        console.log("- Hint: use `coop use track <id>` and/or `coop use delivery <id>` to set your working context.");
      }
      console.log("");
      console.log("My Active Tasks:");
      if (inProgress.length === 0) {
        console.log("- none");
      } else {
        for (const task of inProgress) {
          console.log(`- ${task.id} [${task.status}] ${task.title}`);
        }
      }
      console.log("");
      console.log("Next Ready:");
      try {
        const selected = selectTopReadyTask(root, {
          track: context.track,
          delivery: context.delivery,
          version: context.version,
        });
        console.log(`Selection scope: ${selectionScope(context)}`);
        console.log(`Why selected: ${selectionReason(context, selected.entry.score)}`);
        if ((selected.entry.task.track ?? "").trim().toLowerCase() === "unassigned") {
          console.log("Warning: selected task has no assigned track.");
        }
        console.log(formatSelectedTask(selected.entry, selected.selection));
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
      }
    });
}
