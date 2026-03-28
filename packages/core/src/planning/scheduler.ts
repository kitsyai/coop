import type { CriticalPathResult } from "../graph/critical-path";
import { compute_critical_path } from "../graph/critical-path";
import type { TaskGraph } from "../graph/types";
import type { CoopConfig } from "../models/config";
import type { Delivery } from "../models/delivery";
import type { ExecutorType } from "../models/enums";
import type { Task } from "../models/task";
import { allocate, build_capacity_ledger, check_wip, type CapacityLedger } from "./capacity";
import { compute_readiness, type ReadinessState } from "./readiness";
import { compute_score } from "./scorer";

export interface ScheduleOptions {
  track?: string;
  delivery?: string;
  executor?: ExecutorType;
  limit?: number;
  today?: string | Date;
  config?: CoopConfig;
}

export interface ScoredTask {
  task: Task;
  score: number;
  readiness: ReadinessState;
  fits_capacity: boolean;
  fits_wip: boolean;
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

function addDays(value: Date, days: number): Date {
  const out = new Date(value.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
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

function promotion_timestamp(task: Task, track: string | undefined): number {
  if (!task.promoted_at) {
    return 0;
  }
  const promotedTrack = task.promoted_track?.trim();
  const scopedTrack = track?.trim();
  if (promotedTrack) {
    if (!scopedTrack) {
      return 0;
    }
    if (normalize_track(promotedTrack) !== normalize_track(scopedTrack)) {
      return 0;
    }
  }
  const parsed = Date.parse(task.promoted_at);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function task_matches_track(task: Task, track: string): boolean {
  const normalized = normalize_track(track);
  if (normalize_track(task.track) === normalized) {
    return true;
  }
  return (task.delivery_tracks ?? []).some((candidate) => normalize_track(candidate) === normalized);
}

function find_track_slots(ledger: CapacityLedger, track: string | undefined): Map<number, number> | null {
  const normalized = normalize_track(track);
  return ledger.slots.get(normalized) ?? ledger.slots.get("unassigned") ?? null;
}

function check_capacity(task: Task, ledger: CapacityLedger): boolean {
  try {
    const slots = find_track_slots(ledger, task.track);
    if (!slots) return false;
    const week0 = slots.get(0) ?? 0;
    if (week0 <= 0) return false;
    const attempt = clone_ledger(ledger);
    return allocate(attempt, task, 0).success;
  } catch {
    return false;
  }
}

function advisory_delivery(graph: TaskGraph, tasks: Task[], options: ScheduleOptions): Delivery {
  if (options.delivery) {
    const existing = graph.deliveries.get(options.delivery);
    if (existing) {
      return {
        id: existing.id,
        name: existing.name,
        status: "planning",
        target_date: existing.target_date ?? isoDate(addDays(asDate(options.today ?? new Date()), 56)),
        started_date: existing.started_date,
        delivered_date: existing.delivered_date,
        budget: existing.budget,
        capacity_profiles: existing.capacity_profiles,
        scope: existing.scope,
      };
    }
  }

  const targetDate = isoDate(addDays(asDate(options.today ?? new Date()), 56));
  return {
    id: "__SCHEDULE__",
    name: "Advisory Schedule",
    status: "planning",
    target_date: targetDate,
    started_date: null,
    delivered_date: null,
    budget: {},
    capacity_profiles: [],
    scope: {
      include: tasks.map((task) => task.id),
      exclude: [],
    },
  };
}

function resolve_cpm(graph: TaskGraph, options: ScheduleOptions): CriticalPathResult | undefined {
  if (options.delivery) {
    const delivery = graph.deliveries.get(options.delivery);
    if (!delivery) return undefined;
    return compute_critical_path(delivery, graph);
  }

  const preferred = Array.from(graph.deliveries.values()).find(
    (delivery) => delivery.status === "committed" || delivery.status === "in_progress",
  );
  if (!preferred) return undefined;
  return compute_critical_path(preferred, graph);
}

/**
 * Returns ranked ready tasks with score, capacity-fit, and WIP-fit annotations.
 * [SPEC: Scheduler v2.0 §3 Stage 3-5]
 */
export function schedule_next(graph: TaskGraph, options: ScheduleOptions = {}): ScoredTask[] {
  const ready_tasks = Array.from(graph.nodes.values()).filter(
    (task) => compute_readiness(task, graph) === "ready",
  );

  let filtered = ready_tasks;
  if (options.track) {
    filtered = filtered.filter((task) => task_matches_track(task, options.track!));
  }
  const deliveryFilter = options.delivery;
  if (deliveryFilter) {
    const scope = graph.deliveries.get(deliveryFilter)?.scope.include ?? [];
    const scopeSet = new Set(scope);
    filtered = filtered.filter(
      (task) => task.delivery === deliveryFilter || scopeSet.has(task.id),
    );
  }
  if (options.executor) {
    filtered = filtered.filter(
      (task) =>
        task.execution?.executor === options.executor ||
        task.execution?.executor == null,
    );
  }

  const cpm = resolve_cpm(graph, options);
  const scored = filtered.map((task) => ({
    task,
    score: compute_score(task, graph, {
      deliveries: graph.deliveries,
      cpm,
      today: options.today ?? new Date(),
      target_executor: options.executor,
      track: options.track,
      config: options.config,
    }),
    readiness: compute_readiness(task, graph),
    fits_capacity: true,
    fits_wip: true,
  }));

  scored.sort((a, b) => {
    const promotionA = promotion_timestamp(a.task, options.track);
    const promotionB = promotion_timestamp(b.task, options.track);
    if (promotionA !== promotionB) {
      return promotionB - promotionA;
    }
    if (a.score !== b.score) return b.score - a.score;
    return a.task.id.localeCompare(b.task.id);
  });

  const limit =
    typeof options.limit === "number" && Number.isInteger(options.limit) && options.limit > 0
      ? options.limit
      : undefined;
  const output = typeof limit === "number" ? scored.slice(0, limit) : scored;
  if (output.length === 0) return output;

  const delivery = advisory_delivery(graph, output.map((entry) => entry.task), options);
  const ledger = build_capacity_ledger(delivery, graph.resources, options.today ?? new Date());
  for (const entry of output) {
    entry.fits_capacity = check_capacity(entry.task, ledger);
    entry.fits_wip = check_wip(
      graph.tracks.get(entry.task.track ?? "unassigned"),
      graph,
    );
  }

  return output;
}
