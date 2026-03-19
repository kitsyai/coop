import { topological_sort } from "./dag";
import { external_dependencies_for_task } from "./external";
import type { Task } from "../models/task";
import type { TaskGraph } from "./types";

export function extract_subgraph(graph: TaskGraph, taskIds: string[]): TaskGraph {
  const selected = new Set(taskIds.filter((taskId) => graph.nodes.has(taskId)));
  const nodes = new Map<string, Task>();
  for (const taskId of selected) {
    const task = graph.nodes.get(taskId);
    if (task) nodes.set(taskId, task);
  }

  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  for (const taskId of selected) {
    forward.set(taskId, new Set());
    reverse.set(taskId, new Set());
  }

  for (const taskId of selected) {
    const deps = graph.forward.get(taskId) ?? new Set<string>();
    const internalDeps = new Set(Array.from(deps).filter((depId) => selected.has(depId)));
    forward.set(taskId, internalDeps);
    for (const depId of internalDeps) {
      reverse.get(depId)?.add(taskId);
    }
  }

  const subgraph: TaskGraph = {
    nodes,
    forward,
    reverse,
    topological_order: [],
    tracks: new Map(graph.tracks),
    resources: new Map(graph.resources),
    deliveries: new Map(graph.deliveries),
    external_dependencies: new Map(
      Array.from(selected).map((taskId) => [taskId, external_dependencies_for_task(graph, taskId)]),
    ),
  };
  subgraph.topological_order = topological_sort(subgraph);
  return subgraph;
}

export function find_external_dependencies(subgraph: TaskGraph, fullGraph: TaskGraph): string[] {
  const external = new Set<string>();
  for (const taskId of subgraph.nodes.keys()) {
    const deps = fullGraph.forward.get(taskId) ?? new Set<string>();
    for (const depId of deps) {
      if (!subgraph.nodes.has(depId) && fullGraph.nodes.has(depId)) {
        external.add(depId);
      }
    }
    for (const dep of external_dependencies_for_task(fullGraph, taskId)) {
      external.add(dep.raw);
    }
  }
  return Array.from(external).sort((a, b) => a.localeCompare(b));
}
