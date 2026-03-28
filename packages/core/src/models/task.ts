import type {
  ArtifactType,
  ExecutorType,
  RiskLevel,
  RunbookAction,
  TaskComplexity,
  TaskDeterminism,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "./enums";

export interface TaskCore {
  id: string;
  short_id?: string;
  title: string;
  type: TaskType;
  status: TaskStatus;
  created: string;
  updated: string;
}

export interface TaskTimeLog {
  at: string;
  actor: string;
  kind: "planned" | "worked";
  hours: number;
  note?: string;
}

export interface TaskComment {
  at: string;
  author: string;
  body: string;
}

export interface TaskPlanning {
  aliases?: string[];
  priority?: TaskPriority;
  track?: string;
  delivery_tracks?: string[];
  priority_context?: Record<string, TaskPriority>;
  promoted_at?: string;
  promoted_track?: string | null;
  assignee?: string | null;
  depends_on?: string[];
  tags?: string[];
  delivery?: string | null;
  fix_versions?: string[];
  released_in?: string[];
  acceptance?: string[];
  tests_required?: string[];
  origin?: {
    authority_refs?: string[];
    derived_refs?: string[];
    promoted_from?: string[];
    promoted_to?: string[];
    snapshot_sha256?: string;
  };
}

export interface TaskEstimate {
  optimistic_hours: number;
  expected_hours: number;
  pessimistic_hours: number;
}

export interface TaskResources {
  human_hours?: number;
  ai_tokens?: number;
  compute_gpu_hours?: number;
  cost_usd?: number;
}

export interface TaskEstimation {
  complexity?: TaskComplexity;
  determinism?: TaskDeterminism;
  story_points?: number;
  estimate?: TaskEstimate;
  resources?: TaskResources;
  time?: {
    planned_hours?: number;
    logs?: TaskTimeLog[];
  };
}

export interface RunbookStep {
  step: string;
  action: RunbookAction;
  command?: string;
  description?: string;
  output?: string;
  success_criteria?: string;
  reviewer?: string;
}

export interface ExecutionPermissions {
  read_paths?: string[];
  write_paths?: string[];
  allowed_commands?: string[];
  forbidden_commands?: string[];
}

export interface ExecutionConstraints {
  max_tokens?: number;
  max_duration_minutes?: number;
  max_file_changes?: number;
  require_tests?: boolean;
}

export interface TaskExecution {
  execution?: {
    executor: ExecutorType;
    agent?: string;
    context?: {
      paths?: string[];
      files?: string[];
      tasks?: string[];
    };
    runbook?: RunbookStep[];
    permissions?: ExecutionPermissions;
    constraints?: ExecutionConstraints;
  };
  artifacts?: {
    produces?: Array<{
      type: ArtifactType;
      target?: string;
      path?: string;
    }>;
  };
}

export interface TaskGovernance {
  governance?: {
    owner?: string;
    reviewer?: string;
    approval_required?: boolean;
    compliance_tags?: string[];
  };
  risk?: {
    level?: RiskLevel;
    probability?: number;
    impact_hours?: number;
    mitigation?: string;
    contingency?: string;
  };
  metrics?: {
    target_cycle_time_days?: number;
  };
  enterprise?: Record<string, unknown>;
  comments?: TaskComment[];
}

export type Task = TaskCore &
  TaskPlanning &
  TaskEstimation &
  TaskExecution &
  TaskGovernance;

export interface TaskComputed {
  blocks: string[];
  pert_hours: number | null;
  pert_stddev: number | null;
  readiness: "ready" | "blocked" | "waiting_review" | "done";
  scheduling_score: number;
  critical_path_member: boolean;
  slack_hours: number;
  depth: number;
}
