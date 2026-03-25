import type { Task } from "../models/task";
import type { ValidationError } from "./types";

export interface TrackWip {
  inProgress: number;
  limit: number;
}

export interface SemanticValidationContext {
  taskStatuses?: Map<string, Task["status"]> | Record<string, Task["status"]>;
  trackWip?: Map<string, TrackWip> | Record<string, TrackWip>;
  deliveryByTaskId?: Map<string, string> | Record<string, string>;
  linkedSpikeTaskIds?: Set<string>;
}

function error(field: string, rule: string, message: string): ValidationError {
  return { level: "error", field, rule, message };
}

function warning(field: string, rule: string, message: string): ValidationError {
  return { level: "warning", field, rule, message };
}

function asMap<T>(value?: Map<string, T> | Record<string, T>): Map<string, T> {
  if (!value) {
    return new Map();
  }
  if (value instanceof Map) {
    return new Map(value);
  }
  return new Map(Object.entries(value));
}

function isNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function validateSemantic(task: Task, context: SemanticValidationContext = {}): ValidationError[] {
  const issues: ValidationError[] = [];

  const estimate = task.estimate;
  if (estimate) {
    const hasOptimistic = isNumber(estimate.optimistic_hours);
    const hasExpected = isNumber(estimate.expected_hours);
    const hasPessimistic = isNumber(estimate.pessimistic_hours);
    const count = Number(hasOptimistic) + Number(hasExpected) + Number(hasPessimistic);

    if (count !== 3) {
      issues.push(
        error(
          "estimate",
          "sem.estimate_all_three_or_none",
          "Estimate must include optimistic_hours, expected_hours, and pessimistic_hours together.",
        ),
      );
    } else if (
      estimate.optimistic_hours > estimate.expected_hours ||
      estimate.expected_hours > estimate.pessimistic_hours
    ) {
      issues.push(
        error(
          "estimate",
          "sem.estimate_order",
          "Estimate values must satisfy optimistic <= expected <= pessimistic.",
        ),
      );
    }
  }

  if (task.resources) {
    const numericFields: Array<keyof NonNullable<Task["resources"]>> = [
      "human_hours",
      "ai_tokens",
      "compute_gpu_hours",
      "cost_usd",
    ];
    for (const field of numericFields) {
      const value = task.resources[field];
      if (value !== undefined && (!isNumber(value) || value < 0)) {
        issues.push(
          error("resources", "sem.resources_non_negative", `Resource field '${field}' must be non-negative.`),
        );
      }
    }
  }

  if (task.time?.planned_hours !== undefined && task.time.logs) {
    const plannedTotal = task.time.logs
      .filter((entry) => entry.kind === "planned")
      .reduce((sum, entry) => sum + entry.hours, 0);
    if (plannedTotal > 0 && plannedTotal !== task.time.planned_hours) {
      issues.push(
        warning(
          "time.planned_hours",
          "sem.time_planned_mismatch",
          `Task planned_hours (${task.time.planned_hours}) does not match total planned logs (${plannedTotal}).`,
        ),
      );
    }
  }

  const taskStatuses = asMap(context.taskStatuses);
  if (task.status === "done" && (task.depends_on?.length ?? 0) > 0) {
    const unresolved = (task.depends_on ?? []).filter((depId) => taskStatuses.get(depId) !== "done");
    if (unresolved.length > 0) {
      issues.push(
        warning(
          "status",
          "sem.done_with_pending_dependencies",
          `Task is done but has pending dependencies: ${unresolved.join(", ")}.`,
        ),
      );
    }
  }

  if (task.status === "in_progress" && task.track) {
    const trackWip = asMap(context.trackWip);
    const stats = trackWip.get(task.track);
    if (stats && stats.limit >= 0 && stats.inProgress > stats.limit) {
      issues.push(
        warning(
          "track",
          "sem.track_wip_exceeded",
          `Track '${task.track}' WIP limit exceeded (${stats.inProgress}/${stats.limit}).`,
        ),
      );
    }
  }

  const deliveryByTaskId = asMap(context.deliveryByTaskId);
  const scopedDelivery = deliveryByTaskId.get(task.id);
  if (scopedDelivery && task.delivery !== scopedDelivery) {
    issues.push(
      warning(
        "delivery",
        "sem.delivery_scope_mismatch",
        `Task is scoped to delivery '${scopedDelivery}' but has delivery='${task.delivery ?? "null"}'.`,
      ),
    );
  }

  if (task.complexity === "unknown") {
    const linkedSpikeTaskIds = context.linkedSpikeTaskIds ?? new Set<string>();
    if (!linkedSpikeTaskIds.has(task.id)) {
      issues.push(
        warning(
          "complexity",
          "sem.complexity_unknown_without_spike",
          "Task has complexity=unknown without a linked spike task.",
        ),
      );
    }
  }

  return issues;
}
