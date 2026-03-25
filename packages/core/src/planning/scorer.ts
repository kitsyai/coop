import type { CriticalPathResult } from "../graph/critical-path";
import { compute_readiness } from "./readiness";
import type { TaskGraph } from "../graph/types";
import type { CoopConfig } from "../models/config";
import type { Delivery } from "../models/delivery";
import type { ExecutorType, RiskLevel, TaskComplexity, TaskDeterminism, TaskPriority, TaskType } from "../models/enums";
import type { Task } from "../models/task";

interface ScoreWeights {
  priority: Record<TaskPriority, number>;
  urgency: {
    days_7: number;
    days_14: number;
    days_28: number;
  };
  dependency_unlock: {
    gte_5: number;
    gte_3: number;
    gte_1: number;
    transitive_cap: number;
  };
  critical_path: number;
  determinism: Record<TaskDeterminism, number>;
  executor_fit: {
    match: number;
    mismatch: number;
    ci_match: number;
  };
  type: Record<TaskType, number>;
  complexity_penalty: Record<TaskComplexity, number>;
  risk_penalty: Record<RiskLevel, number>;
}

export interface ScoreContext {
  deliveries?: Map<string, Delivery> | Delivery[];
  cpm?: CriticalPathResult;
  today?: string | Date;
  target_executor?: ExecutorType;
  track?: string;
  config?: CoopConfig;
}

export function effective_priority(task: Task, track?: string): TaskPriority {
  const candidate = track?.trim();
  if (candidate && task.priority_context?.[candidate]) {
    return task.priority_context[candidate]!;
  }
  return task.priority ?? "p2";
}

/**
 * Default readiness ranking weights used by `compute_score`.
 * [SPEC: Scheduler v2.0 §4.6]
 */
export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = {
  priority: {
    p0: 100,
    p1: 75,
    p2: 50,
    p3: 25,
  },
  urgency: {
    days_7: 40,
    days_14: 25,
    days_28: 10,
  },
  dependency_unlock: {
    gte_5: 30,
    gte_3: 20,
    gte_1: 10,
    transitive_cap: 15,
  },
  critical_path: 35,
  determinism: {
    high: 30,
    medium: 15,
    low: 0,
    experimental: -10,
  },
  executor_fit: {
    match: 15,
    mismatch: -15,
    ci_match: 10,
  },
  type: {
    bug: 10,
    spike: 5,
    feature: 0,
    chore: 0,
    epic: 0,
  },
  complexity_penalty: {
    trivial: 0,
    small: 0,
    medium: -10,
    large: -25,
    unknown: -40,
  },
  risk_penalty: {
    low: 0,
    medium: -10,
    high: -25,
    critical: -40,
  },
};

function asDate(value: string | Date): Date {
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`Invalid date '${value}'.`);
  }
  return parsed;
}

function calendar_days(today: string | Date, target: string): number {
  const from = asDate(today);
  const to = asDate(target);
  const millis = to.getTime() - from.getTime();
  return Math.floor(millis / (1000 * 60 * 60 * 24));
}

