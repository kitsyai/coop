import type { TaskGraph } from "../graph/types";
import type { Delivery } from "../models/delivery";
import type { HumanResource } from "../models/resource";
import type { Task } from "../models/task";
import { analyze_feasibility, type FeasibilityResult } from "./feasibility";

export type WhatIfModification =
  | {
      kind: "without";
      task_id: string;
    }
  | {
      kind: "add_member";
      target: string;
      hours_per_week?: number;
    }
  | {
      kind: "target";
      target_date: string;
    }
  | {
      kind: "set_priority";
      task_id: string;
      priority: NonNullable<Task["priority"]>;
    };

export interface WhatIfBaseline {
  delivery_id: string;
  graph: TaskGraph;
  today: string | Date;
}

export interface ComparisonRow {
  metric: string;
  original: string;
  scenario: string;
  delta: string;
}

export interface ComparisonResult {
  delivery: string;
  label: string;
  baseline: FeasibilityResult;
  scenario: FeasibilityResult;
  rows: ComparisonRow[];
}

function asDate(value: string | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`Invalid date '${value}'.`);
  }
  return parsed;
}

function calendar_days(from: string, to: string): number {
  const start = asDate(from);
  const end = asDate(to);
  return Math.round((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000));
}

function signed_number(value: number, suffix = ""): string {
  if (!Number.isFinite(value) || value === 0) return "-";
  return `${value > 0 ? "+" : ""}${value}${suffix}`;
}

function signed_hours(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "-";
  return `${value > 0 ? "+" : ""}${value.toFixed(1)}h`;
}

function format_hours(value: number): string {
  if (!Number.isFinite(value)) return "unbounded";
  return `${value.toFixed(1)}h`;
}

function format_headroom(result: FeasibilityResult): string {
  const budget = result.summary.effort_hours.budget;
  if (!Number.isFinite(budget)) return "unbounded";
  return `${(budget - result.summary.effort_hours.required).toFixed(1)}h`;
}

function modification_label(modification: WhatIfModification): string {
  switch (modification.kind) {
    case "without":
      return `--without ${modification.task_id}`;
    case "add_member":
      return `--add-member ${modification.target}`;
    case "target":
      return `--target ${modification.target_date}`;
    case "set_priority":
      return `--set ${modification.task_id}:priority=${modification.priority}`;
  }
}

function build_rows(baseline: FeasibilityResult, scenario: FeasibilityResult): ComparisonRow[] {
  const baselineTarget = baseline.summary.dates.target ?? "-";
  const scenarioTarget = scenario.summary.dates.target ?? "-";
  const baselineProjected = baseline.summary.dates.projected ?? "-";
  const scenarioProjected = scenario.summary.dates.projected ?? "-";
  const baselineHeadroom =
    Number.isFinite(baseline.summary.effort_hours.budget)
      ? baseline.summary.effort_hours.budget - baseline.summary.effort_hours.required
      : Number.NaN;
  const scenarioHeadroom =
    Number.isFinite(scenario.summary.effort_hours.budget)
      ? scenario.summary.effort_hours.budget - scenario.summary.effort_hours.required
      : Number.NaN;

  return [
    {
      metric: "Target date",
      original: baselineTarget,
      scenario: scenarioTarget,
      delta:
        baseline.summary.dates.target && scenario.summary.dates.target
          ? signed_number(calendar_days(baseline.summary.dates.target, scenario.summary.dates.target), " days")
          : "-",
    },
    {
      metric: "Projected date",
      original: baselineProjected,
      scenario: scenarioProjected,
      delta:
        baseline.summary.dates.projected && scenario.summary.dates.projected
          ? signed_number(
              calendar_days(baseline.summary.dates.projected, scenario.summary.dates.projected),
              " days",
            )
          : "-",
    },
    {
      metric: "Effort (hours)",
      original: format_hours(baseline.summary.effort_hours.required),
      scenario: format_hours(scenario.summary.effort_hours.required),
      delta: signed_hours(scenario.summary.effort_hours.required - baseline.summary.effort_hours.required),
    },
    {
      metric: "Headroom",
      original: format_headroom(baseline),
      scenario: format_headroom(scenario),
      delta: signed_hours(scenarioHeadroom - baselineHeadroom),
    },
    {
      metric: "Critical path tasks",
      original: String(baseline.summary.critical_path.length),
      scenario: String(scenario.summary.critical_path.length),
      delta: signed_number(scenario.summary.critical_path.length - baseline.summary.critical_path.length),
    },
    {
      metric: "Status",
      original: baseline.status,
      scenario: scenario.status,
      delta: baseline.status === scenario.status ? "-" : `${baseline.status} -> ${scenario.status}`,
    },
  ];
}

function clone_graph(graph: TaskGraph): TaskGraph {
  return structuredClone(graph) as TaskGraph;
}

