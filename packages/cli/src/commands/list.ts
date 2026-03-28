import path from "node:path";

import {
  effective_priority,
  load_graph,
  parseDeliveryFile,
  parseIdeaFile,
  parseTaskFile,
  parseYamlFile,
  schedule_next,
  type Idea,
  type Task,
  type Track,
} from "@kitsy/coop-core";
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
  listTrackFiles,
  resolveCoopHome,
  resolveRepoRoot,
} from "../utils/repo";
import { loadDeliveryEntries, loadTrackEntries, resolveExistingDeliveryId, resolveExistingTrackId, taskEffectivePriority } from "../utils/work-items";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValueWithSource,
} from "../utils/working-context";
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
  all?: boolean;
  completed?: boolean;
  todo?: boolean;
  blocked?: boolean;
  sort?: string;
  columns?: string;
};

type ListIdeaOptions = {
  status?: string;
  sort?: string;
  columns?: string;
};

type TaskSortMode = "id" | "priority" | "status" | "title" | "updated" | "created" | "score";
type IdeaSortMode = "id" | "status" | "title" | "updated" | "created";
type TaskColumn = "id" | "short" | "title" | "status" | "priority" | "assignee" | "track" | "delivery" | "score" | "file";
type IdeaColumn = "id" | "short" | "title" | "status" | "file";

type TaskListRow = {
  task: Task;
  id: string;
  shortId: string;
  title: string;
  status: string;
  priority: string;
  track: string;
  assignee: string;
  delivery: string;
  filePath: string;
};

const TASK_COLUMN_WIDTHS: Record<TaskColumn, number> = {
  id: 24,
  short: 12,
  title: 30,
  status: 12,
  priority: 4,
  assignee: 16,
  track: 16,
  delivery: 16,
  score: 6,
  file: 30,
};

const IDEA_COLUMN_WIDTHS: Record<IdeaColumn, number> = {
  id: 24,
  short: 12,
  title: 30,
  status: 12,
  file: 30,
};

function truncateCell(value: string, maxWidth: number): string {
  if (maxWidth <= 0 || value.length <= maxWidth) {
    return value;
  }
  if (maxWidth <= 3) {
    return value.slice(0, maxWidth);
  }
  return `${value.slice(0, maxWidth - 3)}...`;
}

function truncateMiddleCell(value: string, maxWidth: number): string {
  if (maxWidth <= 0 || value.length <= maxWidth) {
    return value;
  }
  if (maxWidth <= 3) {
    return value.slice(0, maxWidth);
  }
  const available = maxWidth - 3;
  const head = Math.ceil(available / 2);
  const tail = Math.floor(available / 2);
  return `${value.slice(0, head)}...${value.slice(value.length - tail)}`;
}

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

function parseColumns(input: string | undefined): string[] {
  return (input ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean);
}

function normalizeTaskColumns(value: string | undefined, ready: boolean): TaskColumn[] {
  if (!value?.trim()) {
    return ready
      ? ["id", "title", "priority", "status", "assignee", "track", "delivery", "score"]
      : ["id", "title", "priority", "status", "assignee", "track", "delivery"];
  }
  const raw = parseColumns(value);
  if (raw.length === 1 && raw[0] === "all") {
    return ["id", "short", "title", "priority", "status", "assignee", "track", "delivery", "score", "file"];
  }
  const normalized = raw.map((column) => {
    if (column === "p") return "priority";
    return column;
  });
  const valid = new Set<TaskColumn>(["id", "short", "title", "status", "priority", "assignee", "track", "delivery", "score", "file"]);
  for (const column of normalized) {
    if (!valid.has(column as TaskColumn)) {
      throw new Error(`Invalid task column '${column}'. Expected id|short|title|status|priority|assignee|track|delivery|score|file|all.`);
    }
  }
  return normalized as TaskColumn[];
}

function normalizeIdeaColumns(value: string | undefined): IdeaColumn[] {
  if (!value?.trim()) {
    return ["id", "short", "title", "status"];
  }
  const raw = parseColumns(value);
  if (raw.length === 1 && raw[0] === "all") {
    return ["id", "short", "title", "status", "file"];
  }
  const valid = new Set<IdeaColumn>(["id", "short", "title", "status", "file"]);
  for (const column of raw) {
    if (!valid.has(column as IdeaColumn)) {
      throw new Error(`Invalid idea column '${column}'. Expected id|short|title|status|file|all.`);
    }
  }
  return raw as IdeaColumn[];
}

function normalizeTaskSort(value: string | undefined, fallback: TaskSortMode): TaskSortMode {
  switch ((value ?? "").trim().toLowerCase()) {
    case "":
      return fallback;
    case "id":
    case "priority":
    case "status":
    case "title":
    case "updated":
    case "created":
    case "score":
      return value!.trim().toLowerCase() as TaskSortMode;
    default:
      throw new Error(`Invalid sort '${value}'. Expected id|priority|status|title|updated|created|score.`);
  }
}