function toMap(deliveries: Map<string, Delivery> | Delivery[] | undefined): Map<string, Delivery> {
  if (!deliveries) return new Map<string, Delivery>();
  if (deliveries instanceof Map) return deliveries;
  return new Map(deliveries.map((delivery) => [delivery.id, delivery]));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function number_or_default(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function configured_weights(config: CoopConfig | undefined): ScoreWeights {
  const rawWeights = config?.scheduling?.weights;
  if (!isRecord(rawWeights)) {
    return DEFAULT_SCORE_WEIGHTS;
  }

  const priority: Record<string, unknown> = isRecord(rawWeights.priority) ? rawWeights.priority : {};
  const urgency: Record<string, unknown> = isRecord(rawWeights.urgency) ? rawWeights.urgency : {};
  const dependency_unlock: Record<string, unknown> = isRecord(rawWeights.dependency_unlock)
    ? rawWeights.dependency_unlock
    : {};
  const determinism: Record<string, unknown> = isRecord(rawWeights.determinism) ? rawWeights.determinism : {};
  const executor_fit: Record<string, unknown> = isRecord(rawWeights.executor_fit) ? rawWeights.executor_fit : {};
  const type: Record<string, unknown> = isRecord(rawWeights.type) ? rawWeights.type : {};
  const complexity_penalty: Record<string, unknown> = isRecord(rawWeights.complexity_penalty)
    ? rawWeights.complexity_penalty
    : {};
  const risk_penalty: Record<string, unknown> = isRecord(rawWeights.risk_penalty) ? rawWeights.risk_penalty : {};

  return {
    priority: {
      p0: number_or_default(priority.p0, DEFAULT_SCORE_WEIGHTS.priority.p0),
      p1: number_or_default(priority.p1, DEFAULT_SCORE_WEIGHTS.priority.p1),
      p2: number_or_default(priority.p2, DEFAULT_SCORE_WEIGHTS.priority.p2),
      p3: number_or_default(priority.p3, DEFAULT_SCORE_WEIGHTS.priority.p3),
    },
    urgency: {
      days_7: number_or_default(urgency.days_7, DEFAULT_SCORE_WEIGHTS.urgency.days_7),
      days_14: number_or_default(urgency.days_14, DEFAULT_SCORE_WEIGHTS.urgency.days_14),
      days_28: number_or_default(urgency.days_28, DEFAULT_SCORE_WEIGHTS.urgency.days_28),
    },
    dependency_unlock: {
      gte_5: number_or_default(dependency_unlock.gte_5, DEFAULT_SCORE_WEIGHTS.dependency_unlock.gte_5),
      gte_3: number_or_default(dependency_unlock.gte_3, DEFAULT_SCORE_WEIGHTS.dependency_unlock.gte_3),
      gte_1: number_or_default(dependency_unlock.gte_1, DEFAULT_SCORE_WEIGHTS.dependency_unlock.gte_1),
      transitive_cap: number_or_default(
        dependency_unlock.transitive_cap,
        DEFAULT_SCORE_WEIGHTS.dependency_unlock.transitive_cap,
      ),
    },
    critical_path: number_or_default(rawWeights.critical_path, DEFAULT_SCORE_WEIGHTS.critical_path),
    determinism: {
      high: number_or_default(determinism.high, DEFAULT_SCORE_WEIGHTS.determinism.high),
      medium: number_or_default(determinism.medium, DEFAULT_SCORE_WEIGHTS.determinism.medium),
      low: number_or_default(determinism.low, DEFAULT_SCORE_WEIGHTS.determinism.low),
      experimental: number_or_default(determinism.experimental, DEFAULT_SCORE_WEIGHTS.determinism.experimental),
    },
    executor_fit: {
      match: number_or_default(executor_fit.match, DEFAULT_SCORE_WEIGHTS.executor_fit.match),
      mismatch: number_or_default(executor_fit.mismatch, DEFAULT_SCORE_WEIGHTS.executor_fit.mismatch),
      ci_match: number_or_default(executor_fit.ci_match, DEFAULT_SCORE_WEIGHTS.executor_fit.ci_match),
    },
    type: {
      bug: number_or_default(type.bug, DEFAULT_SCORE_WEIGHTS.type.bug),
      spike: number_or_default(type.spike, DEFAULT_SCORE_WEIGHTS.type.spike),
      feature: number_or_default(type.feature, DEFAULT_SCORE_WEIGHTS.type.feature),
      chore: number_or_default(type.chore, DEFAULT_SCORE_WEIGHTS.type.chore),
      epic: number_or_default(type.epic, DEFAULT_SCORE_WEIGHTS.type.epic),
    },
    complexity_penalty: {
      trivial: number_or_default(complexity_penalty.trivial, DEFAULT_SCORE_WEIGHTS.complexity_penalty.trivial),
      small: number_or_default(complexity_penalty.small, DEFAULT_SCORE_WEIGHTS.complexity_penalty.small),
      medium: number_or_default(complexity_penalty.medium, DEFAULT_SCORE_WEIGHTS.complexity_penalty.medium),
      large: number_or_default(complexity_penalty.large, DEFAULT_SCORE_WEIGHTS.complexity_penalty.large),
      unknown: number_or_default(complexity_penalty.unknown, DEFAULT_SCORE_WEIGHTS.complexity_penalty.unknown),
    },
    risk_penalty: {
      low: number_or_default(risk_penalty.low, DEFAULT_SCORE_WEIGHTS.risk_penalty.low),
      medium: number_or_default(risk_penalty.medium, DEFAULT_SCORE_WEIGHTS.risk_penalty.medium),
      high: number_or_default(risk_penalty.high, DEFAULT_SCORE_WEIGHTS.risk_penalty.high),
      critical: number_or_default(risk_penalty.critical, DEFAULT_SCORE_WEIGHTS.risk_penalty.critical),
    },
  };
}

function unresolved_dependencies(task: Task, graph: TaskGraph): string[] {
  return (task.depends_on ?? []).filter((depId) => {
    const dep = graph.nodes.get(depId);
    return !dep || (dep.status !== "done" && dep.status !== "canceled");
  });
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function priority_weight(task: Task, config?: CoopConfig, track?: string): number {
  const weights = configured_weights(config);
  const priority = effective_priority(task, track);
  return weights.priority[priority];
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function urgency_weight(
  task: Task,
  deliveries: Map<string, Delivery> | Delivery[],
  today: string | Date,
  config?: CoopConfig,
): number {
  if (!task.delivery) return 0;
  const delivery = toMap(deliveries).get(task.delivery);
  if (!delivery?.target_date) return 0;

  const weights = configured_weights(config);
  const daysRemaining = calendar_days(today, delivery.target_date);
  if (daysRemaining < 7) return weights.urgency.days_7;
  if (daysRemaining < 14) return weights.urgency.days_14;
  if (daysRemaining < 28) return weights.urgency.days_28;
  return 0;
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function dependency_unlock_weight(taskId: string, graph: TaskGraph, config?: CoopConfig): number {
  const weights = configured_weights(config);
  const reverse = graph.reverse.get(taskId) ?? new Set<string>();
  const directBlocked: string[] = [];

  for (const dependentId of reverse) {
    const dependent = graph.nodes.get(dependentId);
    if (!dependent) continue;
    if (compute_readiness(dependent, graph) !== "blocked") continue;
    const unresolved = unresolved_dependencies(dependent, graph);
    if (unresolved.length === 1 && unresolved[0] === taskId) {
      directBlocked.push(dependentId);
    }
  }

  const directCount = directBlocked.length;
  let directWeight = 0;
  if (directCount >= 5) {
    directWeight = weights.dependency_unlock.gte_5;
  } else if (directCount >= 3) {
    directWeight = weights.dependency_unlock.gte_3;
  } else if (directCount >= 1) {
    directWeight = weights.dependency_unlock.gte_1;
  }

  const transitive = new Set<string>();
  for (const directId of directBlocked) {
    const reverseDepth2 = graph.reverse.get(directId) ?? new Set<string>();
    for (const transitiveId of reverseDepth2) {
      const task = graph.nodes.get(transitiveId);
      if (!task) continue;
      if (compute_readiness(task, graph) === "blocked") {
        transitive.add(transitiveId);
      }
    }
  }

  const transitiveWeight = Math.min(transitive.size * 2, weights.dependency_unlock.transitive_cap);
  return directWeight + transitiveWeight;
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function critical_path_weight(taskId: string, cpm: CriticalPathResult | undefined, config?: CoopConfig): number {
  if (!cpm) return 0;
  const weights = configured_weights(config);
  const isCritical = cpm.critical_path.includes(taskId);
  return isCritical ? weights.critical_path : 0;
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function determinism_weight(task: Task, config?: CoopConfig): number {
  const weights = configured_weights(config);
  const defaultDeterminism = config?.defaults?.task?.determinism ?? "medium";
  const determinism = task.determinism ?? defaultDeterminism;
  return weights.determinism[determinism];
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function executor_fit_weight(task: Task, targetExecutor?: ExecutorType, config?: CoopConfig): number {
  if (!targetExecutor) return 0;
  const weights = configured_weights(config);
  const defaultDeterminism = config?.defaults?.task?.determinism ?? "medium";
  const determinism = task.determinism ?? defaultDeterminism;

  if (targetExecutor === "ai") {
    return determinism === "high" || determinism === "medium"
      ? weights.executor_fit.match
      : weights.executor_fit.mismatch;
  }

  if (targetExecutor === "human") {
    return determinism === "low" || determinism === "experimental"
      ? weights.executor_fit.match
      : weights.executor_fit.mismatch;
  }

  if (targetExecutor === "ci") {
    const runbook = task.execution?.runbook ?? [];
    const ciReady = task.type === "chore" && runbook.length > 0 && runbook.every((step) => step.action === "run");
    return ciReady ? weights.executor_fit.ci_match : weights.executor_fit.mismatch;
  }

  return 0;
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function type_weight(task: Task, config?: CoopConfig): number {
  const weights = configured_weights(config);
  return weights.type[task.type];
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function complexity_penalty(task: Task, config?: CoopConfig): number {
  const weights = configured_weights(config);
  const complexity = task.complexity ?? config?.defaults?.task?.complexity ?? "medium";
  return weights.complexity_penalty[complexity];
}

/** [SPEC: Scheduler v2.0 §4.6] */
export function risk_penalty(task: Task, config?: CoopConfig): number {
  const weights = configured_weights(config);
  const level = task.risk?.level ?? "low";
  return weights.risk_penalty[level];
}

/**
 * Computes composite scheduling score for one ready task.
 * [SPEC: Scheduler v2.0 §4.6]
 */
export function compute_score(task: Task, graph: TaskGraph, context: ScoreContext = {}): number {
  const deliveries = context.deliveries ?? graph.deliveries;
  const today = context.today ?? new Date();
  const config = context.config;

  return (
    priority_weight(task, config, context.track) +
    urgency_weight(task, deliveries, today, config) +
    dependency_unlock_weight(task.id, graph, config) +
    critical_path_weight(task.id, context.cpm, config) +
    determinism_weight(task, config) +
    executor_fit_weight(task, context.target_executor, config) +
    type_weight(task, config) +
    complexity_penalty(task, config) +
    risk_penalty(task, config)
  );
}
