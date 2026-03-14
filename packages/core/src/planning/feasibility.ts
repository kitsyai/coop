import { compute_critical_path, extract_subgraph, find_external_dependencies } from "../graph";
import type { TaskGraph } from "../graph/types";
import type { Task } from "../models/task";
import { build_capacity_ledger } from "./capacity";
import type { CoopConfig } from "../models/config";
import { effort_or_default, pert_hours, pert_stddev } from "./estimation";
import { simulate_schedule, type SimulationResult } from "./simulator";

export type FeasibilityStatus = "FEASIBLE" | "NOT_FEASIBLE";

export interface FeasibilityRisk {
  type:
    | "budget_exceeded"
    | "cost_budget_exceeded"
    | "capacity_exceeded"
    | "schedule_exceeded"
    | "high_utilization"
    | "external_dependencies"
    | "schedule_overflow";
  message: string;
  overage_hours?: number;
  overage_days?: number;
  overage_cost_usd?: number;
  track?: string;
  tasks?: string[];
  utilization?: number;
}

export interface FeasibilitySummary {
  total_tasks: number;
  completed: number;
  remaining: number;
  effort_hours: {
    required: number;
    budget: number;
  };
  capacity_hours: {
    available: number;
    by_track: Record<string, number>;
  };
  pert: {
    mean: number;
    stddev: number;
  };
  dates: {
    target: string | null;
    projected: string | null;
    buffer_days: number | null;
  };
  critical_path: string[];
  critical_path_hours: number;
}

export interface FeasibilityResult {
  delivery: string;
  status: FeasibilityStatus;
  risks: FeasibilityRisk[];
  summary: FeasibilitySummary;
  simulation: SimulationResult;
}

const DEFAULT_ESTIMATION_CONFIG: CoopConfig = {
  version: 2,
  project: {
    name: "COOP",
    id: "coop",
  },
  defaults: {
    task: {
      complexity: "medium",
    },
  },
};

function asDate(value: string | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`Invalid date '${value}'.`);
  }
  return parsed;
}

function normalize_track(track: string | undefined): string {
  return (track ?? "unassigned").trim().toLowerCase();
}

function isBusinessDay(date: Date): boolean {
  const day = date.getUTCDay();
  return day >= 1 && day <= 5;
}

