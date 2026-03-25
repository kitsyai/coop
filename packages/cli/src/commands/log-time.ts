import type { Command } from "commander";

import { defaultCoopAuthor, resolveRepoRoot } from "../utils/repo";
import { appendTaskTimeLog, loadTaskEntry, writeTaskEntry } from "../utils/work-items";

export function registerLogTimeCommand(program: Command): void {
  const logTime = program.command("log-time").description("Append planned or worked time to a task");

  logTime
    .command("task")
    .argument("<id>", "Task id or alias")
    .requiredOption("--hours <n>", "Hours to log")
    .requiredOption("--kind <kind>", "planned|worked")
    .option("--note <text>", "Optional note")
    .option("--actor <id>", "Actor for the log entry")
    .action((id: string, options: { hours: string; kind: string; note?: string; actor?: string }) => {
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
      writeTaskEntry(filePath, parsed, task);
      console.log(`Logged ${hours}h ${options.kind} on ${task.id}`);
    });
}
