import type { Delivery } from "../models/delivery";
import type { Task } from "../models/task";
import type { TaskGraph } from "../graph/types";
import { allocate, build_capacity_ledger, type CapacityLedger } from "./capacity";
import { sample_task_hours } from "./sampling";

const DEFAULT_COMPLEXITY: NonNullable<Task["complexity"]> = "medium";

export interface TaskScheduleEntry {
  task_id: string;
  track: string;
  start_week: number | null;
  end_week: number | null;
  already_complete?: boolean;
}

export interface TrackUtilization {
  track: string;
  allocated_hours: number;
  capacity_hours: number;
  utilization: number;
}

export interface SimulationResult {
  schedule: Record<string, TaskScheduleEntry>;
  projected_completion: string | null;
  total_weeks: number;
  utilization_by_track: TrackUtilization[];
  error?: {
    code: "schedule_overflow";
    task: string;
  };
}

export interface MonteCarloOptions {
  iterations?: number;
  workers?: number;
  today?: string | Date;
  rng?: () => number;
}

export interface MonteCarloHistogramBucket {
  week_index: number;
  start_date: string;
  end_date: string;
  count: number;
  probability: number;
}

export interface MonteCarloResult {
  iterations: number;
  successful_iterations: number;
  p50: string | null;
  p75: string | null;
  p85: string | null;
  p95: string | null;
  mean_date: string | null;
  stddev_days: number;
  probability_by_target: number | null;
  histogram: MonteCarloHistogramBucket[];
}

function asDate(value: string | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const parsed = new Date(`${value}T00:00:00.000Z`);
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

function addWeeks(date: Date, weeks: number): Date {
  return addDays(date, weeks * 7);
}

function week_to_date(today: string | Date, week: number): string {
  const origin = startOfWeek(asDate(today));
  const date = addDays(origin, week * 7 + 6);
  return isoDate(date);
}

function clone_ledger(ledger: CapacityLedger): CapacityLedger {
  return {
    slots: new Map(
      Array.from(ledger.slots.entries(), ([track, byWeek]) => [track, new Map(byWeek)]),
    ),
    weeks: new Map(ledger.weeks),
    ai_tokens: new Map(ledger.ai_tokens),
    ai_tokens_by_agent: new Map(
      Array.from(ledger.ai_tokens_by_agent.entries(), ([agent, byDay]) => [agent, new Map(byDay)]),
    ),
    ai_tokens_consumed_by_agent: new Map(
      Array.from(ledger.ai_tokens_consumed_by_agent.entries(), ([agent, byDay]) => [
        agent,
        new Map(byDay),
      ]),
    ),
  };
}

function normalize_track(track: string | undefined): string {
  return (track ?? "unassigned").trim().toLowerCase();
}

function find_track_slots(ledger: CapacityLedger, track: string | undefined): Map<number, number> | null {
  const key = normalize_track(track);
  return ledger.slots.get(key) ?? ledger.slots.get("unassigned") ?? null;
}

function max_week(ledger: CapacityLedger): number {
  const keys = Array.from(ledger.weeks.keys());
  if (keys.length === 0) return 0;
  return Math.max(...keys);
}

function track_limit(trackId: string, graph: TaskGraph): number {
  const limit = graph.tracks.get(trackId)?.constraints?.max_concurrent_tasks;
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) {
    return Number.POSITIVE_INFINITY;
  }
  return limit;
}

function ordered_task_ids(tasks: Task[], graph: TaskGraph): string[] {
  const wanted = new Set(tasks.map((task) => task.id));
  const ordered = graph.topological_order.filter((id) => wanted.has(id));
  if (ordered.length !== wanted.size) {
    const missing = Array.from(wanted).filter((id) => !ordered.includes(id));
    throw new Error(`Tasks missing from graph topological order: ${missing.join(", ")}.`);
  }
  return ordered;
}

function task_with_default_complexity(task: Task): Task {
  const hasHumanHours = typeof task.resources?.human_hours === "number";
  if (hasHumanHours || task.estimate || task.complexity) return task;
  return {
    ...task,
    complexity: DEFAULT_COMPLEXITY,
  };
}

function sum_hours(slots: Map<number, number> | undefined): number {
  if (!slots) return 0;
  let total = 0;
  for (const value of slots.values()) {
    total += value;
  }
  return total;
}

