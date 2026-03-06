import type { Task } from "../models/task";
import type { ValidationError } from "./types";

export interface ReferentialValidationContext {
  existingIds?: Set<string>;
  currentTaskId?: string;
  dependencyMap?: Map<string, string[]> | Record<string, string[]>;
  tracks?: Set<string>;
  deliveries?: Set<string>;
  assignees?: Set<string>;
  agents?: Set<string>;
}

function error(field: string, rule: string, message: string): ValidationError {
  return { level: "error", field, rule, message };
}

function warning(field: string, rule: string, message: string): ValidationError {
  return { level: "warning", field, rule, message };
}

function toDependencyMap(input?: Map<string, string[]> | Record<string, string[]>): Map<string, string[]> {
  if (!input) {
    return new Map();
  }
  if (input instanceof Map) {
    return new Map(input);
  }
  const map = new Map<string, string[]>();
  for (const [key, value] of Object.entries(input)) {
    map.set(key, Array.isArray(value) ? value : []);
  }
  return map;
}

function hasCycle(graph: Map<string, string[]>): boolean {
  const visited = new Set<string>();
  const active = new Set<string>();

  const dfs = (node: string): boolean => {
    if (active.has(node)) return true;
    if (visited.has(node)) return false;

    visited.add(node);
    active.add(node);
    const deps = graph.get(node) ?? [];
    for (const dep of deps) {
      if (dfs(dep)) return true;
    }
    active.delete(node);
    return false;
  };

  for (const node of graph.keys()) {
    if (dfs(node)) return true;
  }
  return false;
}

export function validateReferential(task: Task, context: ReferentialValidationContext = {}): ValidationError[] {
  const issues: ValidationError[] = [];
  const existingIds = context.existingIds ?? new Set<string>();
  const currentTaskId = context.currentTaskId ?? null;

  if (
    task.id &&
    existingIds.has(task.id) &&
    (currentTaskId === null || currentTaskId !== task.id)
  ) {
    issues.push(error("id", "ref.id_unique", `Task id '${task.id}' must be unique.`));
  }

  const dependsOn = task.depends_on ?? [];
  for (const depId of dependsOn) {
    if (!existingIds.has(depId)) {
      issues.push(
        error(
          "depends_on",
          "ref.depends_on_exists",
          `Dependency '${depId}' does not reference an existing task.`,
        ),
      );
    }
  }

  const graph = toDependencyMap(context.dependencyMap);
  if (task.id) {
    graph.set(task.id, dependsOn);
  }
  if (graph.size > 0 && hasCycle(graph)) {
    issues.push(error("depends_on", "ref.no_cycles", "Dependency graph contains a cycle."));
  }

  if (task.track && task.track !== "unassigned" && context.tracks && !context.tracks.has(task.track)) {
    issues.push(
      warning("track", "ref.track_exists", `Track '${task.track}' does not match a known track (or 'unassigned').`),
    );
  }

  if (task.delivery && context.deliveries && !context.deliveries.has(task.delivery)) {
    issues.push(
      warning("delivery", "ref.delivery_exists", `Delivery '${task.delivery}' does not match a known delivery.`),
    );
  }

  if (task.assignee) {
    const knownAssignee =
      (context.assignees && context.assignees.has(task.assignee)) ||
      (context.agents && context.agents.has(task.assignee));
    if (!knownAssignee) {
      issues.push(
        warning(
          "assignee",
          "ref.assignee_known",
          `Assignee '${task.assignee}' does not match a known member or agent.`,
        ),
      );
    }
  }

  if (task.execution?.agent && context.agents && !context.agents.has(task.execution.agent)) {
    issues.push(
      warning(
        "execution.agent",
        "ref.execution_agent_known",
        `Execution agent '${task.execution.agent}' does not match a known agent.`,
      ),
    );
  }

  return issues;
}
