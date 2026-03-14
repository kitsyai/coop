import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { build_graph, compute_critical_path, load_graph } from "..";
import type { Delivery } from "../../models/delivery";
import type { Task } from "../../models/task";

function task(id: string, hours: number, depends_on: string[] = []): Task {
  return {
    id,
    title: id,
    type: "feature",
    status: "todo",
    created: "2026-03-06",
    updated: "2026-03-06",
    depends_on,
    resources: {
      human_hours: hours,
    },
  };
}

function deliveryFor(ids: string[]): Delivery {
  return {
    id: "DEL-01",
    name: "Delivery",
    status: "planning",
    target_date: "2026-06-01",
    started_date: null,
    delivered_date: null,
    budget: {},
    capacity_profiles: [],
    scope: {
      include: ids,
      exclude: [],
    },
  };
}

describe("critical path", () => {
  it("computes linear chain A(4)->B(6)->C(2) with 12h duration", () => {
    const graph = build_graph([task("A", 4), task("B", 6, ["A"]), task("C", 2, ["B"])]);
    const result = compute_critical_path(deliveryFor(["A", "B", "C"]), graph);

    expect(result.critical_path).toEqual(["A", "B", "C"]);
    expect(result.project_duration_hours).toBe(12);
    expect(result.per_task.every((entry) => entry.slack >= 0)).toBe(true);
  });

  it("computes diamond and reports slack for shorter branch", () => {
    const graph = build_graph([
      task("A", 4),
      task("B", 8, ["A"]),
      task("C", 3, ["A"]),
      task("D", 2, ["B", "C"]),
    ]);
    const result = compute_critical_path(deliveryFor(["A", "B", "C", "D"]), graph);

    expect(result.critical_path).toEqual(["A", "B", "D"]);
    expect(result.project_duration_hours).toBe(14);

    const c = result.per_task.find((entry) => entry.id === "C");
    expect(c).toBeDefined();
    expect(c?.slack).toBeCloseTo(5, 6);
    expect(c?.on_critical_path).toBe(false);
  });

  it("marks parallel equal-length chains as critical", () => {
    const graph = build_graph([
      task("A", 4),
      task("B", 6, ["A"]),
      task("C", 5),
      task("D", 5, ["C"]),
    ]);
    const result = compute_critical_path(deliveryFor(["A", "B", "C", "D"]), graph);

    expect(result.project_duration_hours).toBe(10);
    const critical = new Set(result.critical_path);
    expect(critical).toEqual(new Set(["A", "B", "C", "D"]));
  });

  it("handles single-task delivery as critical path", () => {
    const graph = build_graph([task("A", 3)]);
    const result = compute_critical_path(deliveryFor(["A"]), graph);
    expect(result.critical_path).toEqual(["A"]);
    expect(result.project_duration_hours).toBe(3);
    expect(result.per_task).toHaveLength(1);
  });

  it("works against fixture graph and maintains invariants", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const fixtureRoot = path.resolve(here, "../../__fixtures__/sample-coop");
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-cpm-fixture-"));
    try {
      fs.cpSync(fixtureRoot, tempRoot, { recursive: true });
      const coopDir = path.join(tempRoot, ".coop");
      const graph = load_graph(coopDir);
      const delivery = graph.deliveries.get("DEL-01");
      if (!delivery) {
        throw new Error("Fixture delivery DEL-01 missing.");
      }

      const result = compute_critical_path(delivery, graph);
      expect(result.per_task.length).toBeGreaterThanOrEqual(8);
      expect(result.critical_path.length).toBeGreaterThan(0);

      for (const entry of result.per_task) {
        expect(entry.slack).toBeGreaterThanOrEqual(-1e-9);
        expect(entry.EF).toBeGreaterThanOrEqual(entry.ES);
        expect(entry.LF).toBeGreaterThanOrEqual(entry.LS);
      }

      const sumDurations = result.per_task.reduce((sum, entry) => sum + (entry.EF - entry.ES), 0);
      expect(result.project_duration_hours).toBeLessThanOrEqual(sumDurations);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