function normalizeIdeaSort(value: string | undefined, fallback: IdeaSortMode): IdeaSortMode {
  switch ((value ?? "").trim().toLowerCase()) {
    case "":
      return fallback;
    case "id":
    case "status":
    case "title":
    case "updated":
    case "created":
      return value!.trim().toLowerCase() as IdeaSortMode;
    default:
      throw new Error(`Invalid sort '${value}'. Expected id|status|title|updated|created.`);
  }
}

function priorityRank(value: string): number {
  switch (value) {
    case "p0":
      return 0;
    case "p1":
      return 1;
    case "p2":
      return 2;
    case "p3":
      return 3;
    default:
      return 4;
  }
}

function taskStatusRank(value: string): number {
  switch (value) {
    case "in_progress":
      return 0;
    case "in_review":
      return 1;
    case "todo":
      return 2;
    case "blocked":
      return 3;
    case "done":
      return 4;
    case "canceled":
      return 5;
    default:
      return 6;
  }
}

function ideaStatusRank(value: string): number {
  switch (value) {
    case "active":
      return 0;
    case "captured":
      return 1;
    case "validated":
      return 2;
    case "rejected":
      return 3;
    case "promoted":
      return 4;
    default:
      return 5;
  }
}

function compareDatesDesc(a: string | undefined, b: string | undefined): number {
  return (b ?? "").localeCompare(a ?? "");
}

function compareTaskScoreLike(
  a: TaskListRow,
  b: TaskListRow,
  readyOrder: Map<string, number>,
  track: string | undefined,
): number {
  const aReady = readyOrder.get(a.id);
  const bReady = readyOrder.get(b.id);
  if (aReady !== undefined || bReady !== undefined) {
    if (aReady === undefined) return 1;
    if (bReady === undefined) return -1;
    return aReady - bReady;
  }

  const status = taskStatusRank(a.status) - taskStatusRank(b.status);
  if (status !== 0) return status;

  const priority = priorityRank(effective_priority(b.task, track)) - priorityRank(effective_priority(a.task, track));
  if (priority !== 0) return priority;

  const updated = compareDatesDesc(a.task.updated, b.task.updated);
  if (updated !== 0) return updated;

  return a.id.localeCompare(b.id);
}

function sortTaskRows(
  rows: TaskListRow[],
  sortMode: TaskSortMode,
  readyOrder: Map<string, number>,
  track: string | undefined,
): TaskListRow[] {
  return [...rows].sort((a, b) => {
    switch (sortMode) {
      case "score":
        return compareTaskScoreLike(a, b, readyOrder, track);
      case "priority": {
        const priority = priorityRank(a.priority) - priorityRank(b.priority);
        if (priority !== 0) return priority;
        return a.id.localeCompare(b.id);
      }
      case "status": {
        const status = taskStatusRank(a.status) - taskStatusRank(b.status);
        if (status !== 0) return status;
        return a.id.localeCompare(b.id);
      }
      case "title":
        return a.title.localeCompare(b.title);
      case "updated": {
        const updated = compareDatesDesc(a.task.updated, b.task.updated);
        if (updated !== 0) return updated;
        return a.id.localeCompare(b.id);
      }
      case "created": {
        const created = compareDatesDesc(a.task.created, b.task.created);
        if (created !== 0) return created;
        return a.id.localeCompare(b.id);
      }
      case "id":
      default:
        return a.id.localeCompare(b.id);
    }
  });
}

function taskColumnHeader(column: TaskColumn): string {
  switch (column) {
    case "short":
      return "Short";
    case "priority":
      return "P";
    case "assignee":
      return "Assignee";
    case "track":
      return "Track";
    case "delivery":
      return "Delivery";
    case "score":
      return "Score";
    case "file":
      return "File";
    case "status":
      return "Status";
    case "title":
      return "Title";
    case "id":
    default:
      return "ID";
  }
}

