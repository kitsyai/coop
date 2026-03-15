import fs from "node:fs";
import os from "node:os";
import { Worker } from "node:worker_threads";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { TaskGraph } from "../graph/types";
import type { Delivery } from "../models/delivery";
import type { Task } from "../models/task";
import type { AllocationResult, CapacityLedger } from "./capacity";
import { build_capacity_ledger } from "./capacity";
import { task_effort_hours } from "./estimation";
import { sample_task_hours } from "./sampling";

const DEFAULT_COMPLEXITY: NonNullable<Task["complexity"]> = "medium";
const DEFAULT_MONTE_CARLO_WORKERS = 4;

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
  seed?: number;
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

export interface MonteCarloWorkerPayload {
  delivery: Delivery;
  graph: TaskGraph;
  today: string;
  iterations: number;
  start_index: number;
  seed: number;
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

function ordered_tasks(tasks: Task[], graph: TaskGraph): Task[] {
  const wanted = new Map(tasks.map((task) => [task.id, task]));
  const ordered: Task[] = [];
  for (const id of graph.topological_order) {
    const task = wanted.get(id);
    if (task) {
      ordered.push(task);
    }
  }
  if (ordered.length !== wanted.size) {
    const missing = Array.from(wanted.keys()).filter((id) => !ordered.some((task) => task.id === id));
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

function plan_allocation(trackSlots: Map<number, number>, effort: number, start_week: number): AllocationResult {
  let hoursRemaining = effort;
  let week = start_week;
  while (hoursRemaining > 0) {
    const available = trackSlots.get(week);
    if (available == null || available <= 0) {
      return { success: false, reason: "capacity_exhausted" };
    }

    hoursRemaining -= Math.min(hoursRemaining, available);
    if (hoursRemaining > 0) {
      week += 1;
    }
  }

  return {
    success: true,
    start_week,
    end_week: week,
    duration_weeks: week - start_week + 1,
  };
}

function apply_allocation(
  trackSlots: Map<number, number>,
  effort: number,
  allocation: Required<Pick<AllocationResult, "start_week" | "end_week">>,
): void {
  let hoursRemaining = effort;
  for (let week = allocation.start_week; week <= allocation.end_week && hoursRemaining > 0; week += 1) {
    const available = trackSlots.get(week) ?? 0;
    const take = Math.min(hoursRemaining, available);
    trackSlots.set(week, available - take);
    hoursRemaining -= take;
  }
}

function simulate_ordered_schedule(
  ordered: Task[],
  includedTaskIds: Set<string>,
  graph: TaskGraph,
  delivery: Delivery,
  today: string | Date,
): SimulationResult {
  const ledger = build_capacity_ledger(delivery, graph.resources, today);
  const initialLedger = clone_ledger(ledger);
  const schedule: Record<string, TaskScheduleEntry> = {};
  const wip = new Map<string, Map<number, number>>();
  const maxWeek = max_week(ledger);
  const tracks = new Set<string>();

  for (const rawTask of ordered) {
    const task = task_with_default_complexity(rawTask);
    const track = normalize_track(task.track);
    tracks.add(track);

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
      if (depTask && depTask.status !== "done" && depTask.status !== "canceled" && !includedTaskIds.has(depId)) {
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

    const trackSlots = find_track_slots(ledger, track);
    const trackWip = wip.get(track) ?? new Map<number, number>();
    const limit = track_limit(track, graph);
    const effort = task_effort_hours(task);

    let placed = false;
    for (let week = earliest; week <= maxWeek; week += 1) {
      const hasCapacity = (trackSlots?.get(week) ?? 0) > 0;
      const hasWipRoom = (trackWip.get(week) ?? 0) < limit;
      if (!hasCapacity || !hasWipRoom || !trackSlots) continue;

      const allocation = plan_allocation(trackSlots, effort, week);
      if (!allocation.success || allocation.start_week == null || allocation.end_week == null) {
        continue;
      }

      let violatesWip = false;
      for (let w = allocation.start_week; w <= allocation.end_week; w += 1) {
        const nextWip = (trackWip.get(w) ?? 0) + 1;
        if (nextWip > limit) {
          violatesWip = true;
          break;
        }
      }
      if (violatesWip) continue;

      apply_allocation(trackSlots, effort, {
        start_week: allocation.start_week,
        end_week: allocation.end_week,
      });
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

  return {
    schedule,
    projected_completion: latestEnd >= 0 ? week_to_date(today, latestEnd) : isoDate(asDate(today)),
    total_weeks: latestEnd >= 0 ? latestEnd + 1 : 0,
    utilization_by_track: compute_utilization(initialLedger, ledger, tracks),
  };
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
  const ordered = ordered_tasks(tasks, graph);
  return simulate_ordered_schedule(ordered, new Set(ordered.map((task) => task.id)), graph, delivery, today);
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

function resolve_scoped_tasks(delivery: Delivery, graph: TaskGraph): Task[] {
  const include = new Set(delivery.scope.include);
  for (const excluded of delivery.scope.exclude) {
    include.delete(excluded);
  }

  const ordered: Task[] = [];
  for (const taskId of graph.topological_order) {
    if (!include.has(taskId)) continue;
    const task = graph.nodes.get(taskId);
    if (!task) continue;
    if (task.status === "done" || task.status === "canceled") continue;
    ordered.push(task);
  }
  return ordered;
}

function sample_ordered_tasks(tasks: Task[], rng: () => number): Task[] {
  const sampled = new Array<Task>(tasks.length);
  for (let i = 0; i < tasks.length; i += 1) {
    const task = tasks[i]!;
    sampled[i] = {
      ...task,
      resources: {
        ...(task.resources ?? {}),
        human_hours: sample_task_hours(task, rng),
      },
    };
  }
  return sampled;
}

export function create_seeded_rng(seed: number): () => number {
  let state = (seed >>> 0) || 0x6d2b79f5;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function normalize_seed(seed: number | undefined): number {
  if (typeof seed === "number" && Number.isFinite(seed)) {
    return Math.trunc(seed) >>> 0;
  }
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

function derive_iteration_seed(seed: number, iterationIndex: number): number {
  return (seed ^ Math.imul(iterationIndex + 1, 0x9e3779b1)) >>> 0;
}

export function run_monte_carlo_chunk(
  delivery: Delivery,
  graph: TaskGraph,
  options: {
    today: string | Date;
    iterations: number;
    start_index?: number;
    seed?: number;
    rng?: () => number;
  },
): number[] {
  const scopedTasks = resolve_scoped_tasks(delivery, graph);
  if (scopedTasks.length === 0) {
    return Array.from({ length: options.iterations }, () => 0);
  }

  const includedTaskIds = new Set(scopedTasks.map((task) => task.id));
  const completionOffsets: number[] = [];
  const startIndex = options.start_index ?? 0;
  const seed = normalize_seed(options.seed);

  for (let i = 0; i < options.iterations; i += 1) {
    const rng =
      options.rng ??
      create_seeded_rng(derive_iteration_seed(seed, startIndex + i));
    const sampledTasks = sample_ordered_tasks(scopedTasks, rng);
    const simulated = simulate_ordered_schedule(sampledTasks, includedTaskIds, graph, delivery, options.today);
    if (simulated.error) {
      continue;
    }

    const offset = simulated.total_weeks > 0 ? (simulated.total_weeks - 1) * 7 + 6 : 0;
    completionOffsets.push(offset);
  }

  if (completionOffsets.length === 0 && scopedTasks.length > 0) {
    return [];
  }
  return completionOffsets;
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

function build_monte_carlo_result(
  offsets: number[],
  origin: Date,
  iterations: number,
  targetOffset: number | null,
): MonteCarloResult {
  const sorted = [...offsets].sort((a, b) => a - b);
  const p50Value = percentile(sorted, 0.5);
  const p75Value = percentile(sorted, 0.75);
  const p85Value = percentile(sorted, 0.85);
  const p95Value = percentile(sorted, 0.95);
  const avg = mean(sorted);
  const sigma = stddev(sorted, avg);

  let probabilityByTarget: number | null = null;
  if (targetOffset != null && sorted.length > 0) {
    let onTime = 0;
    for (const offset of sorted) {
      if (offset <= targetOffset) {
        onTime += 1;
      } else {
        break;
      }
    }
    probabilityByTarget = onTime / sorted.length;
  }

  return {
    iterations,
    successful_iterations: sorted.length,
    p50: Number.isFinite(p50Value) ? fromDayOffset(origin, p50Value) : null,
    p75: Number.isFinite(p75Value) ? fromDayOffset(origin, p75Value) : null,
    p85: Number.isFinite(p85Value) ? fromDayOffset(origin, p85Value) : null,
    p95: Number.isFinite(p95Value) ? fromDayOffset(origin, p95Value) : null,
    mean_date: Number.isFinite(avg) ? fromDayOffset(origin, Math.round(avg)) : null,
    stddev_days: Number.isFinite(sigma) ? sigma : 0,
    probability_by_target: probabilityByTarget,
    histogram: buildHistogram(sorted, origin, sorted.length),
  };
}

function default_worker_count(workers: number | undefined): number {
  if (typeof workers === "number" && Number.isInteger(workers) && workers > 0) {
    return workers;
  }
  return DEFAULT_MONTE_CARLO_WORKERS;
}

function current_module_url(): string | null {
  try {
    return (0, eval)("import.meta.url") as string;
  } catch {
    if (typeof __filename === "string") {
      return pathToFileURL(__filename).href;
    }
    return null;
  }
}

function resolve_worker_url(): URL | null {
  const moduleUrl = current_module_url();
  if (!moduleUrl) {
    return null;
  }

  if (moduleUrl.endsWith(".ts")) {
    return null;
  }

  const candidates = [
    new URL("./planning/monte-carlo-worker.js", moduleUrl),
    new URL("./planning/monte-carlo-worker.cjs", moduleUrl),
    new URL("./monte-carlo-worker.js", moduleUrl),
    new URL("./monte-carlo-worker.cjs", moduleUrl),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(fileURLToPath(candidate))) {
      return candidate;
    }
  }
  return null;
}

function resolve_worker_exec_argv(workerUrl: URL): string[] | undefined {
  void workerUrl;
  return undefined;
}

function should_use_worker_threads(iterations: number, options: MonteCarloOptions, workerUrl: URL | null): boolean {
  return Boolean(workerUrl) && !options.rng && iterations > 1000 && default_worker_count(options.workers) > 1;
}

async function run_monte_carlo_in_workers(
  delivery: Delivery,
  graph: TaskGraph,
  options: Required<Pick<MonteCarloOptions, "today" | "seed">> & Pick<MonteCarloOptions, "workers"> & {
    iterations: number;
  },
): Promise<number[]> {
  const workerUrl = resolve_worker_url();
  if (!workerUrl) {
    return run_monte_carlo_chunk(delivery, graph, options);
  }

  const desiredWorkers = Math.min(default_worker_count(options.workers), options.iterations, os.availableParallelism());
  if (desiredWorkers <= 1) {
    return run_monte_carlo_chunk(delivery, graph, options);
  }

  const execArgv = resolve_worker_exec_argv(workerUrl);
  const baseChunk = Math.floor(options.iterations / desiredWorkers);
  const remainder = options.iterations % desiredWorkers;
  let startIndex = 0;

  const jobs: Array<Promise<number[]>> = [];
  for (let index = 0; index < desiredWorkers; index += 1) {
    const chunkIterations = baseChunk + (index < remainder ? 1 : 0);
    if (chunkIterations <= 0) continue;

    const payload: MonteCarloWorkerPayload = {
      delivery,
      graph,
      today: typeof options.today === "string" ? options.today : isoDate(asDate(options.today)),
      iterations: chunkIterations,
      start_index: startIndex,
      seed: options.seed,
    };
    startIndex += chunkIterations;

    jobs.push(
      new Promise<number[]>((resolve, reject) => {
        const worker = new Worker(workerUrl, {
          workerData: payload,
          execArgv,
        });

        worker.once("message", (message: number[]) => {
          resolve(message);
        });
        worker.once("error", reject);
        worker.once("exit", (code) => {
          if (code !== 0) {
            reject(new Error(`Monte Carlo worker exited with code ${code}.`));
          }
        });
      }),
    );
  }

  const chunks = await Promise.all(jobs);
  return chunks.flat();
}

/**
 * Runs Monte Carlo schedule simulations and returns probabilistic completion forecasts.
 * [SPEC: Scheduler v2.0 §10.1]
 */
export async function monte_carlo_forecast(
  delivery: Delivery,
  graph: TaskGraph,
  options: MonteCarloOptions = {},
): Promise<MonteCarloResult> {
  const iterations =
    typeof options.iterations === "number" && Number.isInteger(options.iterations) && options.iterations > 0
      ? options.iterations
      : 10_000;
  const today = options.today ?? new Date();
  const origin = startOfWeek(asDate(today));
  const seed = normalize_seed(options.seed);
  const targetOffset = delivery.target_date ? toDayOffset(origin, delivery.target_date) : null;
  const workerUrl = resolve_worker_url();

  const completionOffsets = should_use_worker_threads(iterations, options, workerUrl)
    ? await run_monte_carlo_in_workers(delivery, graph, {
        iterations,
        today,
        seed,
        workers: options.workers,
      })
    : run_monte_carlo_chunk(delivery, graph, {
        iterations,
        today,
        seed,
        rng: options.rng,
      });

  return build_monte_carlo_result(completionOffsets, origin, iterations, targetOffset);
}
