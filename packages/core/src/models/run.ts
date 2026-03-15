type ValueOf<T> = T[keyof T];

export const RunStatus = {
  pending: "pending",
  running: "running",
  paused: "paused",
  completed: "completed",
  failed: "failed",
  canceled: "canceled",
} as const;
export type RunStatus = ValueOf<typeof RunStatus>;

export const RunStepStatus = {
  completed: "completed",
  failed: "failed",
  paused: "paused",
  skipped: "skipped",
} as const;
export type RunStepStatus = ValueOf<typeof RunStepStatus>;

export interface RunStepResult {
  step: string;
  action: string;
  status: RunStepStatus;
  started: string;
  completed?: string;
  duration_seconds?: number;
  output_summary?: string;
  reviewer?: string;
  notes?: string;
  exit_code?: number;
  tokens_used?: number;
}

export interface RunResourcesConsumed {
  ai_tokens: number;
  compute_minutes: number;
  file_changes: number;
}

export interface Run {
  id: string;
  task: string;
  executor: string;
  status: RunStatus;
  started: string;
  completed?: string;
  steps: RunStepResult[];
  resources_consumed: RunResourcesConsumed;
}