function ideaColumnHeader(column: IdeaColumn): string {
  switch (column) {
    case "short":
      return "Short";
    case "file":
      return "File";
    case "status":
      return "Status";
    case "title":
      return "Title";
    case "id":
    default:
      return "ID";
  }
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
  const rawResolvedTrack = options.all ? {} : resolveContextValueWithSource(options.track, context.track);
  const rawResolvedDelivery = options.all ? {} : resolveContextValueWithSource(options.delivery, context.delivery);
  const resolvedTrack = {
    ...rawResolvedTrack,
    value: rawResolvedTrack.value ? resolveExistingTrackId(root, rawResolvedTrack.value) ?? rawResolvedTrack.value : undefined,
  };
  const resolvedDelivery = {
    ...rawResolvedDelivery,
    value: rawResolvedDelivery.value
      ? resolveExistingDeliveryId(root, rawResolvedDelivery.value) ?? rawResolvedDelivery.value
      : undefined,
  };
  const resolvedVersion = options.all ? {} : resolveContextValueWithSource(options.version, context.version);
  const statusFilters = new Set<string>();
  if (options.status?.trim()) statusFilters.add(options.status.trim());
  if (options.completed) statusFilters.add("done");
  if (options.todo) statusFilters.add("todo");
  if (options.blocked) statusFilters.add("blocked");
  const assignee = options.mine ? defaultCoopAuthor(root) : options.assignee?.trim();
  const deliveryScope = resolvedDelivery.value
    ? new Set(graph.deliveries.get(resolvedDelivery.value)?.scope.include ?? [])
    : null;
  const defaultSort: TaskSortMode = options.ready || resolvedTrack.value || resolvedDelivery.value ? "score" : "id";
  const sortMode = normalizeTaskSort(options.sort, defaultSort);
  const columns = normalizeTaskColumns(options.columns, Boolean(options.ready));

  if (isVerboseRequested()) {
    for (const line of formatResolvedContextMessage({
      track: resolvedTrack,
      delivery: resolvedDelivery,
      version: resolvedVersion,
    })) {
      console.log(line);
    }
  }

  const scoredEntries =
    sortMode === "score" || options.ready
      ? schedule_next(graph, {
          track: resolvedTrack.value,
          delivery: resolvedDelivery.value,
        })
      : [];
  const readyIds = options.ready ? new Set(scoredEntries.map((entry) => entry.task.id)) : null;
  const readyOrder = new Map(scoredEntries.map((entry, index) => [entry.task.id, index]));
  const scoreMap = new Map(scoredEntries.map((entry) => [entry.task.id, entry.score]));

  const rows = loadTasks(root)
    .filter(({ task }) => {
      if (readyIds && !readyIds.has(task.id)) return false;
      if (statusFilters.size > 0 && !statusFilters.has(task.status)) return false;
      if (resolvedTrack.value && task.track !== resolvedTrack.value && !(task.delivery_tracks ?? []).includes(resolvedTrack.value)) {
        return false;
      }
      if (resolvedDelivery.value && task.delivery !== resolvedDelivery.value && !deliveryScope?.has(task.id)) return false;
      if (options.priority && taskEffectivePriority(task, resolvedTrack.value) !== options.priority) return false;
      if (assignee && (task.assignee ?? "") !== assignee) return false;
      if (
        resolvedVersion.value &&
        !(task.fix_versions ?? []).includes(resolvedVersion.value) &&
        !(task.released_in ?? []).includes(resolvedVersion.value)
      ) {
        return false;
      }
      return true;
    })
    .map(({ task, filePath }) => ({
      task,
      id: task.id,
      shortId: task.short_id ?? "-",
      title: task.title,
      status: task.status,
      priority: taskEffectivePriority(task, resolvedTrack.value),
      track: task.track ?? "-",
      assignee: task.assignee ?? "-",
      delivery: task.delivery ?? "-",
      filePath,
    }));

  const sorted = sortTaskRows(rows, sortMode, readyOrder, resolvedTrack.value);
  if (sorted.length === 0) {
    console.log("No tasks found.");
    return;
  }

  console.log(
    formatTable(
      columns.map(taskColumnHeader),
      sorted.map((entry) =>
        columns.map((column) => {
          const rawValue = (() => {
            switch (column) {
              case "short":
                return entry.shortId;
              case "title":
                return entry.title;
              case "status":
                return entry.status;
              case "priority":
                return entry.priority;
              case "assignee":
                return entry.assignee;
              case "track":
                return entry.track;
              case "delivery":
                return entry.delivery;
              case "score":
                return scoreMap.has(entry.id) ? scoreMap.get(entry.id)!.toFixed(1) : "-";
              case "file":
                return path.relative(root, entry.filePath);
              case "id":
              default:
                return entry.id;
            }
          })();
          const truncated = column === "file"
            ? truncateMiddleCell(rawValue, TASK_COLUMN_WIDTHS[column])
            : truncateCell(rawValue, TASK_COLUMN_WIDTHS[column]);
          return column === "status" ? statusColor(truncated) : truncated;
        }),
      ),
    ),
  );
  console.log(`\nTotal tasks: ${sorted.length}`);
}

