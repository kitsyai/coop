import type { TaskStatus } from "../models/enums";
import type { Task } from "../models/task";

export type TaskTransitionedEvent = {
  type: "task.transitioned";
  automated: true;
  task_id: string;
  from: TaskStatus;
  to: TaskStatus;
  reason: string;
};

export type AutoTransitionResult = {
  should_transition: boolean;
  target_status?: TaskStatus;
  event?: TaskTransitionedEvent;
};

type DependencyStatuses = Map<string, TaskStatus> | Record<string, TaskStatus>;

function toStatusMap(value?: DependencyStatuses): Map<string, TaskStatus> {
  if (!value) return new Map();
  if (value instanceof Map) return new Map(value);
  return new Map(Object.entries(value));
}

function unresolvedDependencies(task: Task, dependencyStatuses?: DependencyStatuses): string[] {
  const statuses = toStatusMap(dependencyStatuses);
  return (task.depends_on ?? []).filter((depId) => {
    const status = statuses.get(depId);
    return status !== "done" && status !== "canceled";
  });
}

export function check_blocked(task: Task, dependencyStatuses?: DependencyStatuses): AutoTransitionResult {
  if (task.status === "done" || task.status === "canceled" || task.status === "blocked") {
    return { should_transition: false };
  }

  const unresolved = unresolvedDependencies(task, dependencyStatuses);
  if (unresolved.length === 0) {
    return { should_transition: false };
  }

  return {
    should_transition: true,
    target_status: "blocked",
    event: {
      type: "task.transitioned",
      automated: true,
      task_id: task.id,
      from: task.status,
      to: "blocked",
      reason: `Unresolved dependencies detected: ${unresolved.join(", ")}.`,
    },
  };
}

export function check_unblocked(task: Task, dependencyStatuses?: DependencyStatuses): AutoTransitionResult {
  if (task.status !== "blocked") {
    return { should_transition: false };
  }

  const unresolved = unresolvedDependencies(task, dependencyStatuses);
  if (unresolved.length > 0) {
    return { should_transition: false };
  }

  return {
    should_transition: true,
    target_status: "todo",
    event: {
      type: "task.transitioned",
      automated: true,
      task_id: task.id,
      from: "blocked",
      to: "todo",
      reason: "All dependencies are resolved.",
    },
  };
}
