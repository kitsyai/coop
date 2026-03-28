import path from "node:path";

import { parseTaskFile } from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveReference } from "../utils/aliases";
import { resolveRepoRoot } from "../utils/repo";
import {
  formatSelectedTask,
  lifecycleTransitionTaskByReference,
  transitionTaskByReference,
  type TransitionTaskOptions,
} from "../utils/taskflow";

type LifecycleVerb = {
  name: string;
  description: string;
  targetStatus: "in_review" | "done" | "blocked" | "todo" | "canceled";
};

const lifecycleVerbs: LifecycleVerb[] = [
  {
    name: "review",
    description: "Move a task into review",
    targetStatus: "in_review",
  },
  {
    name: "complete",
    description: "Complete a task",
    targetStatus: "done",
  },
  {
    name: "block",
    description: "Mark a task as blocked",
    targetStatus: "blocked",
  },
  {
    name: "unblock",
    description: "Move a blocked task back to todo",
    targetStatus: "todo",
  },
  {
    name: "reopen",
    description: "Move a task back to todo",
    targetStatus: "todo",
  },
  {
    name: "cancel",
    description: "Cancel a task",
    targetStatus: "canceled",
  },
];

function currentTaskSelection(root: string, id: string): string {
  const reference = resolveReference(root, id, "task");
  const filePath = path.join(root, ...reference.file.split("/"));
  const parsed = parseTaskFile(filePath);
  return formatSelectedTask(
    {
      task: parsed.task,
      score: 0,
      readiness:
        parsed.task.status === "blocked"
          ? "blocked"
          : parsed.task.status === "in_review"
            ? "waiting_review"
            : parsed.task.status === "done" || parsed.task.status === "canceled"
              ? "done"
              : parsed.task.status === "in_progress"
                ? "in_progress"
                : "ready",
      fits_capacity: true,
      fits_wip: true,
    },
    {},
  );
}

export function registerLifecycleCommands(program: Command): void {
  for (const verb of lifecycleVerbs) {
    const runTransition = async (id: string, options: TransitionTaskOptions) => {
        const root = resolveRepoRoot();
        console.log(currentTaskSelection(root, id));
        const result =
          verb.name === "block" || verb.name === "unblock" || verb.name === "reopen" || verb.name === "cancel"
            ? await lifecycleTransitionTaskByReference(root, id, verb.name, verb.targetStatus, options)
            : await transitionTaskByReference(root, id, verb.targetStatus, options);
        console.log(`Updated ${result.task.id}: ${result.from} -> ${result.to}`);
        const maybePath = "path" in result ? result.path : undefined;
        if (Array.isArray(maybePath) && maybePath.length > 2) {
          console.log(`Auto-hop path: ${maybePath.join(" -> ")}`);
        }
        const maybeAuditPath = "auditPath" in result ? result.auditPath : undefined;
        if (typeof maybeAuditPath === "string" && maybeAuditPath.length > 0) {
          console.log(`Transition audit: ${maybeAuditPath}`);
        }
      };

    const command = program
      .command(verb.name)
      .description(verb.description)
      .argument("<id>", "Task ID or alias")
      .option("--actor <actor>", "Actor performing the transition")
      .option("--user <user>", "Current user for advisory authorization checks")
      .option("--force", "Override advisory authorization checks")
      .action(runTransition);

    command
      .command("task")
      .description(`${verb.description} by task id or alias`)
      .argument("<id>", "Task ID or alias")
      .option("--actor <actor>", "Actor performing the transition")
      .option("--user <user>", "Current user for advisory authorization checks")
      .option("--force", "Override advisory authorization checks")
      .action(runTransition);
  }
}
