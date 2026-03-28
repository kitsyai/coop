import type { CoopConfig } from "../models/config";
import type { Task } from "../models/task";
import type { TaskStatus } from "../models/enums";
import type { ValidationError } from "./types";

export const VALID_TRANSITIONS: Map<TaskStatus, Set<TaskStatus>> = new Map([
  ["todo", new Set(["in_progress", "blocked", "canceled"])],
  ["blocked", new Set(["todo"])],
  ["in_progress", new Set(["in_review", "blocked", "todo", "canceled"])],
  ["in_review", new Set(["done", "todo", "blocked"])],
  ["done", new Set()],
  ["canceled", new Set(["todo"])],
]);

export interface TransitionValidationContext {
  actor?: string;
  dependencyStatuses?: Map<string, TaskStatus> | Record<string, TaskStatus>;
  config?: CoopConfig | Record<string, unknown>;
}

function error(field: string, rule: string, message: string): ValidationError {
  return { level: "error", field, rule, message };
}

function asMap(value?: Map<string, TaskStatus> | Record<string, TaskStatus>): Map<string, TaskStatus> {
  if (!value) {
    return new Map();
  }
  if (value instanceof Map) {
    return new Map(value);
  }
  return new Map(Object.entries(value));
}

export function validate_transition(fromStatus: TaskStatus, toStatus: TaskStatus): boolean {
  const allowed = VALID_TRANSITIONS.get(fromStatus);
  return Boolean(allowed?.has(toStatus));
}

function isTaskStatus(value: unknown): value is TaskStatus {
  return typeof value === "string" && VALID_TRANSITIONS.has(value as TaskStatus);
}

function resolveTransitionMap(config?: CoopConfig | Record<string, unknown>): Map<TaskStatus, Set<TaskStatus>> {
  const resolved = new Map(Array.from(VALID_TRANSITIONS.entries(), ([from, to]) => [from, new Set(to)]));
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
    if (!isTaskStatus(from) || !Array.isArray(to)) {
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

export function validateTransition(
  task: Task,
  toStatus: TaskStatus,
  context: TransitionValidationContext = {},
): ValidationError[] {
  const issues: ValidationError[] = [];
  const fromStatus = task.status;
  const transitions = resolveTransitionMap(context.config);

  if (!(transitions.get(fromStatus)?.has(toStatus) ?? false)) {
    const allowed = Array.from(transitions.get(fromStatus) ?? []);
    issues.push(
      error(
        "status",
        "transition.valid_path",
        `Invalid transition ${fromStatus} -> ${toStatus}. Allowed: ${allowed.join(", ") || "none"}.`,
      ),
    );
    return issues;
  }

  if (fromStatus === "in_review" && toStatus === "done" && task.governance?.approval_required) {
    const reviewer = task.governance.reviewer;
    if (!reviewer || context.actor !== reviewer) {
      issues.push(
        error(
          "governance.reviewer",
          "transition.approval_required_reviewer",
          "Approval-required transition in_review -> done must be performed by the configured reviewer.",
        ),
      );
    }
  }

  if (fromStatus === "blocked" && toStatus === "todo") {
    const dependencyStatuses = asMap(context.dependencyStatuses);
    const unresolved = (task.depends_on ?? []).filter((depId) => dependencyStatuses.get(depId) !== "done");
    if (unresolved.length > 0) {
      issues.push(
        error(
          "depends_on",
          "transition.blocked_to_todo_dependencies_done",
          `blocked -> todo requires all dependencies done. Pending: ${unresolved.join(", ")}.`,
        ),
      );
    }
  }

  return issues;
}
