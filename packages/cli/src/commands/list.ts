import path from "node:path";

import { load_graph, parseDeliveryFile, parseIdeaFile, parseTaskFile, schedule_next, type Idea, type Task } from "@kitsy/coop-core";
import chalk from "chalk";
import type { Command } from "commander";

import { listAliasRows } from "./alias";
import {
  defaultCoopAuthor,
  coopDir,
  ensureCoopInitialized,
  listDeliveryFiles,
  listIdeaFiles,
  listTaskFiles,
  resolveCoopHome,
  resolveRepoRoot,
} from "../utils/repo";
import { taskEffectivePriority } from "../utils/work-items";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValueWithSource,
} from "../utils/working-context";
import { sharedDefault } from "../utils/work-items";
import { formatTable } from "../utils/table";

type ListTaskOptions = {
  status?: string;
  track?: string;
  delivery?: string;
  priority?: string;
  assignee?: string;
  version?: string;
  mine?: boolean;
  ready?: boolean;
};

type ListIdeaOptions = {
  status?: string;
};

function statusColor(status: string): string {
  switch (status) {
    case "done":
      return chalk.green(status);
    case "in_progress":
      return chalk.cyan(status);
    case "in_review":
      return chalk.blue(status);
    case "blocked":
      return chalk.yellow(status);
    case "canceled":
      return chalk.gray(status);
    default:
      return status;
  }
}

function sortByIdAsc<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

function loadTasks(root: string): Array<{ task: Task; filePath: string }> {
  return listTaskFiles(root).map((filePath) => ({
    task: parseTaskFile(filePath).task,
    filePath,
  }));
}

function loadIdeas(root: string): Array<{ idea: Idea; filePath: string }> {
  return listIdeaFiles(root).map((filePath) => ({
    idea: parseIdeaFile(filePath).idea,
    filePath,
  }));
}

function listTasks(options: ListTaskOptions): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);
  const context = readWorkingContext(root, resolveCoopHome());
  const graph = load_graph(coopDir(root));
  const resolvedTrack = resolveContextValueWithSource(options.track, context.track, sharedDefault(root, "track"));
  const resolvedDelivery = resolveContextValueWithSource(options.delivery, context.delivery, sharedDefault(root, "delivery"));
  const assignee = options.mine ? defaultCoopAuthor(root) : options.assignee?.trim();
  const deliveryScope = resolvedDelivery.value
    ? new Set(graph.deliveries.get(resolvedDelivery.value)?.scope.include ?? [])
    : null;

  if (isVerboseRequested()) {
    for (const line of formatResolvedContextMessage({
      track: resolvedTrack,
      delivery: resolvedDelivery,
    })) {
      console.log(line);
    }
  }

  const readyEntries = options.ready
    ? schedule_next(load_graph(ensureCoopInitialized(root)), {
        track: resolvedTrack.value,
        delivery: resolvedDelivery.value,
      })
    : null;
  const readyIds = readyEntries ? new Set(readyEntries.map((entry) => entry.task.id)) : null;
  const readyOrder = readyEntries ? new Map(readyEntries.map((entry, index) => [entry.task.id, index])) : null;

  const rows = loadTasks(root)
    .filter(({ task }) => {
      if (readyIds && !readyIds.has(task.id)) return false;
      if (options.status && task.status !== options.status) return false;
      if (resolvedTrack.value && task.track !== resolvedTrack.value && !(task.delivery_tracks ?? []).includes(resolvedTrack.value)) {
        return false;
      }
      if (resolvedDelivery.value && task.delivery !== resolvedDelivery.value && !deliveryScope?.has(task.id)) return false;
      if (options.priority && taskEffectivePriority(task, resolvedTrack.value) !== options.priority) return false;
      if (assignee && (task.assignee ?? "") !== assignee) return false;
      if (
        options.version &&
        !(task.fix_versions ?? []).includes(options.version) &&
        !(task.released_in ?? []).includes(options.version)
      ) {
        return false;
      }
      return true;
    })
    .map(({ task, filePath }) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      priority: taskEffectivePriority(task, resolvedTrack.value),
      track: task.track ?? "-",
      assignee: task.assignee ?? "-",
      delivery: task.delivery ?? "-",
      filePath,
    }));

  const sorted = readyOrder
    ? [...rows].sort((a, b) => (readyOrder.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (readyOrder.get(b.id) ?? Number.MAX_SAFE_INTEGER))
    : sortByIdAsc(rows);
  if (sorted.length === 0) {
    console.log("No tasks found.");
    return;
  }

  console.log(
    formatTable(
      ["ID", "Title", "Status", "Priority", "Track", "Assignee", "Delivery", "File"],
      sorted.map((entry) => [
        entry.id,
        entry.title,
        statusColor(entry.status),
        entry.priority,
        entry.track,
        entry.assignee,
        entry.delivery,
        path.relative(root, entry.filePath),
      ]),
    ),
  );
  console.log(`\nTotal tasks: ${sorted.length}`);
}

