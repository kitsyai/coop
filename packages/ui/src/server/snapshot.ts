import fs from "node:fs";

import {
  IndexManager,
  analyze_feasibility,
  resolve_project,
  compute_velocity,
  detect_delivery_risks,
  load_completed_runs,
  type Delivery,
  type Task,
  type TaskGraph
} from "@kitsy/coop-core";

import type { UiCapacityProfile, UiDelivery, UiSnapshot, UiTask } from "../types";

type TasksIndexRow = {
  readiness?: string;
  depth?: number;
};

type CapacityIndexProfile = {
  id?: string;
  type?: string;
  members?: number;
  total_weekly_hours?: number;
  effective_weekly_hours?: number;
};

function readJsonFile<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as T;
}

function percent(part: number, whole: number): number {
  if (whole <= 0) return 0;
  return Number(((part / whole) * 100).toFixed(1));
}

function activeScope(delivery: Delivery, graph: TaskGraph) {
  const include = new Set(delivery.scope.include);
  for (const excluded of delivery.scope.exclude) include.delete(excluded);
  return Array.from(include)
    .map((id) => graph.nodes.get(id))
    .filter((task): task is Task => Boolean(task));
}

function deliveryHealth(status: string, riskCount: number): "healthy" | "warning" | "at-risk" {
  if (status !== "FEASIBLE" || riskCount >= 3) return "at-risk";
  if (riskCount > 0) return "warning";
  return "healthy";
}

function buildBurndown(deliveryTaskIds: Set<string>, runs: ReturnType<typeof load_completed_runs>, currentRemaining: number) {
  const seen = new Set<string>();
  const daily = new Map<string, number>();

  for (const run of runs) {
    const taskId = String(run.task ?? "");
    if (!deliveryTaskIds.has(taskId) || seen.has(taskId)) continue;
    seen.add(taskId);
    const completed = typeof run.completed === "string" ? run.completed : typeof run.started === "string" ? run.started : null;
    if (!completed) continue;
    const label = completed.slice(0, 10);
    daily.set(label, (daily.get(label) ?? 0) + 1);
  }

  const total = deliveryTaskIds.size;
  let remaining = total;
  const points = [{ label: "Start", remaining }];
  for (const label of Array.from(daily.keys()).sort((a, b) => a.localeCompare(b))) {
    remaining = Math.max(0, remaining - (daily.get(label) ?? 0));
    points.push({ label, remaining });
  }
  if (points[points.length - 1]?.remaining !== currentRemaining) {
    points.push({ label: "Now", remaining: currentRemaining });
  }
  return points;
}

function loadGraph(coopDir: string): TaskGraph {
  const manager = new IndexManager(coopDir);
  const indexed = manager.load_indexed_graph();
  if (!indexed || manager.is_stale()) {
    return manager.build_full_index();
  }
  return indexed;
}

