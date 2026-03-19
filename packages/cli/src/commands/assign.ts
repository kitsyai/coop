import type { Command } from "commander";

import { resolveRepoRoot } from "../utils/repo";
import { assignTaskByReference, type AssignTaskOptions } from "../utils/taskflow";

export function registerAssignCommand(program: Command): void {
  const assign = program.command("assign").description("Assignment commands");

  assign
    .command("task")
    .description("Assign a task to a user from resource profiles")
    .argument("<id>", "Task id or alias")
    .requiredOption("--to <assignee>", "Assignee id")
    .option("--actor <actor>", "Actor performing assignment")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(async (id: string, options: AssignTaskOptions) => {
      const root = resolveRepoRoot();
      const result = await assignTaskByReference(root, id, options);
      if (result.from === result.to) {
        console.log(`Task ${result.task.id} is already assigned to ${result.to}.`);
        return;
      }
      console.log(`Assigned ${result.task.id}: ${result.from ?? "-"} -> ${result.to}`);
    });
}
