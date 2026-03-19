import type { Command } from "commander";

import { resolveRepoRoot } from "../utils/repo";
import { transitionTaskByReference, type TransitionTaskOptions } from "../utils/taskflow";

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
      const root = resolveRepoRoot();
      const result = await transitionTaskByReference(root, id, status, options);
      console.log(`Updated ${result.task.id}: ${result.from} -> ${result.to}`);
    });
}