function compute_utilization(
  initial: CapacityLedger,
  current: CapacityLedger,
  tracks: Set<string>,
): TrackUtilization[] {
  const utilization: TrackUtilization[] = [];
  for (const track of tracks) {
    const normalized = normalize_track(track);
    const initialSlots = find_track_slots(initial, normalized);
    const currentSlots = find_track_slots(current, normalized);
    const capacity = sum_hours(initialSlots ?? undefined);
    const remaining = sum_hours(currentSlots ?? undefined);
    const allocated = Math.max(0, capacity - remaining);
    utilization.push({
      track: normalized,
      allocated_hours: allocated,
      capacity_hours: capacity,
      utilization: capacity > 0 ? allocated / capacity : 0,
    });
  }
  utilization.sort((a, b) => a.track.localeCompare(b.track));
  return utilization;
}

/**
 * Simulates week-by-week task placement under dependency, capacity, and WIP constraints.
 * [SPEC: Scheduler v2.0 §5]
 */
export function simulate_schedule(
  tasks: Task[],
  graph: TaskGraph,
  delivery: Delivery,
  today: string | Date,
): SimulationResult {
  let ledger = build_capacity_ledger(delivery, graph.resources, today);
  const initialLedger = clone_ledger(ledger);
  const schedule: Record<string, TaskScheduleEntry> = {};
  const ordered = ordered_task_ids(tasks, graph);
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const wip = new Map<string, Map<number, number>>();
  const maxWeek = max_week(ledger);

  for (const taskId of ordered) {
    const task = taskById.get(taskId);
    if (!task) continue;

    const track = normalize_track(task.track);
    if (task.status === "done" || task.status === "canceled") {
      schedule[task.id] = {
        task_id: task.id,
        track,
        start_week: null,
        end_week: null,
        already_complete: true,
      };
      continue;
    }

    let earliest = 0;
    for (const depId of task.depends_on ?? []) {
      const depSchedule = schedule[depId];
      if (depSchedule && typeof depSchedule.end_week === "number") {
        earliest = Math.max(earliest, depSchedule.end_week + 1);
        continue;
      }
      const depTask = graph.nodes.get(depId);
      if (depTask && depTask.status !== "done" && depTask.status !== "canceled" && !taskById.has(depId)) {
        return {
          schedule,
          projected_completion: null,
          total_weeks: 0,
          utilization_by_track: compute_utilization(initialLedger, ledger, new Set([track])),
          error: {
            code: "schedule_overflow",
            task: task.id,
          },
        };
      }
    }

    let placed = false;
    for (let week = earliest; week <= maxWeek; week += 1) {
      const trackSlots = find_track_slots(ledger, track);
      const hasCapacity = (trackSlots?.get(week) ?? 0) > 0;
      const trackWip = wip.get(track) ?? new Map<number, number>();
      const hasWipRoom = (trackWip.get(week) ?? 0) < track_limit(track, graph);
      if (!hasCapacity || !hasWipRoom) continue;

      const trial = clone_ledger(ledger);
      const allocation = allocate(trial, task_with_default_complexity(task), week);
      if (!allocation.success || allocation.start_week == null || allocation.end_week == null) {
        continue;
      }

      let violatesWip = false;
      const limit = track_limit(track, graph);
      for (let w = allocation.start_week; w <= allocation.end_week; w += 1) {
        const nextWip = (trackWip.get(w) ?? 0) + 1;
        if (nextWip > limit) {
          violatesWip = true;
          break;
        }
      }
      if (violatesWip) continue;

      ledger = trial;
      schedule[task.id] = {
        task_id: task.id,
        track,
        start_week: allocation.start_week,
        end_week: allocation.end_week,
      };
      for (let w = allocation.start_week; w <= allocation.end_week; w += 1) {
        trackWip.set(w, (trackWip.get(w) ?? 0) + 1);
      }
      wip.set(track, trackWip);
      placed = true;
      break;
    }

    if (!placed) {
      return {
        schedule,
        projected_completion: null,
        total_weeks: 0,
        utilization_by_track: compute_utilization(initialLedger, ledger, new Set([track])),
        error: {
          code: "schedule_overflow",
          task: task.id,
        },
      };
    }
  }

  let latestEnd = -1;
  for (const entry of Object.values(schedule)) {
    if (entry.already_complete) continue;
    if (typeof entry.end_week === "number") {
      latestEnd = Math.max(latestEnd, entry.end_week);
    }
  }

  const tracks = new Set(tasks.map((task) => normalize_track(task.track)));
  return {
    schedule,
    projected_completion: latestEnd >= 0 ? week_to_date(today, latestEnd) : isoDate(asDate(today)),
    total_weeks: latestEnd >= 0 ? latestEnd + 1 : 0,
    utilization_by_track: compute_utilization(initialLedger, ledger, tracks),
  };
}

function percentile(sorted: number[], ratio: number): number {
  if (sorted.length === 0) return Number.NaN;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.floor((sorted.length - 1) * ratio)));
  return sorted[index] ?? Number.NaN;
}

