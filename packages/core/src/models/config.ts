import type { TaskComplexity, TaskDeterminism, TaskPriority, TaskType } from "./enums";

export interface CoopConfig {
  version: number;
  project: {
    name: string;
    id: string;
    aliases?: string[];
  };
  id_prefixes?: {
    idea?: string;
    task?: string;
    track?: string;
    delivery?: string;
    run?: string;
  };
  id?: {
    naming?:
      | string
      | {
          task?: string;
          idea?: string;
          track?: string;
          delivery?: string;
          run?: string;
        };
    tokens?: Record<
      string,
      {
        values?: string[];
      }
    >;
    seq_padding?: number;
  };
  defaults?: {
    task?: {
      type?: TaskType;
      priority?: TaskPriority;
      complexity?: TaskComplexity;
      determinism?: TaskDeterminism;
    };
    track?: string;
  };
  scheduling?: {
    algorithm?: "critical-path" | "priority-first" | "manual";
    velocity_window_weeks?: number;
    overhead_factor?: number;
    weights?: Record<string, number>;
  };
  ai?: {
    default_executor?: string;
    sandbox?: boolean;
    max_concurrent_agents?: number;
    token_budget_per_task?: number;
  };
  plugins?: {
    enabled?: string[];
  };
  artifacts?: {
    dir?: string;
  };
  hooks?: {
    on_task_transition?: string;
    on_delivery_complete?: string;
  };
  workflow?: {
    task_transitions?: Partial<Record<import("./enums").TaskStatus, import("./enums").TaskStatus[]>>;
    track_overrides?: Record<
      string,
      {
        task_transitions?: Partial<Record<import("./enums").TaskStatus, import("./enums").TaskStatus[]>>;
      }
    >;
  };
  api?: {
    host?: string;
    port?: number;
    remotes?: Record<
      string,
      {
        base_url: string;
      }
    >;
  };
}