function listIdeas(options: ListIdeaOptions): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);

  const rows = loadIdeas(root)
    .filter(({ idea }) => {
      if (options.status && idea.status !== options.status) return false;
      return true;
    })
    .map(({ idea, filePath }) => ({
      id: idea.id,
      title: idea.title,
      status: idea.status,
      priority: "-",
      track: "-",
      filePath,
    }));

  const sorted = sortByIdAsc(rows);
  if (sorted.length === 0) {
    console.log("No ideas found.");
    return;
  }

  console.log(
    formatTable(
      ["ID", "Title", "Status", "Priority", "Track", "File"],
      sorted.map((entry) => [
        entry.id,
        entry.title,
        statusColor(entry.status),
        entry.priority,
        entry.track,
        path.relative(root, entry.filePath),
      ]),
    ),
  );
  console.log(`\nTotal ideas: ${sorted.length}`);
}

function listDeliveries(): void {
  const root = resolveRepoRoot();
  const rows = listDeliveryFiles(root)
    .map((filePath) => ({ delivery: parseDeliveryFile(filePath).delivery, filePath }))
    .map(({ delivery, filePath }) => [
      delivery.id,
      delivery.name,
      statusColor(delivery.status),
      delivery.target_date ?? "-",
      path.relative(root, filePath),
    ]);
  if (rows.length === 0) {
    console.log("No deliveries found.");
    return;
  }
  console.log(formatTable(["ID", "Name", "Status", "Target", "File"], rows));
}

export function registerListCommand(program: Command): void {
  const list = program.command("list").description("List COOP entities");

  list
    .command("tasks")
    .description("List tasks")
    .option("--status <status>", "Filter by status")
    .option("--track <track>", "Filter by track, using `coop use track` if omitted")
    .option("--delivery <delivery>", "Filter by delivery, using `coop use delivery` if omitted")
    .option("--priority <priority>", "Filter by effective priority")
    .option("--assignee <assignee>", "Filter by assignee")
    .option("--version <version>", "Filter by fix/released version, using `coop use version` if omitted")
    .option("--mine", "Filter to the current default COOP author")
    .option("--ready", "Only list ready tasks in scored order")
    .action((options: ListTaskOptions) => {
      listTasks(options);
    });

  list
    .command("ideas")
    .description("List ideas")
    .option("--status <status>", "Filter by status")
    .action((options: ListIdeaOptions) => {
      listIdeas(options);
    });

  list
    .command("alias")
    .description("List aliases")
    .argument("[pattern]", "Wildcard pattern, e.g. PAY*")
    .action((pattern?: string) => {
      listAliasRows(pattern);
    });

  list
    .command("deliveries")
    .description("List deliveries")
    .action(() => {
      listDeliveries();
    });
}
