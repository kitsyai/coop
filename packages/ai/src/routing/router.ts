import type { Task } from "@kitsy/coop-core";

type UnknownConfig = Record<string, unknown>;

function asRecord(value: unknown): UnknownConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  return value as UnknownConfig;
}

function readRoutingConfig(config: unknown): {
  default_agent: string;
  review_agent: string;
  complex_agent: string;
} {
  const root = asRecord(config);
  const ai = asRecord(root.ai);
  const routing = asRecord(ai.routing);
  const defaultAgent =
    (typeof routing.default_agent === "string" && routing.default_agent.trim()) ||
    (typeof ai.default_executor === "string" && ai.default_executor.trim()) ||
    "claude-sonnet";
  const reviewAgent =
    (typeof routing.review_agent === "string" && routing.review_agent.trim()) ||
    defaultAgent;
  const complexAgent =
    (typeof routing.complex_agent === "string" && routing.complex_agent.trim()) ||
    (typeof routing.opus_agent === "string" && routing.opus_agent.trim()) ||
    "claude-opus";

  return {
    default_agent: defaultAgent,
    review_agent: reviewAgent,
    complex_agent: complexAgent,
  };
}

/**
 * Selects the AI executor for a task based on complexity/type/review signals.
 * [SPEC: Architecture v2.0 Â§13.3]
 */
export function select_agent(task: Task, config: unknown): string {
  if (task.execution?.agent && task.execution.agent.trim().length > 0) {
    return task.execution.agent.trim();
  }

  const routing = readRoutingConfig(config);
  if (task.complexity === "large" || task.complexity === "unknown" || task.type === "spike") {
    return routing.complex_agent;
  }

  const hasReviewStep = (task.execution?.runbook ?? []).some((step) => step.action === "review");
  if (hasReviewStep) {
    return routing.review_agent;
  }

  return routing.default_agent;
}
