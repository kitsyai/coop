import type { CoopConfig } from "../models/config";
import type { CoopEventEmitter } from "../events/emitter";
import type { TaskStatus } from "../models/enums";
import type { Task } from "../models/task";

export type TransitionContext = {
  actor?: string;
  dependencyStatuses?: Map<string, TaskStatus> | Record<string, TaskStatus>;
  config?: CoopConfig | Record<string, unknown>;
  now?: string | Date;
  eventEmitter?: CoopEventEmitter;
};

export type TransitionResult = {
  success: boolean;
  task: Task;
  error?: string;
};

export const VALID_TASK_TRANSITIONS: Map<TaskStatus, Set<TaskStatus>> = new Map([
  ["todo", new Set<TaskStatus>(["in_progress", "blocked", "canceled"])],
  ["blocked", new Set<TaskStatus>(["todo", "in_progress", "canceled"])],
  ["in_progress", new Set<TaskStatus>(["in_review", "blocked", "todo", "canceled"])],
  ["in_review", new Set<TaskStatus>(["done", "todo", "blocked", "canceled"])],
  ["done", new Set<TaskStatus>(["todo", "blocked", "canceled"])],
  ["canceled", new Set<TaskStatus>(["todo", "blocked"])],
]);

export function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && VALID_TASK_TRANSITIONS.has(value as TaskStatus);
}

export function cloneTaskTransitions(): Map<TaskStatus, Set<TaskStatus>> {
  return new Map(Array.from(VALID_TASK_TRANSITIONS.entries(), ([from, targets]) => [from, new Set(targets)]));
}

export function resolveTaskTransitions(config?: CoopConfig | Record<string, unknown>): Map<TaskStatus, Set<TaskStatus>> {
  const resolved = cloneTaskTransitions();
  const rawWorkflow =
    config && typeof config === "object" && !Array.isArray(config) && typeof (config as Record<string, unknown>).workflow === "object"
      ? ((config as Record<string, unknown>).workflow as Record<string, unknown>)
      : null;
  const rawTransitions =
    rawWorkflow && typeof rawWorkflow.task_transitions === "object" && rawWorkflow.task_transitions !== null && !Array.isArray(rawWorkflow.task_transitions)
      ? (rawWorkflow.task_transitions as Record<string, unknown>)
      : null;
  if (!rawTransitions) {
    return resolved;
  }

  for (const [from, to] of Object.entries(rawTransitions)) {
    if (!isTaskStatus(from)) {
      continue;
    }
    if (!Array.isArray(to)) {
      continue;
    }
    const allowed = new Set<TaskStatus>();
    for (const entry of to) {
      if (isTaskStatus(entry)) {
        allowed.add(entry);
      }
    }
    resolved.set(from, allowed);
  }
  return resolved;
}

export function validateResolvedTaskTransitions(transitions: Map<TaskStatus, Set<TaskStatus>>): string[] {
  const errors: string[] = [];
  for (const status of VALID_TASK_TRANSITIONS.keys()) {
    const targets = transitions.get(status);
    if (!targets || targets.size === 0) {
      errors.push(`Task status '${status}' cannot have zero outbound transitions.`);
    }
  }
  return errors;
}

function toStatusMap(
  value?: Map<string, TaskStatus> | Record<string, TaskStatus>,
): Map<string, TaskStatus> {
  if (!value) return new Map();
  if (value instanceof Map) return new Map(value);
  return new Map(Object.entries(value));
}

function toIsoDate(now?: string | Date): string {
  if (typeof now === "string") {
    return now;
  }
  const date = now instanceof Date ? now : new Date();
  return date.toISOString().slice(0, 10);
}

function toIsoTimestamp(now?: string | Date): string {
  if (typeof now === "string") {
    if (now.includes("T")) return now;
    return `${now}T00:00:00.000Z`;
  }
  const date = now instanceof Date ? now : new Date();
  return date.toISOString();
}

function validateGovernanceAndDeps(
  task: Task,
  targetStatus: TaskStatus,
  context: TransitionContext,
): string | null {
  if (task.status === "in_review" && targetStatus === "done" && task.governance?.approval_required) {
    const reviewer = task.governance.reviewer;
    if (!reviewer || context.actor !== reviewer) {
      return "Approval-required transition in_review -> done must be performed by the configured reviewer.";
    }
  }

  if (task.status === "blocked" && targetStatus === "todo") {
    const depStatuses = toStatusMap(context.dependencyStatuses);
    const unresolved = (task.depends_on ?? []).filter((depId) => {
      const status = depStatuses.get(depId);
      return status !== "done" && status !== "canceled";
    });
    if (unresolved.length > 0) {
      return `blocked -> todo requires all dependencies resolved. Pending: ${unresolved.join(", ")}.`;
    }
  }

  return null;
}

export function transition(task: Task, targetStatus: TaskStatus, context: TransitionContext = {}): TransitionResult {
  const allowed = resolveTaskTransitions(context.config).get(task.status) ?? new Set<TaskStatus>();
  if (!allowed.has(targetStatus)) {
    return {
      success: false,
      task,
      error: `Invalid transition ${task.status} -> ${targetStatus}. Allowed: ${
        Array.from(allowed).join(", ") || "none"
      }.`,
    };
  }

  const governanceError = validateGovernanceAndDeps(task, targetStatus, context);
  if (governanceError) {
    return {
      success: false,
      task,
      error: governanceError,
    };
  }

  const nextTask: Task = {
    ...task,
    status: targetStatus,
    updated: toIsoDate(context.now),
  };

  if (targetStatus !== task.status) {
    context.eventEmitter?.emit({
      type: "task.transitioned",
      timestamp: toIsoTimestamp(context.now),
      payload: {
        task_id: task.id,
        from: task.status,
        to: targetStatus,
        actor: context.actor,
      },
    });
  }

  return {
    success: true,
    task: nextTask,
  };
}
