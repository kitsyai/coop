import type { Delivery } from "../models/delivery";
import type { ResourceProfile } from "../models/resource";
import type { Task } from "../models/task";
import type { Track } from "../models/track";

export interface TaskGraph {
  nodes: Map<string, Task>;
  forward: Map<string, Set<string>>;
  reverse: Map<string, Set<string>>;
  topological_order: string[];
  tracks: Map<string, Track>;
  resources: Map<string, ResourceProfile>;
  deliveries: Map<string, Delivery>;
}

export interface GraphValidationResult {
  level: "error" | "warning";
  invariant: "acyclicity" | "referential_integrity" | "terminal_convergence" | "status_consistency";
  message: string;
  task_ids?: string[];
}
