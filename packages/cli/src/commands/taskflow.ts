import path from "node:path";

import type { ExecutorType } from "@kitsy/coop-core";
import { parseTaskFile } from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveReference } from "../utils/aliases";
import { defaultCoopAuthor, resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { loadTaskEntry, promoteTaskForContext, sharedDefault, writeTaskEntry } from "../utils/work-items";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValueWithSource,
} from "../utils/working-context";
import {
  assignTaskByReference,
  formatSelectedTask,
  selectTopReadyTask,
  transitionTaskByReference,
  type SelectionOptions,
} from "../utils/taskflow";

type TaskFlowOptions = SelectionOptions & {
  to?: string;
  claim?: boolean;
  actor?: string;
  user?: string;
  force?: boolean;
  promote?: boolean;
};

function normalizeExecutor(value?: string): ExecutorType | undefined {
  if (!value?.trim()) return undefined;
  const normalized = value.trim().toLowerCase();
  if (normalized === "human" || normalized === "ai" || normalized === "ci" || normalized === "hybrid") {
    return normalized;
  }
  throw new Error(`Invalid executor '${value}'. Expected human|ai|ci|hybrid.`);
}

function resolveClaimTarget(root: string, options: TaskFlowOptions): string | undefined {
  if (options.to?.trim()) return options.to.trim();
  if (!options.claim) return undefined;
  return options.actor?.trim() || options.user?.trim() || defaultCoopAuthor(root);
}

function statusToReadiness(status: string): "ready" | "blocked" | "waiting_review" | "done" | "in_progress" {
  if (status === "blocked") return "blocked";
  if (status === "in_review") return "waiting_review";
  if (status === "done" || status === "canceled") return "done";
  if (status === "in_progress") return "in_progress";
  return "ready";
}

async function claimAndStart(root: string, taskId: string, options: TaskFlowOptions): Promise<void> {
  const assignee = resolveClaimTarget(root, options);
  if (assignee) {
    const assigned = await assignTaskByReference(root, taskId, {
      to: assignee,
      actor: options.actor,
      user: options.user,
      force: options.force,
    });
    if (assigned.from === assigned.to) {
      console.log(`Task ${assigned.task.id} is already assigned to ${assigned.to}.`);
    } else {
      console.log(`Assigned ${assigned.task.id}: ${assigned.from ?? "-"} -> ${assigned.to}`);
    }
  }

  const reference = resolveReference(root, taskId, "task");
  const filePath = path.join(root, ...reference.file.split("/"));
  const parsed = parseTaskFile(filePath);
  if (parsed.task.status === "in_progress") {
    console.log(`Task ${parsed.task.id} is already in_progress.`);
    return;
  }
  const transitioned = await transitionTaskByReference(root, taskId, "in_progress", {
    actor: options.actor,
    user: options.user,
    force: options.force,
  });
  console.log(`Updated ${transitioned.task.id}: ${transitioned.from} -> ${transitioned.to}`);
}

function maybePromote(root: string, taskId: string, options: TaskFlowOptions): void {
  if (!options.promote) {
    return;
  }
  const context = readWorkingContext(root, resolveCoopHome());
  const { filePath, parsed } = loadTaskEntry(root, taskId);
  const promoted = promoteTaskForContext(parsed.task, {
    track: options.track ?? context.track,
    version: options.version ?? context.version,
  });
  writeTaskEntry(root, filePath, parsed, promoted);
  console.log(`Promoted ${promoted.id}`);
}

function printResolvedSelectionContext(root: string, options: TaskFlowOptions): void {
  if (!isVerboseRequested()) {
    return;
  }
  const context = readWorkingContext(root, resolveCoopHome());
  for (const line of formatResolvedContextMessage({
    track: resolveContextValueWithSource(options.track, context.track, sharedDefault(root, "track")),
    delivery: resolveContextValueWithSource(options.delivery, context.delivery, sharedDefault(root, "delivery")),
    version: resolveContextValueWithSource(options.version, context.version, sharedDefault(root, "version")),
  })) {
    console.log(line);
  }
}

