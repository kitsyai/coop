export interface AvailabilityWindow {
  from: string;
  to: string;
  hours_per_day: number;
}

export interface EffectiveCapacity {
  method: "computed" | "manual";
  hours_per_week?: number;
  tokens_per_day?: number;
  compute_hours_per_week?: number;
}

export interface HumanMember {
  id: string;
  role?: string;
  hours_per_week?: number;
  skills?: string[];
  availability?: AvailabilityWindow[];
}

export interface HumanResource {
  id: string;
  type: "human";
  members: HumanMember[];
  defaults?: {
    hours_per_week?: number;
  };
  overhead?: {
    meetings_percent?: number;
    context_switch_percent?: number;
  };
  effective_capacity?: EffectiveCapacity;
}

export interface AIAgent {
  id: string;
  provider?: string;
  model?: string;
  token_limit_per_day?: number;
  concurrency?: number;
  capabilities?: string[];
}

export interface AIResource {
  id: string;
  type: "ai";
  agents: AIAgent[];
  routing?: {
    default?: string;
    complexity_large?: string;
    spike?: string;
  };
  effective_capacity?: EffectiveCapacity;
}

export interface ComputeNode {
  id: string;
  provider?: string;
  gpu_hours_per_week?: number;
  cpu_hours_per_week?: number;
  availability_percent?: number;
}

export interface ComputeResource {
  id: string;
  type: "compute";
  nodes: ComputeNode[];
  effective_capacity?: EffectiveCapacity;
}

export type ResourceProfile = HumanResource | AIResource | ComputeResource;
