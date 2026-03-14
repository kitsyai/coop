import type { CoopConfig } from "../models/config";
import type { TaskEstimate, Task } from "../models/task";

const COMPLEXITY_FALLBACK_HOURS: Record<NonNullable<Task["complexity"]>, number> = {
  trivial: 1,
  small: 4,
  medium: 12,
  large: 32,
  unknown: Number.NaN,
};

function validateEstimateValue(value: number, field: keyof TaskEstimate): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`estimate.${field} must be a positive number.`);
  }
}

function complexity_fallback_hours(complexity: Task["complexity"] | undefined): number {
  if (!complexity) {
    throw new Error("Task effort cannot be computed: missing complexity and estimate.");
  }
  if (complexity === "unknown") {
    throw new Error("Task effort cannot be computed: complexity is 'unknown' and estimate is missing.");
  }
  return COMPLEXITY_FALLBACK_HOURS[complexity];
}

/**
 * Returns PERT expected effort from optimistic/expected/pessimistic triplet.
 * [SPEC: Scheduler v2.0 §4.2]
 */
export function pert_hours(estimate: TaskEstimate): number {
  validateEstimateValue(estimate.optimistic_hours, "optimistic_hours");
  validateEstimateValue(estimate.expected_hours, "expected_hours");
  validateEstimateValue(estimate.pessimistic_hours, "pessimistic_hours");
  return (estimate.optimistic_hours + 4 * estimate.expected_hours + estimate.pessimistic_hours) / 6;
}

/**
 * Returns PERT standard deviation used for uncertainty calculations.
 * [SPEC: Scheduler v2.0 §4.2]
 */
export function pert_stddev(estimate: TaskEstimate): number {
  validateEstimateValue(estimate.optimistic_hours, "optimistic_hours");
  validateEstimateValue(estimate.pessimistic_hours, "pessimistic_hours");
  return (estimate.pessimistic_hours - estimate.optimistic_hours) / 6;
}

/**
 * Resolves effective task effort from estimate/resources/fallback heuristics.
 * [SPEC: Scheduler v2.0 §4.1]
 */
export function task_effort_hours(task: Task): number {
  const humanHours = task.resources?.human_hours;
  if (typeof humanHours === "number" && Number.isFinite(humanHours)) {
    if (humanHours < 0) {
      throw new Error("resources.human_hours must be >= 0.");
    }
    return humanHours;
  }

  if (task.estimate) {
    return pert_hours(task.estimate);
  }

  return complexity_fallback_hours(task.complexity);
}

/**
 * Returns task effort with complexity-based defaults when explicit estimate is absent.
 * [SPEC: Scheduler v2.0 §4.1]
 */
export function effort_or_default(task: Task, config: CoopConfig): number {
  const humanHours = task.resources?.human_hours;
  if (typeof humanHours === "number" && Number.isFinite(humanHours)) {
    if (humanHours < 0) {
      throw new Error("resources.human_hours must be >= 0.");
    }
    return humanHours;
  }

  if (task.estimate) {
    return pert_hours(task.estimate);
  }

  const defaultComplexity = config.defaults?.task?.complexity;
  return complexity_fallback_hours(task.complexity ?? defaultComplexity);
}
