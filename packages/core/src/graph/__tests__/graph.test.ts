import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  build_graph,
  detect_cycle,
  extract_subgraph,
  find_external_dependencies,
  load_graph,
  topological_sort,
  transitive_dependencies,
  transitive_dependents,
  validate_graph,
} from "..";
import { CoopEventEmitter } from "../../events";
import type { Task } from "../../models/task";

function makeTask(id: string, depends_on: string[] = [], status: Task["status"] = "todo"): Task {
  return {
    id,
    title: `Task ${id}`,
    type: "feature",
    status,
    created: "2026-03-06",
    updated: "2026-03-06",
    depends_on,
  };
}

function expectTopologicalValidity(tasks: Task[], order: string[]): void {
  expect(order.length).toBe(tasks.length);
  const pos = new Map<string, number>(order.map((id, index) => [id, index]));
  for (const task of tasks) {
    for (const dep of task.depends_on ?? []) {
      if (!pos.has(dep)) continue;
      expect((pos.get(dep) ?? 0) < (pos.get(task.id) ?? 0)).toBe(true);
    }
  }
}

describe("dag operations", () => {
  it("handles empty graph", () => {
    const graph = build_graph([]);
    expect(graph.nodes.size).toBe(0);
    expect(graph.topological_order).toEqual([]);
  });

  it("topological order works for linear chain A->B->C", () => {
    const tasks = [
      makeTask("A"),
      makeTask("B", ["A"]),
      makeTask("C", ["B"]),
    ];
    const graph = build_graph(tasks);
    expect(graph.topological_order).toEqual(["A", "B", "C"]);
    expectTopologicalValidity(tasks, graph.topological_order);
  });

  it("topological order works for diamond graph", () => {
    const tasks = [
      makeTask("A"),
      makeTask("B", ["A"]),
      makeTask("C", ["A"]),
      makeTask("D", ["B", "C"]),
    ];
    const graph = build_graph(tasks);
    expectTopologicalValidity(tasks, graph.topological_order);
    const pos = new Map<string, number>(graph.topological_order.map((id, index) => [id, index]));
    expect((pos.get("A") ?? 0) < (pos.get("B") ?? 0)).toBe(true);
    expect((pos.get("A") ?? 0) < (pos.get("C") ?? 0)).toBe(true);
    expect((pos.get("B") ?? 0) < (pos.get("D") ?? 0)).toBe(true);
    expect((pos.get("C") ?? 0) < (pos.get("D") ?? 0)).toBe(true);
  });

  it("detects cycle path and throws on topological sort", () => {
    const tasks = [
      makeTask("A", ["C"]),
      makeTask("B", ["A"]),
      makeTask("C", ["B"]),
    ];
    const graph = {
      nodes: new Map(tasks.map((task) => [task.id, task])),
      forward: new Map([
        ["A", new Set(["C"])],
        ["B", new Set(["A"])],
        ["C", new Set(["B"])],
      ]),
      reverse: new Map([
        ["A", new Set(["B"])],
        ["B", new Set(["C"])],
        ["C", new Set(["A"])],
      ]),
      topological_order: [],
      tracks: new Map(),
      resources: new Map(),
      deliveries: new Map(),
    };

    const cycle = detect_cycle(graph);
    expect(cycle).not.toBeNull();
    expect(cycle?.[0]).toBe(cycle?.[cycle.length - 1]);
    expect(() => topological_sort(graph)).toThrow(/Dependency cycle detected/);
  });

  it("validates random 100-node DAG topological ordering", () => {
    let seed = 1337;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };

    const tasks: Task[] = [];
    for (let i = 0; i < 100; i += 1) {
      const id = `N-${String(i).padStart(3, "0")}`;
      const deps: string[] = [];
      if (i > 0) {
        const depCount = Math.floor(rand() * 4);
        for (let j = 0; j < depCount; j += 1) {
          const candidate = Math.floor(rand() * i);
          const depId = `N-${String(candidate).padStart(3, "0")}`;
          if (!deps.includes(depId)) deps.push(depId);
        }
      }
      tasks.push(makeTask(id, deps));
    }

    const graph = build_graph(tasks);
    expectTopologicalValidity(tasks, graph.topological_order);
  });

  it("computes transitive dependencies and dependents", () => {
    const tasks = [
      makeTask("A"),
      makeTask("B", ["A"]),
      makeTask("C", ["B"]),
      makeTask("D", ["B"]),
    ];
    const graph = build_graph(tasks);
    expect(transitive_dependencies(graph, "C")).toEqual(new Set(["B", "A"]));
    expect(transitive_dependents(graph, "A")).toEqual(new Set(["B", "C", "D"]));
  });
});

