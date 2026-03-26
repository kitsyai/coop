import type { Command } from "commander";

import { resolveOptionalEntityArg } from "../utils/command-args";
import { defaultCoopAuthor, resolveRepoRoot } from "../utils/repo";
import { appendTaskComment, loadTaskEntry, writeTaskEntry } from "../utils/work-items";

export function registerCommentCommand(program: Command): void {
  program
    .command("comment")
    .description("Append a comment to a COOP task")
    .argument("<id-or-type>", "Task id/alias, or the literal `task` followed by an id")
    .argument("[id]", "Task id when an explicit entity type is provided")
    .requiredOption("--message <text>", "Comment text")
    .option("--author <id>", "Comment author")
    .action((first: string, second: string | undefined, options: { message: string; author?: string }) => {
      const { entity, id } = resolveOptionalEntityArg(first, second, ["task"], "task");
      if (entity !== "task") {
        throw new Error("Only task comments are supported.");
      }
      const root = resolveRepoRoot();
      const { filePath, parsed } = loadTaskEntry(root, id);
      const task = appendTaskComment(parsed.task, options.author?.trim() || defaultCoopAuthor(root), options.message.trim());
      writeTaskEntry(root, filePath, parsed, task);
      console.log(`Commented ${task.id}`);
    });
}
