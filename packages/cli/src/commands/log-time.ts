import type { Command } from "commander";

import { resolveOptionalEntityArg } from "../utils/command-args";
import { defaultCoopAuthor, resolveRepoRoot } from "../utils/repo";
import { appendTaskTimeLog, loadTaskEntry, writeTaskEntry } from "../utils/work-items";

export function registerLogTimeCommand(program: Command): void {
  program
    .command("log-time")
    .description("Append planned or worked time to a task")
    .argument("<id-or-type>", "Task id/alias, or the literal `task` followed by an id")
    .argument("[id]", "Task id when an explicit entity type is provided")
    .requiredOption("--hours <n>", "Hours to log")
    .requiredOption("--kind <kind>", "planned|worked")
    .option("--note <text>", "Optional note")
    .option("--actor <id>", "Actor for the log entry")
    .action((first: string, second: string | undefined, options: { hours: string; kind: string; note?: string; actor?: string }) => {
      const { entity, id } = resolveOptionalEntityArg(first, second, ["task"], "task");
      if (entity !== "task") {
        throw new Error("Only task time logging is supported.");
      }
      const hours = Number(options.hours);
      if (!Number.isFinite(hours) || hours < 0) {
        throw new Error(`Invalid --hours value '${options.hours}'. Expected a non-negative number.`);
      }
      if (options.kind !== "planned" && options.kind !== "worked") {
        throw new Error(`Invalid --kind value '${options.kind}'. Expected planned|worked.`);
      }
      const root = resolveRepoRoot();
      const { filePath, parsed } = loadTaskEntry(root, id);
      const task = appendTaskTimeLog(
        parsed.task,
        options.actor?.trim() || defaultCoopAuthor(root),
        options.kind,
        hours,
        options.note?.trim() || undefined,
      );
      writeTaskEntry(root, filePath, parsed, task);
      console.log(`Logged ${hours}h ${options.kind} on ${task.id}`);
    });
}
