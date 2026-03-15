import type { Delivery } from "../models/delivery";
import type { Task } from "../models/task";
import type { TaskGraph } from "../graph/types";
import { allocate, build_capacity_ledger, type CapacityLedger } from "./capacity";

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
