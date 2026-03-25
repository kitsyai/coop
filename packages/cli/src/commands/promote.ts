import type { Command } from "commander";

import { resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { loadTaskEntry, promoteTaskForContext, writeTaskEntry } from "../utils/work-items";
import { readWorkingContext } from "../utils/working-context";

export function registerPromoteCommand(program: Command): void {
  const promote = program.command("promote").description("Promote a task within the current working context");

  promote
    .command("task")
    .argument("<id>", "Task id or alias")
    .option("--track <track>", "Scoped track context")
    .option("--version <version>", "Scoped version context")
    .action((id: string, options: { track?: string; version?: string }) => {
      const root = resolveRepoRoot();
      const context = readWorkingContext(root, resolveCoopHome());
      const { filePath, parsed } = loadTaskEntry(root, id);
      const task = promoteTaskForContext(parsed.task, {
        track: options.track ?? context.track,
        version: options.version ?? context.version,
      });
      writeTaskEntry(filePath, parsed, task);
      console.log(`Promoted ${task.id}`);
    });
}
