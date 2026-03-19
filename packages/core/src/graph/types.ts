import type { Delivery } from "../models/delivery";
import type { ResourceProfile } from "../models/resource";
import type { Task } from "../models/task";
import type { Track } from "../models/track";

export interface ExternalDependencyRef {
  raw: string;
  repo: string;
  task_id: string;
}

export type ExternalDependencyResolutionStatus = "resolved" | "blocked" | "unreachable" | "missing" | "unknown";

export interface ExternalDependencyResolution {
  dependency: ExternalDependencyRef;
  status: ExternalDependencyResolutionStatus;
  task_status?: string | null;
  warning?: string;
}

export interface TaskGraph {
  nodes: Map<string, Task>;
  forward: Map<string, Set<string>>;
  reverse: Map<string, Set<string>>;
  topological_order: string[];
  tracks: Map<string, Track>;
  resources: Map<string, ResourceProfile>;
  deliveries: Map<string, Delivery>;
  external_dependencies?: Map<string, ExternalDependencyRef[]>;
}

export interface GraphValidationResult {
  level: "error" | "warning";
  invariant: "acyclicity" | "referential_integrity" | "terminal_convergence" | "status_consistency";
  message: string;
  task_ids?: string[];
}
