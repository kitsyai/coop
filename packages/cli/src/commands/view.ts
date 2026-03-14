import type { Command } from "commander";
import { load_graph, simulate_schedule, type Task } from "@kitsy/coop-core";

import { resolveDelivery } from "../utils/delivery";
import { coopDir, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";

const STATUS_COLUMNS: Array<Task["status"]> = [
  "todo",
  "blocked",
  "in_progress",
  "in_review",
  "done",
  "canceled",
];

type TimelineOptions = {
  delivery?: string;
  today?: string;
};

function normalizeTrack(track: string | undefined): string {
  return (track ?? "unassigned").trim().toLowerCase();
}

function shortTaskLabel(task: Task): string {
  const compact = task.title.replace(/\s+/g, " ").trim();
  if (compact.length <= 26) return `${task.id} ${compact}`;
  return `${task.id} ${compact.slice(0, 23)}...`;
}

function runKanban(): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const grouped = new Map<Task["status"], Task[]>();

  for (const status of STATUS_COLUMNS) {
    grouped.set(status, []);
  }
  for (const task of graph.nodes.values()) {
    const bucket = grouped.get(task.status) ?? [];
    bucket.push(task);
    grouped.set(task.status, bucket);
  }

  for (const tasks of grouped.values()) {
    tasks.sort((a, b) => a.id.localeCompare(b.id));
  }

  const headers = STATUS_COLUMNS.map((status) => `${status.toUpperCase()} (${grouped.get(status)?.length ?? 0})`);
  const maxRows = Math.max(...STATUS_COLUMNS.map((status) => grouped.get(status)?.length ?? 0), 0);
  const rows: string[][] = [];

  for (let row = 0; row < maxRows; row += 1) {
    rows.push(
      STATUS_COLUMNS.map((status) => {
        const task = grouped.get(status)?.[row];
        return task ? shortTaskLabel(task) : "";
      }),
    );
  }

  if (rows.length === 0) {
    console.log("No tasks found.");
    return;
  }
  console.log(formatTable(headers, rows));
}

function runTimeline(options: TimelineOptions): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  if (!options.delivery) {
    throw new Error("view timeline requires --delivery <name>.");
  }

  const delivery = resolveDelivery(graph, options.delivery);
  const include = new Set(delivery.scope.include);
  for (const id of delivery.scope.exclude) include.delete(id);
  const tasks = Array.from(include)
    .map((id) => graph.nodes.get(id))
    .filter((task): task is Task => Boolean(task));
  if (tasks.length === 0) {
    console.log(`No scoped tasks found for delivery '${delivery.name}'.`);
    return;
  }

  const simulation = simulate_schedule(tasks, graph, delivery, options.today ?? new Date());
  if (simulation.error) {
    throw new Error(`Timeline simulation overflow at task ${simulation.error.task}.`);
  }

  const maxWeek = Math.max(0, simulation.total_weeks - 1);
  const headers = ["Track", ...Array.from({ length: maxWeek + 1 }, (_, i) => `W${String(i).padStart(2, "0")}`)];
  const tracks = Array.from(new Set(tasks.map((task) => normalizeTrack(task.track)))).sort((a, b) => a.localeCompare(b));
  const rows: string[][] = [];

  for (const track of tracks) {
    const row = [track];
    for (let week = 0; week <= maxWeek; week += 1) {
      const inWeek = tasks
        .filter((task) => {
          const entry = simulation.schedule[task.id];
          if (!entry || entry.already_complete) return false;
          if (entry.track !== track) return false;
          if (entry.start_week == null || entry.end_week == null) return false;
          return entry.start_week <= week && week <= entry.end_week;
        })
        .map((task) => task.id)
        .sort((a, b) => a.localeCompare(b));

      if (inWeek.length <= 2) {
        row.push(inWeek.join(","));
      } else {
        row.push(`${inWeek.slice(0, 2).join(",")}+${inWeek.length - 2}`);
      }
    }
    rows.push(row);
  }

  console.log(`Timeline: ${delivery.name} (${delivery.id})`);
  console.log(`Projected completion: ${simulation.projected_completion ?? "-"}`);
  console.log(formatTable(headers, rows));
}

/**
 * Registers read-only visualization commands (kanban/timeline).
 * [SPEC: Architecture v2.0 §23]
 */
export function registerViewCommand(program: Command): void {
  const view = program.command("view").description("Read-only views");

  view
    .command("kanban")
    .description("Render ASCII kanban board")
    .action(() => {
      runKanban();
    });

  view
    .command("timeline")
    .description("Render ASCII timeline for a delivery")
    .option("--delivery <name>", "Delivery id or name")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((options: TimelineOptions) => {
      runTimeline(options);
    });
}
