import type { Command } from "commander";
import {
  analyze_feasibility,
  compute_velocity,
  load_completed_runs,
  load_graph,
  simulate_schedule,
  type Task,
} from "@kitsy/coop-core";

import { resolveDelivery } from "../utils/delivery";
import { coopDir, readCoopConfig, resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValue,
  resolveContextValueWithSource,
} from "../utils/working-context";
import { sharedDefault } from "../utils/work-items";

const STATUS_COLUMNS: Array<Task["status"]> = [
  "todo",
  "blocked",
  "in_progress",
  "in_review",
  "done",
  "canceled",
];
const HEAT_SCALE = " .:-=+*#%@";

type TimelineOptions = {
  delivery?: string;
  today?: string;
};

type VelocityOptions = {
  weeks?: string;
  today?: string;
};

type BurndownOptions = {
  delivery?: string;
  today?: string;
};

type CapacityOptions = {
  today?: string;
};

function asDate(value: string | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const parsed = value.includes("T") ? new Date(value) : new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`Invalid date '${value}'.`);
  }
  return parsed;
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date.getTime());
  const day = copy.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  copy.setUTCDate(copy.getUTCDate() + offset);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const out = new Date(date.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

function normalizeTrack(track: string | undefined): string {
  return (track ?? "unassigned").trim().toLowerCase();
}

function shortTaskLabel(task: Task): string {
  const compact = task.title.replace(/\s+/g, " ").trim();
  if (compact.length <= 26) return `${task.id} ${compact}`;
  return `${task.id} ${compact.slice(0, 23)}...`;
}

function sparkline(values: number[]): string {
  if (values.length === 0) return "";
  const max = Math.max(...values, 0);
  if (max === 0) return ".".repeat(values.length);
  return values
    .map((value) => {
      const index = Math.min(HEAT_SCALE.length - 1, Math.round((value / max) * (HEAT_SCALE.length - 1)));
      return HEAT_SCALE[index] ?? ".";
    })
    .join("");
}

function heatCell(utilization: number): string {
  const bounded = Math.max(0, Math.min(1, utilization));
  const index = Math.min(HEAT_SCALE.length - 1, Math.round(bounded * (HEAT_SCALE.length - 1)));
  const marker = HEAT_SCALE[index] ?? ".";
  return `${marker} ${Math.round(utilization * 100)}%`;
}

function formatAccuracy(value: number | null): string {
  if (value == null) return "-";
  return `${Math.round(value * 100)}%`;
}

function workedHours(task: Task): number {
  return (task.time?.logs ?? []).filter((entry) => entry.kind === "worked").reduce((sum, entry) => sum + entry.hours, 0);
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
  const context = readWorkingContext(root, resolveCoopHome());
  const graph = load_graph(coopDir(root));
  const resolvedDelivery = resolveContextValueWithSource(options.delivery, context.delivery, sharedDefault(root, "delivery"));
  if (isVerboseRequested()) {
    for (const line of formatResolvedContextMessage({ delivery: resolvedDelivery })) {
      console.log(line);
    }
  }
  const deliveryRef = resolvedDelivery.value;
  if (!deliveryRef) {
    throw new Error("delivery is not set; pass --delivery <name> or set a default working delivery with `coop use delivery <id>`.");
  }

  const delivery = resolveDelivery(graph, deliveryRef);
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

function runVelocity(options: VelocityOptions): void {
  const root = resolveRepoRoot();
  const coopPath = coopDir(root);
  const graph = load_graph(coopPath);
  const config = readCoopConfig(root).raw;
  const scheduling =
    typeof config.scheduling === "object" && config.scheduling !== null
      ? (config.scheduling as Record<string, unknown>)
      : {};
  const configuredWeeks = Number(scheduling.velocity_window_weeks);
  const weeks =
    options.weeks && options.weeks.trim().length > 0
      ? Number(options.weeks)
      : Number.isInteger(configuredWeeks) && configuredWeeks > 0
        ? configuredWeeks
        : 4;

  const runs = load_completed_runs(coopPath);
  const metrics = compute_velocity(runs, weeks, {
    today: options.today ?? new Date(),
    graph,
  });
  const completedTaskIds = new Set(runs.map((run) => run.task));
  const completedTasks = Array.from(completedTaskIds)
    .map((taskId) => graph.nodes.get(taskId))
    .filter((task): task is Task => Boolean(task));
  const storyPointsTotal = completedTasks.reduce((sum, task) => sum + (task.story_points ?? 0), 0);
  const plannedHoursTotal = completedTasks.reduce((sum, task) => sum + (task.time?.planned_hours ?? 0), 0);
  const workedHoursTotal = completedTasks.reduce((sum, task) => sum + workedHours(task), 0);

  console.log(`Velocity: last ${metrics.window_weeks} weeks`);
  console.log(`Trend: ${metrics.trend}`);
  console.log(`Completed runs: ${metrics.completed_runs}`);
  console.log(`Tasks/week: ${metrics.tasks_completed_per_week}`);
  console.log(`Hours/week: ${metrics.hours_delivered_per_week}`);
  console.log(`Story points/week: ${Number((storyPointsTotal / metrics.window_weeks).toFixed(2))}`);
  console.log(`Accuracy: ${formatAccuracy(metrics.accuracy_ratio)}`);
  console.log(`Planned vs Worked: ${plannedHoursTotal.toFixed(2)}h planned | ${workedHoursTotal.toFixed(2)}h worked`);
  console.log(`Sparkline: ${sparkline(metrics.points.map((point) => point.completed_tasks))}`);
  console.log("");
  console.log(
    formatTable(
      ["Week", "Tasks", "Hours"],
      metrics.points.map((point) => [
        point.week_start,
        String(point.completed_tasks),
        point.delivered_hours.toFixed(2),
      ]),
    ),
  );
}

function runBurndown(options: BurndownOptions): void {
  const root = resolveRepoRoot();
  const context = readWorkingContext(root, resolveCoopHome());
  const coopPath = coopDir(root);
  const graph = load_graph(coopPath);
  const resolvedDelivery = resolveContextValueWithSource(options.delivery, context.delivery, sharedDefault(root, "delivery"));
  if (isVerboseRequested()) {
    for (const line of formatResolvedContextMessage({ delivery: resolvedDelivery })) {
      console.log(line);
    }
  }
  const deliveryRef = resolvedDelivery.value;
  if (!deliveryRef) {
    throw new Error("delivery is not set; pass --delivery <name> or set a default working delivery with `coop use delivery <id>`.");
  }

  const delivery = resolveDelivery(graph, deliveryRef);
  const include = new Set(delivery.scope.include);
  for (const id of delivery.scope.exclude) include.delete(id);
  const scopedTasks = Array.from(include)
    .map((id) => graph.nodes.get(id))
    .filter((task): task is Task => Boolean(task));
  if (scopedTasks.length === 0) {
    console.log(`No scoped tasks found for delivery '${delivery.name}'.`);
    return;
  }

  const runs = load_completed_runs(coopPath).filter((run) => include.has(run.task) && typeof run.completed === "string");
  const today = startOfWeek(asDate(options.today ?? new Date()));
  const earliestRun = runs
    .map((run) => startOfWeek(asDate(run.completed!)))
    .sort((a, b) => a.getTime() - b.getTime())[0];
  const start = delivery.started_date
    ? startOfWeek(asDate(delivery.started_date))
    : earliestRun ?? startOfWeek(asDate(scopedTasks[0]?.created ?? today));
  const end = delivery.target_date ? startOfWeek(asDate(delivery.target_date)) : today;

  const completedByWeek = new Map<string, Set<string>>();
  for (const run of runs) {
    const weekKey = isoDate(startOfWeek(asDate(run.completed!)));
    const bucket = completedByWeek.get(weekKey) ?? new Set<string>();
    bucket.add(run.task);
    completedByWeek.set(weekKey, bucket);
  }

  const totalTasks = scopedTasks.filter((task) => task.status !== "canceled").length;
  const rows: string[][] = [];
  const actualSeries: number[] = [];
  let completedCount = 0;
  let weekIndex = 0;
  for (let cursor = new Date(start.getTime()); cursor <= end; cursor = addDays(cursor, 7), weekIndex += 1) {
    const weekKey = isoDate(cursor);
    completedCount += completedByWeek.get(weekKey)?.size ?? 0;
    const actualRemaining = Math.max(0, totalTasks - completedCount);
    const totalWeeks = Math.max(1, Math.round((end.getTime() - start.getTime()) / (7 * 24 * 60 * 60 * 1000)));
    const idealRemaining = Math.max(0, Math.round(totalTasks * (1 - weekIndex / totalWeeks)));
    rows.push([weekKey, String(idealRemaining), String(actualRemaining)]);
    actualSeries.push(actualRemaining);
  }

  console.log(`Burndown: ${delivery.name} (${delivery.id})`);
  console.log(`Actual: ${sparkline(actualSeries)}`);
  console.log(formatTable(["Week", "Ideal Remaining", "Actual Remaining"], rows));
}

function runCapacity(options: CapacityOptions): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const deliveries = Array.from(graph.deliveries.values()).sort((a, b) => a.id.localeCompare(b.id));
  if (deliveries.length === 0) {
    console.log("No deliveries found.");
    return;
  }

  const deliveryResults = deliveries.map((delivery) => ({
    delivery,
    feasibility: analyze_feasibility(delivery.id, graph, options.today ?? new Date()),
  }));
  const tracks = Array.from(
    new Set(
      deliveryResults.flatMap((result) =>
        result.feasibility.simulation.utilization_by_track.map((entry) => entry.track),
      ),
    ),
  ).sort((a, b) => a.localeCompare(b));

  const rows = tracks.map((track) => [
    track,
    ...deliveryResults.map((result) => {
      const utilization = result.feasibility.simulation.utilization_by_track.find((entry) => entry.track === track);
      return utilization ? heatCell(utilization.utilization) : "-";
    }),
  ]);

  console.log("Capacity Heatmap");
  console.log(formatTable(["Track", ...deliveryResults.map((result) => result.delivery.id)], rows));
}

/**
 * Registers read-only visualization commands (kanban/timeline/velocity/burndown/capacity).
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

  view
    .command("velocity")
    .description("Render historical velocity trend from completed runs")
    .option("--weeks <n>", "Lookback window in weeks")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((options: VelocityOptions) => {
      runVelocity(options);
    });

  view
    .command("burndown")
    .description("Render delivery burndown chart")
    .option("--delivery <name>", "Delivery id or name")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((options: BurndownOptions) => {
      runBurndown(options);
    });

  view
    .command("capacity")
    .description("Render capacity utilization heatmap")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((options: CapacityOptions) => {
      runCapacity(options);
    });
}
