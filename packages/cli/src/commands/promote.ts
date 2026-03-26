import type { Command } from "commander";

import { resolveOptionalEntityArg } from "../utils/command-args";
import { resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { loadTaskEntry, promoteTaskForContext, sharedDefault, writeTaskEntry } from "../utils/work-items";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValueWithSource,
} from "../utils/working-context";

export function registerPromoteCommand(program: Command): void {
  program
    .command("promote")
    .description("Promote a task within the current working context")
    .argument("<id-or-type>", "Task id/alias, or the literal `task` followed by an id")
    .argument("[id]", "Task id when an explicit entity type is provided")
    .option("--track <track>", "Scoped track context")
    .option("--version <version>", "Scoped version context")
    .action((first: string, second: string | undefined, options: { track?: string; version?: string }) => {
      const { entity, id } = resolveOptionalEntityArg(first, second, ["task"], "task");
      if (entity !== "task") {
        throw new Error("Only task promotion is supported.");
      }
      const root = resolveRepoRoot();
      const context = readWorkingContext(root, resolveCoopHome());
      const resolvedTrack = resolveContextValueWithSource(options.track, context.track, sharedDefault(root, "track"));
      const resolvedVersion = resolveContextValueWithSource(options.version, context.version, sharedDefault(root, "version"));
      if (isVerboseRequested()) {
        for (const line of formatResolvedContextMessage({ track: resolvedTrack, version: resolvedVersion })) {
          console.log(line);
        }
      }
      const { filePath, parsed } = loadTaskEntry(root, id);
      const task = promoteTaskForContext(parsed.task, {
        track: resolvedTrack.value,
        version: resolvedVersion.value,
      });
      writeTaskEntry(root, filePath, parsed, task);
      console.log(`Promoted ${task.id}`);
    });
}
