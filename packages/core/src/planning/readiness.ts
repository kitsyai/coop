import type { Task } from "../models/task";
import type { TaskGraph } from "../graph/types";

export type ReadinessState = "ready" | "blocked" | "in_progress" | "waiting_review" | "done";

export interface ReadinessPartitions {
  ready: Task[];
  blocked: Task[];
  in_progress: Task[];
  waiting_review: Task[];
  done: Task[];
}

export interface ReadinessTransitionEvent {
  type: "task.transitioned";
  task_id: string;
  from: "blocked";
  to: "todo";
  reason: string;
}

export interface ReadinessWarning {
  code: "todo_with_unresolved_dependencies";
  task_id: string;
  message: string;
}

export interface ReadinessComputation {
  readiness: Map<string, ReadinessState>;
  partitions: ReadinessPartitions;
  corrections: ReadinessTransitionEvent[];
  warnings: ReadinessWarning[];
}

function isResolvedDependencyStatus(status: Task["status"] | undefined): boolean {
  return status === "done" || status === "canceled";
}

export function compute_readiness(task: Task, graph: TaskGraph): ReadinessState {
  if (task.status === "done" || task.status === "canceled") {
    return "done";
  }
  if (task.status === "in_review") {
    return "waiting_review";
  }
  if (task.status === "in_progress") {
    return "in_progress";
  }

  for (const depId of task.depends_on ?? []) {
    const dep = graph.nodes.get(depId);
    if (!dep || !isResolvedDependencyStatus(dep.status)) {
      return "blocked";
    }
  }

  return "ready";
}

export function compute_all_readiness(graph: TaskGraph): Map<string, ReadinessState> {
  const readiness = new Map<string, ReadinessState>();
  for (const [taskId, task] of graph.nodes.entries()) {
    readiness.set(taskId, compute_readiness(task, graph));
  }
  return readiness;
}

export function partition_by_readiness(graph: TaskGraph): ReadinessPartitions {
  const partitions: ReadinessPartitions = {
    ready: [],
    blocked: [],
    in_progress: [],
    waiting_review: [],
    done: [],
  };

  for (const task of graph.nodes.values()) {
    const state = compute_readiness(task, graph);
    partitions[state].push(task);
  }

  return partitions;
}

export function compute_readiness_with_corrections(graph: TaskGraph): ReadinessComputation {
  const readiness = new Map<string, ReadinessState>();
  const corrections: ReadinessTransitionEvent[] = [];
  const warnings: ReadinessWarning[] = [];
  const partitions: ReadinessPartitions = {
    ready: [],
    blocked: [],
    in_progress: [],
    waiting_review: [],
    done: [],
  };

  for (const [taskId, task] of graph.nodes.entries()) {
    const state = compute_readiness(task, graph);
    readiness.set(taskId, state);
    partitions[state].push(task);

    if (task.status === "blocked" && state === "ready") {
      corrections.push({
        type: "task.transitioned",
        task_id: taskId,
        from: "blocked",
        to: "todo",
        reason: "All dependencies are resolved.",
      });
    }

    if (task.status === "todo" && state === "blocked") {
      const unresolved = (task.depends_on ?? []).filter((depId) => {
        const depTask = graph.nodes.get(depId);
        return !depTask || !isResolvedDependencyStatus(depTask.status);
      });
      warnings.push({
        code: "todo_with_unresolved_dependencies",
        task_id: taskId,
        message: `Task is todo but has unresolved dependencies: ${unresolved.join(", ")}.`,
      });
    }
  }

  return {
    readiness,
    partitions,
    corrections,
    warnings,
  };
}