function mean(values: number[]): number {
  if (values.length === 0) return Number.NaN;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function stddev(values: number[], avg: number): number {
  if (values.length === 0) return Number.NaN;
  const variance =
    values.reduce((sum, value) => sum + Math.pow(value - avg, 2), 0) / values.length;
  return Math.sqrt(variance);
}

function toDayOffset(origin: Date, value: string): number {
  const target = asDate(value);
  return Math.round((target.getTime() - origin.getTime()) / (24 * 60 * 60 * 1000));
}

function fromDayOffset(origin: Date, offset: number): string {
  return isoDate(addDays(origin, offset));
}

function cloneSampledGraph(graph: TaskGraph, rng: () => number): TaskGraph {
  const nodes = new Map<string, Task>();
  for (const [taskId, task] of graph.nodes.entries()) {
    const sampledHours = sample_task_hours(task, rng);
    const resources = {
      ...(task.resources ?? {}),
      human_hours: sampledHours,
    };
    nodes.set(taskId, {
      ...task,
      resources,
    });
  }

  return {
    nodes,
    forward: graph.forward,
    reverse: graph.reverse,
    topological_order: graph.topological_order,
    tracks: graph.tracks,
    resources: graph.resources,
    deliveries: graph.deliveries,
  };
}

function buildHistogram(
  offsets: number[],
  origin: Date,
  total: number,
): MonteCarloHistogramBucket[] {
  if (offsets.length === 0 || total <= 0) return [];
  const buckets = new Map<number, number>();
  for (const offset of offsets) {
    const week = Math.max(0, Math.floor(offset / 7));
    buckets.set(week, (buckets.get(week) ?? 0) + 1);
  }

  return Array.from(buckets.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([week, count]) => ({
      week_index: week,
      start_date: isoDate(addWeeks(origin, week)),
      end_date: isoDate(addDays(addWeeks(origin, week + 1), -1)),
      count,
      probability: count / total,
    }));
}

/**
 * Runs Monte Carlo schedule simulations and returns probabilistic completion forecasts.
 * [SPEC: Scheduler v2.0 Â§10.1]
 */
export function monte_carlo_forecast(
  delivery: Delivery,
  graph: TaskGraph,
  options: MonteCarloOptions = {},
): MonteCarloResult {
  const iterations =
    typeof options.iterations === "number" && Number.isInteger(options.iterations) && options.iterations > 0
      ? options.iterations
      : 10_000;
  const today = options.today ?? new Date();
  const origin = startOfWeek(asDate(today));
  const rng = options.rng ?? Math.random;

  const include = new Set(delivery.scope.include);
  for (const excluded of delivery.scope.exclude) {
    include.delete(excluded);
  }

  const completionOffsets: number[] = [];
  for (let i = 0; i < iterations; i += 1) {
    const sampledGraph = cloneSampledGraph(graph, rng);
    const sampledTasks = Array.from(include)
      .map((id) => sampledGraph.nodes.get(id))
      .filter((task): task is Task => Boolean(task))
      .filter((task) => task.status !== "done" && task.status !== "canceled");
    if (sampledTasks.length === 0) {
      completionOffsets.push(0);
      continue;
    }

    const simulated = simulate_schedule(sampledTasks, sampledGraph, delivery, today);
    if (!simulated.projected_completion || simulated.error) {
      continue;
    }
    completionOffsets.push(toDayOffset(origin, simulated.projected_completion));
  }

  const sorted = [...completionOffsets].sort((a, b) => a - b);
  const p50Value = percentile(sorted, 0.5);
  const p75Value = percentile(sorted, 0.75);
  const p85Value = percentile(sorted, 0.85);
  const p95Value = percentile(sorted, 0.95);
  const avg = mean(sorted);
  const sigma = stddev(sorted, avg);

  const targetProbability =
    delivery.target_date && sorted.length > 0
      ? sorted.filter((offset) => fromDayOffset(origin, offset) <= delivery.target_date!).length / sorted.length
      : null;

  return {
    iterations,
    successful_iterations: sorted.length,
    p50: Number.isFinite(p50Value) ? fromDayOffset(origin, p50Value) : null,
    p75: Number.isFinite(p75Value) ? fromDayOffset(origin, p75Value) : null,
    p85: Number.isFinite(p85Value) ? fromDayOffset(origin, p85Value) : null,
    p95: Number.isFinite(p95Value) ? fromDayOffset(origin, p95Value) : null,
    mean_date: Number.isFinite(avg) ? fromDayOffset(origin, Math.round(avg)) : null,
    stddev_days: Number.isFinite(sigma) ? sigma : 0,
    probability_by_target: targetProbability,
    histogram: buildHistogram(sorted, origin, sorted.length),
  };
}
