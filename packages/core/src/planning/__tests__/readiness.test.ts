import { describe, expect, it } from "vitest";

import { build_graph } from "../../graph/dag";
import type { Task } from "../../models/task";
import {
  compute_all_readiness,
  compute_readiness,
  compute_readiness_with_corrections,
  partition_by_readiness,
} from "../readiness";

function task(id: string, status: Task["status"], depends_on: string[] = []): Task {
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

describe("readiness engine", () => {
  it("task with no dependencies is ready", () => {
    const graph = build_graph([task("PM-100", "todo")]);
    expect(compute_readiness(graph.nodes.get("PM-100")!, graph)).toBe("ready");
  });

  it("task with all deps done is ready", () => {
    const graph = build_graph([
      task("PM-100", "done"),
      task("PM-101", "todo", ["PM-100"]),
    ]);
    expect(compute_readiness(graph.nodes.get("PM-101")!, graph)).toBe("ready");
  });

  it("task with one dep not done is blocked", () => {
    const graph = build_graph([
      task("PM-100", "in_progress"),
      task("PM-101", "todo", ["PM-100"]),
    ]);
    expect(compute_readiness(graph.nodes.get("PM-101")!, graph)).toBe("blocked");
  });

  it("task with dep canceled is ready", () => {
    const graph = build_graph([
      task("PM-100", "canceled"),
      task("PM-101", "todo", ["PM-100"]),
    ]);
    expect(compute_readiness(graph.nodes.get("PM-101")!, graph)).toBe("ready");
  });

  it("task in_progress stays in_progress regardless of deps", () => {
    const graph = build_graph([
      task("PM-100", "todo"),
      task("PM-101", "in_progress", ["PM-100"]),
    ]);
    expect(compute_readiness(graph.nodes.get("PM-101")!, graph)).toBe("in_progress");
  });

  it("task in_review maps to waiting_review", () => {
    const graph = build_graph([task("PM-100", "in_review")]);
    expect(compute_readiness(graph.nodes.get("PM-100")!, graph)).toBe("waiting_review");
  });

  it("task done maps to done", () => {
    const graph = build_graph([task("PM-100", "done")]);
    expect(compute_readiness(graph.nodes.get("PM-100")!, graph)).toBe("done");
  });

  it("auto-correction emits blocked->todo when deps are done", () => {
    const graph = build_graph([
      task("PM-100", "done"),
      task("PM-101", "blocked", ["PM-100"]),
    ]);
    const result = compute_readiness_with_corrections(graph);
    expect(result.readiness.get("PM-101")).toBe("ready");
    expect(result.corrections).toHaveLength(1);
    expect(result.corrections[0]).toMatchObject({
      task_id: "PM-101",
      from: "blocked",
      to: "todo",
      type: "task.transitioned",
    });
  });

  it("todo with unresolved dependency is treated as blocked and emits warning", () => {
    const graph = build_graph([
      task("PM-100", "todo"),
      task("PM-101", "todo", ["PM-100"]),
    ]);
    const result = compute_readiness_with_corrections(graph);
    expect(result.readiness.get("PM-101")).toBe("blocked");
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0].task_id).toBe("PM-101");
  });

  it("compute_all_readiness and partition_by_readiness return consistent buckets", () => {
    const graph = build_graph([
      task("PM-100", "done"),
      task("PM-101", "todo", ["PM-100"]),
      task("PM-102", "todo", ["PM-999"]),
      task("PM-103", "in_progress"),
      task("PM-104", "in_review"),
    ]);

    const all = compute_all_readiness(graph);
    const partitions = partition_by_readiness(graph);

    expect(all.get("PM-100")).toBe("done");
    expect(all.get("PM-101")).toBe("ready");
    expect(all.get("PM-102")).toBe("blocked");
    expect(all.get("PM-103")).toBe("in_progress");
    expect(all.get("PM-104")).toBe("waiting_review");

    expect(partitions.done.map((task) => task.id)).toContain("PM-100");
    expect(partitions.ready.map((task) => task.id)).toContain("PM-101");
    expect(partitions.blocked.map((task) => task.id)).toContain("PM-102");
    expect(partitions.in_progress.map((task) => task.id)).toContain("PM-103");
    expect(partitions.waiting_review.map((task) => task.id)).toContain("PM-104");
  });
});
