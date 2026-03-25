import type { Command } from "commander";

import { resolveCoopHome, resolveRepoRoot, readCoopIdentity, defaultCoopAuthor } from "../utils/repo";
import { readWorkingContext } from "../utils/working-context";
import { loadTasks } from "../utils/repo";
import { formatSelectedTask, selectTopReadyTask } from "../utils/taskflow";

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
      console.log(`Track: ${context.track ?? "-"}`);
      console.log(`Delivery: ${context.delivery ?? "-"}`);
      console.log(`Version: ${context.version ?? "-"}`);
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
        console.log(formatSelectedTask(selected.entry, selected.selection));
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
      }
    });
}