describe("graph validator invariants", () => {
  it("flags referential integrity issues", () => {
    const graph = build_graph([makeTask("A", ["MISSING"])]);
    const issues = validate_graph(graph);
    expect(issues.some((issue) => issue.invariant === "referential_integrity")).toBe(true);
  });

  it("flags status consistency issues for done task with non-done dependency", () => {
    const graph = build_graph([
      makeTask("A", [], "todo"),
      makeTask("B", ["A"], "done"),
    ]);
    const issues = validate_graph(graph);
    expect(issues.some((issue) => issue.invariant === "status_consistency")).toBe(true);
  });

  it("flags acyclicity and terminal convergence on cycle component", () => {
    const emitter = new CoopEventEmitter();
    const cycles: string[][] = [];
    emitter.on("graph.cycle_detected", (event) => {
      cycles.push(event.payload.cycle);
    });

    const graph = {
      nodes: new Map([
        ["A", makeTask("A", ["C"])],
        ["B", makeTask("B", ["A"])],
        ["C", makeTask("C", ["B"])],
      ]),
      forward: new Map([
        ["A", new Set(["C"])],
        ["B", new Set(["A"])],
        ["C", new Set(["B"])],
      ]),
      reverse: new Map([
        ["A", new Set(["B"])],
        ["B", new Set(["C"])],
        ["C", new Set(["A"])],
      ]),
      topological_order: [],
      tracks: new Map(),
      resources: new Map(),
      deliveries: new Map(),
    };
    const issues = validate_graph(graph, { eventEmitter: emitter });
    expect(issues.some((issue) => issue.invariant === "acyclicity")).toBe(true);
    expect(issues.some((issue) => issue.invariant === "terminal_convergence")).toBe(true);
    expect(cycles.length).toBe(1);
    expect(cycles[0]?.length).toBeGreaterThan(2);
  });
});

describe("subgraph and loader integration", () => {
  it("extracts subgraph and identifies external dependencies", () => {
    const tasks = [
      makeTask("A"),
      makeTask("B", ["A", "external:platform/PM-500"]),
      makeTask("C", ["A"]),
      makeTask("D", ["B", "C"]),
      makeTask("E", ["D"]),
    ];
    const full = build_graph(tasks);
    const sub = extract_subgraph(full, ["B", "C", "D"]);

    expect(sub.nodes.size).toBe(3);
    expect(Array.from(sub.forward.get("D") ?? [])).toEqual(["B", "C"]);
    expect(Array.from(sub.forward.get("B") ?? [])).toEqual([]);
    expect(Array.from(sub.forward.get("C") ?? [])).toEqual([]);

    const external = find_external_dependencies(sub, full);
    expect(external).toEqual(["A", "external:platform/PM-500"]);
  });

  it("loads graph from fixture .coop directory", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const fixtureRoot = path.resolve(here, "../../__fixtures__/sample-coop");
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-graph-fixture-"));
    try {
      fs.cpSync(fixtureRoot, tempRoot, { recursive: true });
      const coopDir = path.join(tempRoot, ".coop");

      const graph = load_graph(coopDir);
      expect(graph.nodes.size).toBeGreaterThanOrEqual(10);
      expect(graph.tracks.has("backend")).toBe(true);
      expect(graph.resources.has("backend_team")).toBe(true);
      expect(graph.deliveries.has("DEL-01")).toBe(true);

      const tasks = Array.from(graph.nodes.values());
      expectTopologicalValidity(tasks, graph.topological_order);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