function business_days(from: string, to: string): number {
  const start = asDate(from);
  const end = asDate(to);
  if (start.getTime() === end.getTime()) return 0;
  const forward = start.getTime() < end.getTime();
  const low = forward ? start : end;
  const high = forward ? end : start;

  let count = 0;
  const cursor = new Date(low.getTime());
  while (cursor < high) {
    if (isBusinessDay(cursor)) count += 1;
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return forward ? count : -count;
}

function sumTaskEffort(tasks: Task[]): number {
  let total = 0;
  for (const task of tasks) {
    total += effort_or_default(task, DEFAULT_ESTIMATION_CONFIG);
  }
  return total;
}

function sumPert(tasks: Task[]): { mean: number; stddev: number } {
  let mean = 0;
  let variance = 0;
  for (const task of tasks) {
    if (task.estimate) {
      mean += pert_hours(task.estimate);
      const sigma = pert_stddev(task.estimate);
      variance += sigma * sigma;
    } else {
      mean += effort_or_default(task, DEFAULT_ESTIMATION_CONFIG);
    }
  }
  return {
    mean,
    stddev: Math.sqrt(variance),
  };
}

function find_track_slots_hours(
  slots: Map<string, Map<number, number>>,
  track: string,
): number {
  const direct = slots.get(track);
  if (direct) {
    let sum = 0;
    for (const value of direct.values()) sum += value;
    return sum;
  }
  const fallback = slots.get("unassigned");
  if (!fallback) return 0;
  let sum = 0;
  for (const value of fallback.values()) sum += value;
  return sum;
}

function track_effort(tasks: Task[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const task of tasks) {
    const track = normalize_track(task.track);
    out.set(track, (out.get(track) ?? 0) + effort_or_default(task, DEFAULT_ESTIMATION_CONFIG));
  }
  return out;
}

/**
 * Evaluates delivery feasibility from scope, dependencies, capacity, and schedule simulation.
 * [SPEC: Scheduler v2.0 §9]
 */
export function analyze_feasibility(
  deliveryId: string,
  graph: TaskGraph,
  today: string | Date,
): FeasibilityResult {
  const delivery = graph.deliveries.get(deliveryId);
  if (!delivery) {
    throw new Error(`Delivery '${deliveryId}' not found.`);
  }

  const include = new Set(delivery.scope.include);
  for (const excluded of delivery.scope.exclude) {
    include.delete(excluded);
  }
  const scope_tasks = Array.from(include)
    .map((id) => graph.nodes.get(id))
    .filter((task): task is Task => Boolean(task));

  const subgraph = extract_subgraph(
    graph,
    scope_tasks.map((task) => task.id),
  );
  const external_deps = find_external_dependencies(subgraph, graph);

  const done_tasks = scope_tasks.filter((task) => task.status === "done");
  const remaining_tasks = scope_tasks.filter(
    (task) => task.status !== "done" && task.status !== "canceled",
  );

  const total_effort = sumTaskEffort(remaining_tasks);
  const pert = sumPert(remaining_tasks);
  const cpm = compute_critical_path(delivery, graph);
  const ledger = build_capacity_ledger(delivery, graph.resources, today);
  const simulation = simulate_schedule(remaining_tasks, graph, delivery, today);

  const tracks = new Set(remaining_tasks.map((task) => normalize_track(task.track)));
  const capacity_by_track: Record<string, number> = {};
  for (const track of tracks) {
    capacity_by_track[track] = find_track_slots_hours(ledger.slots, track);
  }
  const total_capacity = Object.values(capacity_by_track).reduce((sum, value) => sum + value, 0);

  const budget_hours = delivery.budget.engineering_hours ?? Number.POSITIVE_INFINITY;
  const budget_cost = delivery.budget.cost_usd ?? Number.POSITIVE_INFINITY;
  const total_cost = remaining_tasks.reduce((sum, task) => sum + (task.resources?.cost_usd ?? 0), 0);

  let feasible = true;
  const risks: FeasibilityRisk[] = [];

  if (total_effort > budget_hours) {
    feasible = false;
    risks.push({
      type: "budget_exceeded",
      message: `Required ${total_effort.toFixed(1)}h exceeds budget ${budget_hours.toFixed(1)}h.`,
      overage_hours: total_effort - budget_hours,
    });
  }

  if (total_cost > budget_cost) {
    feasible = false;
    risks.push({
      type: "cost_budget_exceeded",
      message: `Required $${total_cost.toFixed(2)} exceeds budget $${budget_cost.toFixed(2)}.`,
      overage_cost_usd: total_cost - budget_cost,
    });
  }

  if (total_effort > total_capacity) {
    feasible = false;
    risks.push({
      type: "capacity_exceeded",
      message: `Required ${total_effort.toFixed(1)}h exceeds capacity ${total_capacity.toFixed(1)}h.`,
      overage_hours: total_effort - total_capacity,
    });
  }

  if (simulation.error) {
    feasible = false;
    risks.push({
      type: "schedule_overflow",
      message: `Simulation overflow while scheduling task ${simulation.error.task}.`,
      tasks: [simulation.error.task],
    });
  }

  if (delivery.target_date && simulation.projected_completion && simulation.projected_completion > delivery.target_date) {
    feasible = false;
    risks.push({
      type: "schedule_exceeded",
      message: `Projected ${simulation.projected_completion} exceeds target ${delivery.target_date}.`,
      overage_days: business_days(delivery.target_date, simulation.projected_completion),
    });
  }

  const effort_by_track = track_effort(remaining_tasks);
  for (const [track, effort] of effort_by_track.entries()) {
    const capacity = capacity_by_track[track] ?? 0;
    if (capacity <= 0) continue;
    const utilization = effort / capacity;
    if (utilization > 0.85) {
      risks.push({
        type: "high_utilization",
        message: `Track '${track}' at ${Math.round(utilization * 100)}% utilization.`,
        track,
        utilization,
      });
    }
  }

  if (external_deps.length > 0) {
    risks.push({
      type: "external_dependencies",
      message: `${external_deps.length} tasks depend on work outside this delivery.`,
      tasks: external_deps,
    });
  }

  const buffer_days =
    delivery.target_date && simulation.projected_completion
      ? business_days(simulation.projected_completion, delivery.target_date)
      : null;

  return {
    delivery: deliveryId,
    status: feasible ? "FEASIBLE" : "NOT_FEASIBLE",
    risks,
    summary: {
      total_tasks: scope_tasks.length,
      completed: done_tasks.length,
      remaining: remaining_tasks.length,
      effort_hours: {
        required: total_effort,
        budget: budget_hours,
      },
      capacity_hours: {
        available: total_capacity,
        by_track: capacity_by_track,
      },
      pert,
      dates: {
        target: delivery.target_date,
        projected: simulation.projected_completion,
        buffer_days,
      },
      critical_path: cpm.critical_path,
      critical_path_hours: cpm.project_duration_hours,
    },
    simulation,
  };
}