export function registerTaskFlowCommands(program: Command): void {
  const next = program.command("next").description("Select the next COOP work item");
  const nextAction = (options: SelectionOptions & { executor?: string }) => {
      const root = resolveRepoRoot();
      printResolvedSelectionContext(root, options);
      const selected = selectTopReadyTask(root, {
        track: options.track,
        delivery: options.delivery,
        executor: normalizeExecutor(options.executor),
        today: options.today,
      });
      console.log(formatSelectedTask(selected.entry, selected.selection));
    };
  next
    .description("Show the top ready task")
    .option("--track <track>", "Filter by the home/contributing track lens, else config.defaults.track if set")
    .option("--delivery <delivery>", "Filter by delivery membership")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid)")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action(nextAction);

  next
    .command("task")
    .description("Show the top ready task")
    .option("--track <track>", "Filter by the home/contributing track lens, else config.defaults.track if set")
    .option("--delivery <delivery>", "Filter by delivery membership")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid)")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action(nextAction);

  const pick = program.command("pick").description("Pick the next COOP work item");
  const pickAction = async (id: string | undefined, options: TaskFlowOptions & { executor?: string }) => {
      const root = resolveRepoRoot();
      printResolvedSelectionContext(root, options);
      const selected = id?.trim()
        ? {
            entry: {
              task: loadTaskEntry(root, id).parsed.task,
              score: 0,
              readiness: statusToReadiness(loadTaskEntry(root, id).parsed.task.status),
              fits_capacity: true,
              fits_wip: true,
            },
            selection: {
              track: options.track,
              delivery: options.delivery,
              version: options.version,
              executor: normalizeExecutor(options.executor),
              today: options.today,
            },
          }
        : selectTopReadyTask(root, {
            track: options.track,
            delivery: options.delivery,
            version: options.version,
            executor: normalizeExecutor(options.executor),
            today: options.today,
          });
      console.log(formatSelectedTask(selected.entry, selected.selection));
      maybePromote(root, selected.entry.task.id, options);
      await claimAndStart(root, selected.entry.task.id, options);
    };
  pick
    .argument("[id]", "Task ID or alias")
    .description("Select the top ready task and move it into active work")
    .option("--track <track>", "Filter by the home/contributing track lens, else config.defaults.track if set")
    .option("--delivery <delivery>", "Filter by delivery membership")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid)")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .option("--promote", "Promote the task in the current track/version context before starting it")
    .option("--to <assignee>", "Assign the selected task before starting it")
    .option("--claim", "Assign the selected task to the actor/user/default author before starting it")
    .option("--actor <actor>", "Actor performing assignment/transition")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(pickAction);

  pick
    .command("task")
    .description("Select the top ready task and move it into active work")
    .argument("[id]", "Task ID or alias")
    .option("--track <track>", "Filter by the home/contributing track lens, else config.defaults.track if set")
    .option("--delivery <delivery>", "Filter by delivery membership")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid)")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .option("--promote", "Promote the task in the current track/version context before starting it")
    .option("--to <assignee>", "Assign the selected task before starting it")
    .option("--claim", "Assign the selected task to the actor/user/default author before starting it")
    .option("--actor <actor>", "Actor performing assignment/transition")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(pickAction);

  const start = program.command("start").description("Start COOP work on a task");
  const startAction = async (id: string | undefined, options: TaskFlowOptions & { executor?: string }) => {
      const root = resolveRepoRoot();
      printResolvedSelectionContext(root, options);
      const taskId =
        id?.trim() ||
        selectTopReadyTask(root, {
          track: options.track,
          delivery: options.delivery,
          version: options.version,
          executor: normalizeExecutor(options.executor),
          today: options.today,
        }).entry.task.id;

      const reference = resolveReference(root, taskId, "task");
      const filePath = path.join(root, ...reference.file.split("/"));
      const parsed = parseTaskFile(filePath);
      console.log(
        formatSelectedTask(
          {
            task: parsed.task,
            score: 0,
            readiness: statusToReadiness(parsed.task.status),
            fits_capacity: true,
            fits_wip: true,
          },
          {
            track: options.track,
            delivery: options.delivery,
            version: options.version,
            executor: normalizeExecutor(options.executor),
            today: options.today,
          },
        ),
      );
      maybePromote(root, reference.id, options);
      await claimAndStart(root, reference.id, options);
    };
  start
    .argument("[id]", "Task ID or alias")
    .description("Start a specific task, or the top ready task if no id is provided")
    .option("--track <track>", "Filter by the home/contributing track lens when no id is provided, else config.defaults.track if set")
    .option("--delivery <delivery>", "Filter by delivery membership when no id is provided")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid) when no id is provided")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD) when no id is provided")
    .option("--promote", "Promote the task in the current track/version context before starting it")
    .option("--to <assignee>", "Assign the task before starting it")
    .option("--claim", "Assign the task to the actor/user/default author before starting it")
    .option("--actor <actor>", "Actor performing assignment/transition")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(startAction);

  start
    .command("task")
    .description("Start a specific task, or the top ready task if no id is provided")
    .argument("[id]", "Task ID or alias")
    .option("--track <track>", "Filter by the home/contributing track lens when no id is provided, else config.defaults.track if set")
    .option("--delivery <delivery>", "Filter by delivery membership when no id is provided")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid) when no id is provided")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD) when no id is provided")
    .option("--promote", "Promote the task in the current track/version context before starting it")
    .option("--to <assignee>", "Assign the task before starting it")
    .option("--claim", "Assign the task to the actor/user/default author before starting it")
    .option("--actor <actor>", "Actor performing assignment/transition")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(startAction);
}
