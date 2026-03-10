import { describe, expect, it } from "vitest";

import { build_graph, compute_critical_path } from "../../graph";
import type { CoopConfig } from "../../models/config";
import type { Delivery } from "../../models/delivery";
import type { Task } from "../../models/task";
import {
  complexity_penalty,
  compute_score,
  critical_path_weight,
  dependency_unlock_weight,
  determinism_weight,
  executor_fit_weight,
  priority_weight,
  risk_penalty,
  type_weight,
  urgency_weight,
} from "../scorer";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-1",
    title: "Task",
    type: "feature",
    status: "todo",
    created: "2026-03-10",
    updated: "2026-03-10",
    depends_on: [],
    ...overrides,
  };
}

function delivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    id: "DEL-1",
    name: "Delivery",
    status: "planning",
    target_date: "2026-03-30",
    started_date: null,
    delivered_date: null,
    budget: {},
    capacity_profiles: [],
    scope: {
      include: [],
      exclude: [],
    },
    ...overrides,
  };
}

function config(overrides: Partial<CoopConfig> = {}): CoopConfig {
  return {
    version: 2,
    project: {
      name: "COOP",
      id: "coop",
    },
    ...overrides,
  };
}

describe("scorer", () => {
  it("maps priority weights (p0=100, p3=25)", () => {
    expect(priority_weight(task({ priority: "p0" }))).toBe(100);
    expect(priority_weight(task({ priority: "p3" }))).toBe(25);
  });

  it("computes urgency from delivery target date", () => {
    const deliveries = new Map<string, Delivery>([
      ["DEL-1", delivery({ id: "DEL-1", target_date: "2026-03-13" })],
      ["DEL-2", delivery({ id: "DEL-2", target_date: "2026-03-30" })],
    ]);

    const near = urgency_weight(task({ delivery: "DEL-1" }), deliveries, "2026-03-10");
    const far = urgency_weight(task({ delivery: "DEL-2" }), deliveries, "2026-03-10");
    expect(near).toBe(40);
    expect(far).toBe(10);
  });

  it("returns urgency 0 for tasks without delivery", () => {
    const deliveries = new Map<string, Delivery>([["DEL-1", delivery()]]);
    expect(urgency_weight(task({ delivery: null }), deliveries, "2026-03-10")).toBe(0);
  });

  it("scores dependency unlock based on direct blocked dependents", () => {
    const graph = build_graph([
      task({ id: "A" }),
      task({ id: "B", status: "blocked", depends_on: ["A"] }),
      task({ id: "C", status: "blocked", depends_on: ["A"] }),
      task({ id: "D", status: "blocked", depends_on: ["A"] }),
      task({ id: "E", status: "blocked", depends_on: ["A"] }),
      task({ id: "F", status: "blocked", depends_on: ["A"] }),
    ]);
    expect(dependency_unlock_weight("A", graph)).toBe(30);
  });

  it("adds transitive unlock bonus (depth-2 blocked tasks)", () => {
    const graph = build_graph([
      task({ id: "A" }),
      task({ id: "B", status: "blocked", depends_on: ["A"] }),
      task({ id: "C", status: "blocked", depends_on: ["A"] }),
      task({ id: "X", status: "blocked", depends_on: ["B"] }),
      task({ id: "Y", status: "blocked", depends_on: ["C"] }),
    ]);
    expect(dependency_unlock_weight("A", graph)).toBe(14);
  });

  it("returns critical path boost only for critical members", () => {
    const d = delivery({
      id: "DEL-1",
      scope: { include: ["A", "B", "C"], exclude: [] },
    });
    const graph = build_graph(
      [
        task({ id: "A", resources: { human_hours: 4 } }),
        task({ id: "B", depends_on: ["A"], resources: { human_hours: 6 } }),
        task({ id: "C", depends_on: ["B"], resources: { human_hours: 2 } }),
      ],
      { deliveries: new Map([["DEL-1", d]]) },
    );
    const cpm = compute_critical_path(d, graph);

    expect(critical_path_weight("B", cpm)).toBe(35);
    expect(critical_path_weight("Z", cpm)).toBe(0);
  });

  it("maps determinism weights", () => {
    expect(determinism_weight(task({ determinism: "high" }))).toBe(30);
    expect(determinism_weight(task({ determinism: "experimental" }))).toBe(-10);
  });

  it("scores executor fit for ai/human/ci and mismatch cases", () => {
    expect(executor_fit_weight(task({ determinism: "high" }), "ai")).toBe(15);
    expect(executor_fit_weight(task({ determinism: "experimental" }), "ai")).toBe(-15);
    expect(executor_fit_weight(task({ determinism: "low" }), "human")).toBe(15);
    expect(executor_fit_weight(task({ type: "feature", determinism: "high" }), "human")).toBe(-15);

    const ciGood = task({
      type: "chore",
      execution: {
        executor: "ci",
        runbook: [
          { step: "1", action: "run", command: "pnpm test" },
          { step: "2", action: "run", command: "pnpm lint" },
        ],
      },
    });
    expect(executor_fit_weight(ciGood, "ci")).toBe(10);
    expect(executor_fit_weight(task({ type: "chore" }), "ci")).toBe(-15);
  });

  it("maps type weights (bug +10, spike +5)", () => {
    expect(type_weight(task({ type: "bug" }))).toBe(10);
    expect(type_weight(task({ type: "spike" }))).toBe(5);
    expect(type_weight(task({ type: "feature" }))).toBe(0);
  });

  it("maps complexity penalties and falls back to config default complexity", () => {
    expect(complexity_penalty(task({ complexity: "medium" }))).toBe(-10);
    expect(complexity_penalty(task({ complexity: "unknown" }))).toBe(-40);
    expect(
      complexity_penalty(
        task({
          complexity: undefined,
          estimate: undefined,
        }),
        config({
          defaults: {
            task: { complexity: "large" },
          },
        }),
      ),
    ).toBe(-25);
  });

  it("maps risk penalties and defaults to 0 when risk is missing", () => {
    expect(risk_penalty(task({ risk: { level: "high" } }))).toBe(-25);
    expect(risk_penalty(task({ risk: undefined }))).toBe(0);
  });

  it("applies configurable weight overrides from config.scheduling.weights", () => {
    const graph = build_graph([task({ id: "A", priority: "p1", type: "bug" })]);
    const score = compute_score(graph.nodes.get("A")!, graph, {
      today: "2026-03-10",
      config: config({
        scheduling: {
          weights: {
            priority: { p1: 88 },
            type: { bug: 3 },
          } as unknown as Record<string, number>,
        },
      }),
    });
    expect(score).toBe(88 + 0 + 0 + 0 + 15 + 0 + 3 - 10 + 0);
  });

  it("composite score equals sum of all component functions", () => {
    const tasks = [
      task({
        id: "A",
        type: "bug",
        priority: "p0",
        determinism: "high",
        complexity: "small",
        risk: { level: "medium" },
        delivery: "DEL-1",
      }),
      task({ id: "B", status: "blocked", depends_on: ["A"] }),
      task({ id: "C", status: "blocked", depends_on: ["A"] }),
      task({ id: "D", status: "blocked", depends_on: ["A"] }),
    ];
    const del = delivery({
      id: "DEL-1",
      target_date: "2026-03-13",
      scope: { include: ["A", "B", "C", "D"], exclude: [] },
    });
    const graph = build_graph(tasks, { deliveries: new Map([["DEL-1", del]]) });
    const cpm = compute_critical_path(del, graph);
    const a = graph.nodes.get("A");
    if (!a) throw new Error("Task A missing.");

    const expected =
      priority_weight(a) +
      urgency_weight(a, graph.deliveries, "2026-03-10") +
      dependency_unlock_weight(a.id, graph) +
      critical_path_weight(a.id, cpm) +
      determinism_weight(a) +
      executor_fit_weight(a, "ai") +
      type_weight(a) +
      complexity_penalty(a) +
      risk_penalty(a);

    expect(
      compute_score(a, graph, {
        deliveries: graph.deliveries,
        cpm,
        today: "2026-03-10",
        target_executor: "ai",
      }),
    ).toBe(expected);
  });
});

