type ValueOf<T> = T[keyof T];

export const TaskType = {
  feature: "feature",
  bug: "bug",
  chore: "chore",
  spike: "spike",
  epic: "epic",
} as const;
export type TaskType = ValueOf<typeof TaskType>;

export const TaskStatus = {
  todo: "todo",
  blocked: "blocked",
  in_progress: "in_progress",
  in_review: "in_review",
  done: "done",
  canceled: "canceled",
} as const;
export type TaskStatus = ValueOf<typeof TaskStatus>;

export const TaskPriority = {
  p0: "p0",
  p1: "p1",
  p2: "p2",
  p3: "p3",
} as const;
export type TaskPriority = ValueOf<typeof TaskPriority>;

export const TaskComplexity = {
  trivial: "trivial",
  small: "small",
  medium: "medium",
  large: "large",
  unknown: "unknown",
} as const;
export type TaskComplexity = ValueOf<typeof TaskComplexity>;

export const TaskDeterminism = {
  high: "high",
  medium: "medium",
  low: "low",
  experimental: "experimental",
} as const;
export type TaskDeterminism = ValueOf<typeof TaskDeterminism>;

export const IdeaStatus = {
  captured: "captured",
  exploring: "exploring",
  promoted: "promoted",
  parked: "parked",
  rejected: "rejected",
} as const;
export type IdeaStatus = ValueOf<typeof IdeaStatus>;

export const DeliveryStatus = {
  planning: "planning",
  committed: "committed",
  in_progress: "in_progress",
  delivered: "delivered",
  canceled: "canceled",
} as const;
export type DeliveryStatus = ValueOf<typeof DeliveryStatus>;

export const ExecutorType = {
  human: "human",
  ai: "ai",
  ci: "ci",
  hybrid: "hybrid",
} as const;
export type ExecutorType = ValueOf<typeof ExecutorType>;

export const RunbookAction = {
  generate: "generate",
  run: "run",
  review: "review",
  test: "test",
  deploy: "deploy",
} as const;
export type RunbookAction = ValueOf<typeof RunbookAction>;

export const ArtifactType = {
  pr: "pr",
  migration: "migration",
  deployment: "deployment",
  document: "document",
  config: "config",
} as const;
export type ArtifactType = ValueOf<typeof ArtifactType>;

export const RiskLevel = {
  low: "low",
  medium: "medium",
  high: "high",
  critical: "critical",
} as const;
export type RiskLevel = ValueOf<typeof RiskLevel>;
