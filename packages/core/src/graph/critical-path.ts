import type { Delivery } from "../models/delivery";
import type { Task } from "../models/task";
import { effort_or_default } from "../planning/estimation";
import { extract_subgraph } from "./subgraph";
import type { TaskGraph } from "./types";

export interface CriticalPathTaskMetrics {
  id: string;
  ES: number;
  EF: number;
  LS: number;
  LF: number;
  slack: number;
  on_critical_path: boolean;
}

export interface CriticalPathResult {
  critical_path: string[];
  project_duration_hours: number;
  per_task: CriticalPathTaskMetrics[];
}

const DEFAULT_CONFIG = {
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
} as const;

const EPSILON = 1e-9;

function durationHours(task: Task): number {
  return effort_or_default(task, DEFAULT_CONFIG);
}

function rootsOf(graph: TaskGraph): string[] {
  const roots: string[] = [];
  for (const id of graph.nodes.keys()) {
    if ((graph.forward.get(id)?.size ?? 0) === 0) {
      roots.push(id);
    }
  }
  return roots;
}

function leavesOf(graph: TaskGraph): string[] {
  const leaves: string[] = [];
  for (const id of graph.nodes.keys()) {
    if ((graph.reverse.get(id)?.size ?? 0) === 0) {
      leaves.push(id);
    }
  }
  return leaves;
}

/**
 * Computes CPM earliest/latest times and slack over delivery-scoped task subgraph.
 * [SPEC: Scheduler v2.0 §6]
 */
export function compute_critical_path(delivery: Delivery, graph: TaskGraph): CriticalPathResult {
  const include = new Set(delivery.scope.include ?? []);
  for (const excluded of delivery.scope.exclude ?? []) {
    include.delete(excluded);
  }

  const subgraph = extract_subgraph(graph, [...include]);
  if (subgraph.nodes.size === 0) {
    return {
      critical_path: [],
      project_duration_hours: 0,
      per_task: [],
    };
  }

  const roots = new Set(rootsOf(subgraph));
  const leaves = new Set(leavesOf(subgraph));
  const es = new Map<string, number>();
  const ef = new Map<string, number>();
  const ls = new Map<string, number>();
  const lf = new Map<string, number>();
  const durations = new Map<string, number>();

  for (const taskId of subgraph.topological_order) {
    const task = subgraph.nodes.get(taskId);
    if (!task) continue;
    const duration = durationHours(task);
    durations.set(taskId, duration);

    let earliestStart = 0;
    if (!roots.has(taskId)) {
      const deps = [...(subgraph.forward.get(taskId) ?? new Set<string>())];
      earliestStart =
        deps.length === 0 ? 0 : Math.max(...deps.map((depId) => ef.get(depId) ?? 0));
    }

    es.set(taskId, earliestStart);
    ef.set(taskId, earliestStart + duration);
  }

  const project_duration_hours = Math.max(...[...leaves].map((id) => ef.get(id) ?? 0));
  const reverseTopo = [...subgraph.topological_order].reverse();

  for (const taskId of reverseTopo) {
    const duration = durations.get(taskId) ?? 0;
    let latestFinish = project_duration_hours;
    if (!leaves.has(taskId)) {
      const successors = [...(subgraph.reverse.get(taskId) ?? new Set<string>())];
      latestFinish =
        successors.length === 0 ? project_duration_hours : Math.min(...successors.map((id) => ls.get(id) ?? project_duration_hours));
    }

    lf.set(taskId, latestFinish);
    ls.set(taskId, latestFinish - duration);
  }

  const per_task: CriticalPathTaskMetrics[] = [];
  for (const id of subgraph.nodes.keys()) {
    const ES = es.get(id) ?? 0;
    const EF = ef.get(id) ?? 0;
    const LS = ls.get(id) ?? 0;
    const LF = lf.get(id) ?? 0;
    const slack = LS - ES;
    per_task.push({
      id,
      ES,
      EF,
      LS,
      LF,
      slack,
      on_critical_path: Math.abs(slack) <= EPSILON,
    });
  }

  per_task.sort((a, b) => {
    if (a.ES !== b.ES) return a.ES - b.ES;
    return a.id.localeCompare(b.id);
  });

  const critical_path = per_task.filter((task) => task.on_critical_path).map((task) => task.id);
  return {
    critical_path,
    project_duration_hours,
    per_task,
  };
}
