import type { CoopConfig } from "../models/config";
import type { Task } from "../models/task";
import type { TaskStatus } from "../models/enums";
import { isTaskStatus, resolveTaskTransitions, VALID_TASK_TRANSITIONS } from "../state/machine";
import type { ValidationError } from "./types";

export const VALID_TRANSITIONS = VALID_TASK_TRANSITIONS;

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
  const allowed = VALID_TASK_TRANSITIONS.get(fromStatus);
  return Boolean(allowed?.has(toStatus));
}

export function validateTransition(
  task: Task,
  toStatus: TaskStatus,
  context: TransitionValidationContext = {},
): ValidationError[] {
  const issues: ValidationError[] = [];
  const fromStatus = task.status;
  const transitions = resolveTaskTransitions(context.config);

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