function resolve_delivery(graph: TaskGraph, deliveryId: string): Delivery {
  const delivery = graph.deliveries.get(deliveryId);
  if (!delivery) {
    throw new Error(`Delivery '${deliveryId}' not found.`);
  }
  return delivery;
}

function remove_task_and_exclusive_dependencies(graph: TaskGraph, delivery: Delivery, taskId: string): void {
  const scoped = new Set(delivery.scope.include);
  for (const excluded of delivery.scope.exclude) {
    scoped.delete(excluded);
  }
  if (!scoped.has(taskId)) {
    throw new Error(`Task '${taskId}' is not in delivery '${delivery.id}' scope.`);
  }

  const toRemove = new Set<string>([taskId]);
  const queue = [taskId];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current) continue;

    for (const dependencyId of graph.forward.get(current) ?? new Set<string>()) {
      if (!scoped.has(dependencyId) || toRemove.has(dependencyId)) continue;

      const dependents = graph.reverse.get(dependencyId) ?? new Set<string>();
      const hasRemainingDependent = Array.from(dependents).some(
        (dependentId) => scoped.has(dependentId) && !toRemove.has(dependentId),
      );
      if (hasRemainingDependent) continue;

      toRemove.add(dependencyId);
      queue.push(dependencyId);
    }
  }

  delivery.scope.include = delivery.scope.include.filter((id) => !toRemove.has(id));
  delivery.scope.exclude = delivery.scope.exclude.filter((id) => !toRemove.has(id));
}

function resolve_human_profile(graph: TaskGraph, delivery: Delivery, target: string): HumanResource {
  const direct = graph.resources.get(target);
  if (direct?.type === "human") {
    return direct;
  }

  const track = graph.tracks.get(target);
  if (track) {
    for (const profileId of track.capacity_profiles) {
      const profile = graph.resources.get(profileId);
      if (profile?.type === "human") {
        return profile;
      }
    }
  }

  for (const profileId of delivery.capacity_profiles) {
    const profile = graph.resources.get(profileId);
    if (profile?.type === "human") {
      return profile;
    }
  }

  throw new Error(`No human capacity profile found for '${target}'.`);
}

function add_member(graph: TaskGraph, delivery: Delivery, target: string, hoursPerWeek?: number): void {
  const profile = resolve_human_profile(graph, delivery, target);
  const defaultHours =
    hoursPerWeek ??
    profile.defaults?.hours_per_week ??
    profile.members[0]?.hours_per_week ??
    40;
  const nextMemberIndex = profile.members.length + 1;

  profile.members = [
    ...profile.members,
    {
      id: `what-if-${profile.id}-${nextMemberIndex}`,
      hours_per_week: defaultHours,
    },
  ];
  graph.resources.set(profile.id, profile);
}

function set_target(delivery: Delivery, targetDate: string): void {
  asDate(targetDate);
  delivery.target_date = targetDate;
}

function set_priority(graph: TaskGraph, taskId: string, priority: NonNullable<Task["priority"]>): void {
  const task = graph.nodes.get(taskId);
  if (!task) {
    throw new Error(`Task '${taskId}' not found.`);
  }
  task.priority = priority;
  graph.nodes.set(taskId, task);
}

function apply_modification(graph: TaskGraph, deliveryId: string, modification: WhatIfModification): void {
  const delivery = resolve_delivery(graph, deliveryId);

  switch (modification.kind) {
    case "without":
      remove_task_and_exclusive_dependencies(graph, delivery, modification.task_id);
      return;
    case "add_member":
      add_member(graph, delivery, modification.target, modification.hours_per_week);
      return;
    case "target":
      set_target(delivery, modification.target_date);
      graph.deliveries.set(delivery.id, delivery);
      return;
    case "set_priority":
      set_priority(graph, modification.task_id, modification.priority);
      return;
  }
}

/**
 * Runs a cloned-delivery feasibility analysis with one or more scenario modifications.
 * [SPEC: Scheduler v2.0 §9.2]
 */
export function analyze_what_if(
  baseline: WhatIfBaseline,
  modification: WhatIfModification | WhatIfModification[],
): ComparisonResult {
  const modifications = Array.isArray(modification) ? modification : [modification];
  if (modifications.length === 0) {
    throw new Error("At least one what-if modification is required.");
  }

  const baselineResult = analyze_feasibility(baseline.delivery_id, baseline.graph, baseline.today);
  const scenarioGraph = clone_graph(baseline.graph);
  for (const next of modifications) {
    apply_modification(scenarioGraph, baseline.delivery_id, next);
  }
  const scenarioResult = analyze_feasibility(baseline.delivery_id, scenarioGraph, baseline.today);

  return {
    delivery: baseline.delivery_id,
    label: modifications.map(modification_label).join(" "),
    baseline: baselineResult,
    scenario: scenarioResult,
    rows: build_rows(baselineResult, scenarioResult),
  };
}
