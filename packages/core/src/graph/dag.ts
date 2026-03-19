import type { Delivery } from "../models/delivery";
import type { ResourceProfile } from "../models/resource";
import type { Task } from "../models/task";
import type { Track } from "../models/track";
import { parse_external_dependency } from "./external";
import type { ExternalDependencyRef, TaskGraph } from "./types";

interface BuildGraphContext {
  tracks?: Map<string, Track>;
  resources?: Map<string, ResourceProfile>;
  deliveries?: Map<string, Delivery>;
}

function existingDeps(graph: TaskGraph, nodeId: string): string[] {
  const deps = graph.forward.get(nodeId) ?? new Set<string>();
  return Array.from(deps).filter((depId) => graph.nodes.has(depId));
}

export function detect_cycle(graph: TaskGraph): string[] | null {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];

  const dfs = (nodeId: string): string[] | null => {
    visiting.add(nodeId);
    stack.push(nodeId);

    for (const depId of existingDeps(graph, nodeId)) {
      if (!visited.has(depId)) {
        if (visiting.has(depId)) {
          const start = stack.lastIndexOf(depId);
          if (start >= 0) {
            return [...stack.slice(start), depId];
          }
          return [depId, depId];
        }
        const cycle = dfs(depId);
        if (cycle) return cycle;
      } else if (visiting.has(depId)) {
        const start = stack.lastIndexOf(depId);
        if (start >= 0) {
          return [...stack.slice(start), depId];
        }
      }
    }

    stack.pop();
    visiting.delete(nodeId);
    visited.add(nodeId);
    return null;
  };

  const nodeIds = Array.from(graph.nodes.keys()).sort((a, b) => a.localeCompare(b));
  for (const nodeId of nodeIds) {
    if (visited.has(nodeId)) continue;
    const cycle = dfs(nodeId);
    if (cycle) return cycle;
  }
  return null;
}

export function topological_sort(graph: TaskGraph): string[] {
  const indegree = new Map<string, number>();
  const dependents = new Map<string, Set<string>>();

  for (const nodeId of graph.nodes.keys()) {
    indegree.set(nodeId, 0);
    dependents.set(nodeId, new Set<string>());
  }

  for (const [nodeId, deps] of graph.forward.entries()) {
    for (const depId of deps) {
      if (!graph.nodes.has(depId)) continue;
      indegree.set(nodeId, (indegree.get(nodeId) ?? 0) + 1);
      dependents.get(depId)?.add(nodeId);
    }
  }

  const queue = Array.from(indegree.entries())
    .filter(([, degree]) => degree === 0)
    .map(([nodeId]) => nodeId)
    .sort((a, b) => a.localeCompare(b));

  const result: string[] = [];
  while (queue.length > 0) {
    const nodeId = queue.shift();
    if (!nodeId) continue;
    result.push(nodeId);
    const blocked = Array.from(dependents.get(nodeId) ?? []);
    for (const dependentId of blocked) {
      const next = (indegree.get(dependentId) ?? 0) - 1;
      indegree.set(dependentId, next);
      if (next === 0) {
        queue.push(dependentId);
      }
    }
    queue.sort((a, b) => a.localeCompare(b));
  }

  if (result.length !== graph.nodes.size) {
    const cycle = detect_cycle(graph);
    const cycleText = cycle ? cycle.join(" -> ") : "unknown cycle";
    throw new Error(`Dependency cycle detected: ${cycleText}`);
  }

  return result;
}

export function transitive_dependencies(graph: TaskGraph, taskId: string): Set<string> {
  const result = new Set<string>();
  const stack = [...(graph.forward.get(taskId) ?? new Set<string>())].filter((depId) => graph.nodes.has(depId));

  while (stack.length > 0) {
    const depId = stack.pop();
    if (!depId || result.has(depId)) continue;
    result.add(depId);
    for (const next of graph.forward.get(depId) ?? new Set<string>()) {
      if (graph.nodes.has(next) && !result.has(next)) {
        stack.push(next);
      }
    }
  }

  return result;
}

export function transitive_dependents(graph: TaskGraph, taskId: string): Set<string> {
  const result = new Set<string>();
  const stack = [...(graph.reverse.get(taskId) ?? new Set<string>())].filter((depId) => graph.nodes.has(depId));

  while (stack.length > 0) {
    const dependentId = stack.pop();
    if (!dependentId || result.has(dependentId)) continue;
    result.add(dependentId);
    for (const next of graph.reverse.get(dependentId) ?? new Set<string>()) {
      if (graph.nodes.has(next) && !result.has(next)) {
        stack.push(next);
      }
    }
  }

  return result;
}

export function build_graph(tasks: Task[], context: BuildGraphContext = {}): TaskGraph {
  const nodes = new Map<string, Task>();
  for (const task of tasks) {
    if (nodes.has(task.id)) {
      throw new Error(`Duplicate task id '${task.id}' while building graph.`);
    }
    nodes.set(task.id, task);
  }

  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  const externalDependencies = new Map<string, ExternalDependencyRef[]>();

  for (const nodeId of nodes.keys()) {
    forward.set(nodeId, new Set<string>());
    reverse.set(nodeId, new Set<string>());
    externalDependencies.set(nodeId, []);
  }

  for (const task of tasks) {
    const deps = new Set<string>();
    const externalDeps: ExternalDependencyRef[] = [];
    for (const depId of task.depends_on ?? []) {
      const external = parse_external_dependency(depId);
      if (external) {
        externalDeps.push(external);
        continue;
      }
      deps.add(depId);
    }
    forward.set(task.id, deps);
    externalDependencies.set(task.id, externalDeps);
    for (const depId of deps) {
      if (!nodes.has(depId)) continue;
      reverse.get(depId)?.add(task.id);
    }
  }

  const graph: TaskGraph = {
    nodes,
    forward,
    reverse,
    topological_order: [],
    tracks: context.tracks ? new Map(context.tracks) : new Map(),
    resources: context.resources ? new Map(context.resources) : new Map(),
    deliveries: context.deliveries ? new Map(context.deliveries) : new Map(),
    external_dependencies: externalDependencies,
  };

  graph.topological_order = topological_sort(graph);
  return graph;
}