function listIdeas(options: ListIdeaOptions): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);
  const sortMode = normalizeIdeaSort(options.sort, "id");
  const columns = normalizeIdeaColumns(options.columns);

  const rows = loadIdeas(root)
    .filter(({ idea }) => {
      if (options.status && idea.status !== options.status) return false;
      return true;
    })
    .map(({ idea, filePath }) => ({
      id: idea.id,
      shortId: idea.short_id ?? "-",
      title: idea.title,
      status: idea.status,
      priority: "-",
      track: "-",
      filePath,
    }));

  const sorted = [...rows].sort((a, b) => {
    switch (sortMode) {
      case "status": {
        const status = ideaStatusRank(a.status) - ideaStatusRank(b.status);
        if (status !== 0) return status;
        return a.id.localeCompare(b.id);
      }
      case "title":
        return a.title.localeCompare(b.title);
      case "updated":
      case "created":
        return a.id.localeCompare(b.id);
      case "id":
      default:
        return a.id.localeCompare(b.id);
    }
  });
  if (sorted.length === 0) {
    console.log("No ideas found.");
    return;
  }

  console.log(
    formatTable(
      columns.map(ideaColumnHeader),
      sorted.map((entry) =>
        columns.map((column) => {
          const rawValue =
            column === "short"
              ? entry.shortId
              : column === "title"
              ? entry.title
              : column === "status"
                ? entry.status
                : column === "file"
                  ? path.relative(root, entry.filePath)
                  : entry.id;
          const truncated = column === "file"
            ? truncateMiddleCell(rawValue, IDEA_COLUMN_WIDTHS[column])
            : truncateCell(rawValue, IDEA_COLUMN_WIDTHS[column]);
          return column === "status" ? statusColor(truncated) : truncated;
        }),
      ),
    ),
  );
  console.log(`\nTotal ideas: ${sorted.length}`);
}

function listDeliveries(): void {
  const root = resolveRepoRoot();
  const rows = loadDeliveryEntries(root)
    .map(({ delivery, filePath }) => [
      truncateCell(delivery.id, 24),
      truncateCell(delivery.short_id ?? "-", 12),
      truncateCell(delivery.name, 30),
      statusColor(truncateCell(delivery.status, 12)),
      truncateCell(delivery.target_date ?? "-", 16),
      truncateMiddleCell(path.relative(root, filePath), 30),
    ]);
  if (rows.length === 0) {
    console.log("No deliveries found.");
    return;
  }
  console.log(formatTable(["ID", "Short", "Name", "Status", "Target", "File"], rows));
}

function listTracks(): void {
  const root = resolveRepoRoot();
  const rows = loadTrackEntries(root)
    .map(({ track, filePath }) => [
      truncateCell(track.id, 24),
      truncateCell(track.short_id ?? "-", 12),
      truncateCell(track.name, 30),
      truncateCell((track.capacity_profiles ?? []).join(", ") || "-", 24),
      truncateCell(String(track.constraints?.max_concurrent_tasks ?? "-"), 8),
      truncateMiddleCell(path.relative(root, filePath), 30),
    ]);
  if (rows.length === 0) {
    console.log("No tracks found.");
    return;
  }
  console.log(formatTable(["ID", "Short", "Name", "Profiles", "Max WIP", "File"], rows));
}

export function registerListCommand(program: Command): void {
  const list = program.command("list").description("List COOP entities");

  list
    .command("tasks")
    .alias("task")
    .description("List tasks")
    .option("--status <status>", "Filter by status")
    .option("--track <track>", "Filter by home/contributing track lens, using `coop use track` if omitted")
    .option("--delivery <delivery>", "Filter by delivery membership, using `coop use delivery` if omitted")
    .option("--priority <priority>", "Filter by effective priority")
    .option("--assignee <assignee>", "Filter by assignee")
    .option("--version <version>", "Filter by fix/released version, using `coop use version` if omitted")
    .option("--mine", "Filter to the current default COOP author")
    .option("--ready", "Only list ready tasks in scored order")
    .option("--all", "Ignore current `coop use` task-scope filters and list across all tracks/deliveries/versions")
    .option("--completed", "Filter to done tasks")
    .option("--todo", "Filter to todo tasks")
    .option("--blocked", "Filter to blocked tasks")
    .option("--sort <sort>", "Sort by id|priority|status|title|updated|created|score")
    .option("--columns <columns>", "Columns: id,short,title,status,priority,assignee,track,delivery,score,file or all")
    .action((options: ListTaskOptions) => {
      listTasks(options);
    });

  list
    .command("ideas")
    .alias("idea")
    .description("List ideas")
    .option("--status <status>", "Filter by status")
    .option("--sort <sort>", "Sort by id|status|title|updated|created")
    .option("--columns <columns>", "Columns: id,short,title,status,file or all")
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
    .command("tracks")
    .alias("track")
    .description("List tracks")
    .action(() => {
      listTracks();
    });

  list
    .command("deliveries")
    .alias("delivery")
    .description("List deliveries")
    .action(() => {
      listDeliveries();
    });
}