export function readCoopSnapshot(repoRoot: string, today = new Date().toISOString().slice(0, 10)): UiSnapshot {
  const project = resolve_project(repoRoot, {
    project: process.env.COOP_PROJECT_ID,
    require: true,
  });
  const coopDir = project.root;
  if (!fs.existsSync(coopDir)) {
    throw new Error(`Missing COOP project directory at ${coopDir}. Run 'coop init' and 'coop index rebuild' first.`);
  }

  const manager = new IndexManager(coopDir);
  const graph = loadGraph(coopDir);
  const tasksIndex = readJsonFile<Record<string, TasksIndexRow>>(manager.tasksPath, {});
  const capacityIndex = readJsonFile<{ profiles?: Record<string, CapacityIndexProfile> }>(manager.capacityPath, {});
  const runs = load_completed_runs(coopDir);
  const velocity = compute_velocity(runs, 4, { today, graph });

  const deliveryMembership = new Map<string, string[]>();
  for (const delivery of graph.deliveries.values()) {
    for (const task of activeScope(delivery, graph)) {
      const ids = deliveryMembership.get(task.id) ?? [];
      ids.push(delivery.id);
      deliveryMembership.set(task.id, ids);
    }
  }

  const tasks: UiTask[] = Array.from(graph.nodes.values())
    .map((task) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority ?? null,
      track: task.track ?? null,
      assignee: task.assignee ?? null,
      readiness: tasksIndex[task.id]?.readiness ?? "unknown",
      depth: Number(tasksIndex[task.id]?.depth ?? 0),
      dependsOn: [...(graph.forward.get(task.id) ?? new Set<string>())].sort((a, b) => a.localeCompare(b)),
      blocks: [...(graph.reverse.get(task.id) ?? new Set<string>())].sort((a, b) => a.localeCompare(b)),
      deliveryIds: (deliveryMembership.get(task.id) ?? []).sort((a, b) => a.localeCompare(b)),
      riskLevel: task.risk?.level ?? null
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const statusCounts = Array.from(
    tasks.reduce((map, task) => map.set(task.status, (map.get(task.status) ?? 0) + 1), new Map<string, number>()).entries()
  )
    .map(([status, count]) => ({ status, count }))
    .sort((a, b) => a.status.localeCompare(b.status));

  const deliveries: UiDelivery[] = Array.from(graph.deliveries.values())
    .map((delivery) => {
      const scopedTasks = activeScope(delivery, graph);
      const taskIds = new Set(scopedTasks.map((task) => task.id));
      const completedTasks = scopedTasks.filter((task) => task.status === "done").length;
      const remainingTasks = scopedTasks.filter((task) => task.status !== "done" && task.status !== "canceled").length;
      const feasibility = analyze_feasibility(delivery.id, graph, today);
      const risks = detect_delivery_risks(delivery, graph, velocity, { today });
      return {
        id: delivery.id,
        name: delivery.name,
        status: delivery.status,
        targetDate: delivery.target_date,
        projectedDate: feasibility.summary.dates.projected,
        health: deliveryHealth(feasibility.status, risks.length),
        completionPercent: percent(completedTasks, scopedTasks.length),
        totalTasks: scopedTasks.length,
        completedTasks,
        remainingTasks,
        requiredHours: Number(feasibility.summary.effort_hours.required.toFixed(1)),
        budgetHours:
          Number.isFinite(feasibility.summary.effort_hours.budget) ? Number(feasibility.summary.effort_hours.budget.toFixed(1)) : null,
        riskMessages: risks.map((risk) => risk.message),
        criticalPath: [...feasibility.summary.critical_path],
        utilization: feasibility.simulation.utilization_by_track.map((entry) => ({
          track: entry.track,
          allocatedHours: Number(entry.allocated_hours.toFixed(1)),
          capacityHours: Number(entry.capacity_hours.toFixed(1)),
          utilization: Number((entry.utilization * 100).toFixed(1))
        })),
        burndown: buildBurndown(taskIds, runs, remainingTasks)
      } satisfies UiDelivery;
    })
    .sort((a, b) => a.id.localeCompare(b.id));

  const capacityProfiles: UiCapacityProfile[] = Object.values(capacityIndex.profiles ?? {})
    .map((profile) => ({
      id: profile.id ?? "unknown",
      type: profile.type ?? "unknown",
      totalWeeklyHours: typeof profile.total_weekly_hours === "number" ? profile.total_weekly_hours : null,
      effectiveWeeklyHours: typeof profile.effective_weekly_hours === "number" ? profile.effective_weekly_hours : null,
      members: typeof profile.members === "number" ? profile.members : null
    }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const edges = Array.from(graph.forward.entries())
    .flatMap(([taskId, deps]) => Array.from(deps).map((dep) => ({ from: dep, to: taskId })))
    .sort((a, b) => `${a.from}:${a.to}`.localeCompare(`${b.from}:${b.to}`));

  return {
    generatedAt: new Date().toISOString(),
    repoRoot: project.repo_root,
    statusCounts,
    velocity: {
      completedRuns: velocity.completed_runs,
      tasksPerWeek: Number(velocity.tasks_completed_per_week.toFixed(2)),
      hoursPerWeek: Number(velocity.hours_delivered_per_week.toFixed(2)),
      accuracyRatio: Number((velocity.accuracy_ratio ?? 0).toFixed(2)),
      trend: velocity.trend,
      points: velocity.points.map((point) => ({
        label: point.week_start,
        tasksCompleted: point.completed_tasks,
        hoursDelivered: Number(point.delivered_hours.toFixed(2))
      }))
    },
    tasks,
    deliveries,
    graph: {
      nodes: tasks.map((task) => ({
        id: task.id,
        title: task.title,
        status: task.status,
        track: task.track,
        depth: task.depth
      })),
      edges
    },
    capacityProfiles
  };
}
