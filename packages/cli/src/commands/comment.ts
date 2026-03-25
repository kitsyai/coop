import type { Command } from "commander";

import { defaultCoopAuthor, resolveRepoRoot } from "../utils/repo";
import { appendTaskComment, loadTaskEntry, writeTaskEntry } from "../utils/work-items";

export function registerCommentCommand(program: Command): void {
  const comment = program.command("comment").description("Append a comment to a COOP task");

  comment
    .command("task")
    .argument("<id>", "Task id or alias")
    .requiredOption("--message <text>", "Comment text")
    .option("--author <id>", "Comment author")
    .action((id: string, options: { message: string; author?: string }) => {
      const root = resolveRepoRoot();
      const { filePath, parsed } = loadTaskEntry(root, id);
      const task = appendTaskComment(parsed.task, options.author?.trim() || defaultCoopAuthor(root), options.message.trim());
      writeTaskEntry(filePath, parsed, task);
      console.log(`Commented ${task.id}`);
    });
}
