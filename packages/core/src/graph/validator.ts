import type { CoopEventEmitter } from "../events/emitter";
import { detect_cycle } from "./dag";
import type { GraphValidationResult, TaskGraph } from "./types";

function error(
  invariant: GraphValidationResult["invariant"],
  message: string,
  task_ids?: string[],
): GraphValidationResult {
  return {
    level: "error",
    invariant,
    message,
    task_ids,
  };
}

function buildUndirectedAdjacency(graph: TaskGraph): Map<string, Set<string>> {
  const adjacency = new Map<string, Set<string>>();
  for (const nodeId of graph.nodes.keys()) {
    adjacency.set(nodeId, new Set<string>());
  }
  for (const [nodeId, deps] of graph.forward.entries()) {
    for (const depId of deps) {
      if (!graph.nodes.has(depId)) continue;
      adjacency.get(nodeId)?.add(depId);
      adjacency.get(depId)?.add(nodeId);
    }
  }
  return adjacency;
}

function connectedComponents(graph: TaskGraph): string[][] {
  const adjacency = buildUndirectedAdjacency(graph);
  const visited = new Set<string>();
  const components: string[][] = [];

  for (const nodeId of graph.nodes.keys()) {
    if (visited.has(nodeId)) continue;
    const component: string[] = [];
    const stack = [nodeId];
    visited.add(nodeId);

    while (stack.length > 0) {
      const current = stack.pop();
      if (!current) continue;
      component.push(current);
      for (const next of adjacency.get(current) ?? new Set<string>()) {
        if (visited.has(next)) continue;
        visited.add(next);
        stack.push(next);
      }
    }

    components.push(component);
  }

  return components;
}

function checkTerminalConvergence(graph: TaskGraph): GraphValidationResult[] {
  const issues: GraphValidationResult[] = [];
  const components = connectedComponents(graph);
  for (const component of components) {
    const hasLeaf = component.some((nodeId) => (graph.reverse.get(nodeId)?.size ?? 0) === 0);
    if (!hasLeaf) {
      issues.push(
        error(
          "terminal_convergence",
          `Connected component lacks a leaf task (zero dependents): ${component.join(", ")}.`,
          component,
        ),
      );
    }
  }
  return issues;
}

export interface GraphValidationContext {
  eventEmitter?: CoopEventEmitter;
}

export function validate_graph(graph: TaskGraph, context: GraphValidationContext = {}): GraphValidationResult[] {
  const issues: GraphValidationResult[] = [];

  const cycle = detect_cycle(graph);
  if (cycle) {
    context.eventEmitter?.emit({
      type: "graph.cycle_detected",
      timestamp: new Date().toISOString(),
      payload: {
        cycle,
      },
    });
    issues.push(error("acyclicity", `Dependency cycle detected: ${cycle.join(" -> ")}.`, cycle));
  }

  for (const [taskId, deps] of graph.forward.entries()) {
    for (const depId of deps) {
      if (!graph.nodes.has(depId)) {
        issues.push(
          error(
            "referential_integrity",
            `Task '${taskId}' references missing dependency '${depId}'.`,
            [taskId, depId],
          ),
        );
      }
    }
  }

  issues.push(...checkTerminalConvergence(graph));

  for (const [taskId, task] of graph.nodes.entries()) {
    if (task.status !== "done") continue;
    const deps = graph.forward.get(taskId) ?? new Set<string>();
    const unresolved = Array.from(deps).filter((depId) => {
      const depTask = graph.nodes.get(depId);
      if (!depTask) return false;
      return depTask.status !== "done";
    });
    if (unresolved.length > 0) {
      issues.push(
        error(
          "status_consistency",
          `Task '${taskId}' is done but has dependencies not done: ${unresolved.join(", ")}.`,
          [taskId, ...unresolved],
        ),
      );
    }
  }

  return issues;
}
