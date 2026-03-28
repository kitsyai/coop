import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { build_graph, load_graph } from "../../graph";
import type { Delivery } from "../../models/delivery";
import type { HumanResource, ResourceProfile } from "../../models/resource";
import type { Task } from "../../models/task";
import type { Track } from "../../models/track";
import { analyze_feasibility } from "../feasibility";
import { schedule_next } from "../scheduler";
import { simulate_schedule } from "../simulator";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-1",
    title: "Task",
    type: "feature",
    status: "todo",
    created: "2026-03-10",
    updated: "2026-03-10",
    track: "backend",
    depends_on: [],
    complexity: "small",
    ...overrides,
  };
}

function delivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    id: "DEL-1",
    name: "MVP",
    status: "planning",
    target_date: "2026-04-15",
    started_date: null,
    delivered_date: null,
    budget: {
      engineering_hours: 80,
      cost_usd: 10000,
    },
    capacity_profiles: ["backend_team"],
    scope: {
      include: [],
      exclude: [],
    },
    ...overrides,
  };
}

function track(overrides: Partial<Track> = {}): Track {
  return {
    id: "backend",
    name: "Backend",
    capacity_profiles: ["backend_team"],
    constraints: {
      max_concurrent_tasks: 6,
      allowed_types: ["feature", "bug", "chore", "spike"],
    },
    ...overrides,
  };
}

function resource(hours_per_week: number): HumanResource {
  return {
    id: "backend_team",
    type: "human",
    members: [{ id: "dev1", hours_per_week }],
    overhead: {
      meetings_percent: 0,
      context_switch_percent: 0,
    },
  };
}

function graphWith(
  tasks: Task[],
  options: {
    tracks?: Track[];
    resources?: ResourceProfile[];
    deliveries?: Delivery[];
  } = {},
) {
  const tracks = new Map((options.tracks ?? [track()]).map((value) => [value.id, value]));
  const resources = new Map(
    (options.resources ?? [resource(20)]).map((value) => [value.id, value]),
  );
  const deliveries = new Map((options.deliveries ?? []).map((value) => [value.id, value]));
  return build_graph(tasks, { tracks, resources, deliveries });
}

describe("phase 2.5 planning pipeline", () => {
  it("schedule_next returns ready tasks sorted by score", () => {
    const tasks = [
      task({ id: "A", type: "bug", priority: "p1", complexity: "small" }),
      task({ id: "B", type: "feature", priority: "p2", complexity: "medium" }),
      task({ id: "C", priority: "p0", depends_on: ["A"] }),
    ];
    const graph = graphWith(tasks);

    const result = schedule_next(graph, { today: "2026-03-10" });
    expect(result.map((entry) => entry.task.id)).toEqual(["A", "B"]);
    expect(result[0]?.score).toBeGreaterThan(result[1]?.score ?? 0);
  });

  it("schedule_next applies track filter", () => {
    const tasks = [
      task({ id: "A", track: "backend" }),
      task({ id: "B", track: "frontend" }),
    ];
    const graph = graphWith(tasks, {
      tracks: [
        track({ id: "backend", capacity_profiles: ["backend_team"] }),
        track({ id: "frontend", name: "Frontend", capacity_profiles: ["backend_team"] }),
      ],
    });

    const result = schedule_next(graph, { track: "backend", today: "2026-03-10" });
    expect(result).toHaveLength(1);
    expect(result[0]?.task.id).toBe("A");
  });

  it("schedule_next prioritizes a promoted task at the top of the same track lens", () => {
    const tasks = [
      task({ id: "A", priority: "p0", track: "backend" }),
      task({
        id: "B",
        priority: "p0",
        track: "backend",
        promoted_at: "2026-03-10T10:00:00.000Z",
        promoted_track: "backend",
      }),
    ];
    const graph = graphWith(tasks);

    const result = schedule_next(graph, { track: "backend", today: "2026-03-10" });
    expect(result.map((entry) => entry.task.id)).toEqual(["B", "A"]);
  });

  it("simulate_schedule respects dependency ordering and earliest-start rules", () => {
    const tasks = [
      task({ id: "A", resources: { human_hours: 12 } }),
      task({ id: "B", depends_on: ["A"], resources: { human_hours: 6 } }),
    ];
    const del = delivery({
      scope: { include: ["A", "B"], exclude: [] },
      target_date: "2026-04-30",
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(10)],
    });

    const simulation = simulate_schedule(tasks, graph, del, "2026-03-10");
    expect(simulation.error).toBeUndefined();
    expect(simulation.schedule.A?.start_week).toBe(0);
    expect(simulation.schedule.B?.start_week).toBeGreaterThan(simulation.schedule.A?.end_week ?? -1);
  });

  it("simulate_schedule respects track WIP limits", () => {
    const tasks = [
      task({ id: "A", resources: { human_hours: 6 } }),
      task({ id: "B", resources: { human_hours: 6 } }),
    ];
    const del = delivery({
      scope: { include: ["A", "B"], exclude: [] },
      target_date: "2026-03-31",
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(20)],
      tracks: [track({ constraints: { max_concurrent_tasks: 1 } })],
    });

    const simulation = simulate_schedule(tasks, graph, del, "2026-03-10");
    expect(simulation.error).toBeUndefined();
    expect(simulation.schedule.A?.start_week).toBe(0);
    expect(simulation.schedule.B?.start_week).toBe(1);
  });

  it("feasibility marks delivery feasible when within budget and schedule", () => {
    const tasks = [
      task({ id: "A", resources: { human_hours: 4 } }),
      task({ id: "B", depends_on: ["A"], resources: { human_hours: 6 } }),
    ];
    const del = delivery({
      scope: { include: ["A", "B"], exclude: [] },
      budget: { engineering_hours: 20 },
      target_date: "2026-04-30",
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(20)],
    });

    const result = analyze_feasibility("DEL-1", graph, "2026-03-10");
    expect(result.status).toBe("FEASIBLE");
    expect(result.summary.effort_hours.required).toBe(10);
  });

  it("feasibility flags budget exceeded deliveries", () => {
    const tasks = [task({ id: "A", resources: { human_hours: 10 } })];
    const del = delivery({
      scope: { include: ["A"], exclude: [] },
      budget: { engineering_hours: 5 },
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(20)],
    });

    const result = analyze_feasibility("DEL-1", graph, "2026-03-10");
    expect(result.status).toBe("NOT_FEASIBLE");
    expect(result.risks.some((risk) => risk.type === "budget_exceeded")).toBe(true);
  });

  it("feasibility flags schedule exceeded when projected completion is past target", () => {
    const tasks = [task({ id: "A", resources: { human_hours: 10 } })];
    const del = delivery({
      scope: { include: ["A"], exclude: [] },
      budget: { engineering_hours: 20 },
      target_date: "2026-03-10",
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(20)],
    });

    const result = analyze_feasibility("DEL-1", graph, "2026-03-10");
    expect(result.status).toBe("NOT_FEASIBLE");
    expect(result.risks.some((risk) => risk.type === "schedule_exceeded")).toBe(true);
  });

  it("feasibility detects high-utilization track risk", () => {
    const tasks = [task({ id: "A", resources: { human_hours: 9 } })];
    const del = delivery({
      scope: { include: ["A"], exclude: [] },
      target_date: "2026-03-12",
      budget: { engineering_hours: 20 },
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(10)],
    });

    const result = analyze_feasibility("DEL-1", graph, "2026-03-10");
    expect(result.risks.some((risk) => risk.type === "high_utilization" && risk.track === "backend")).toBe(true);
  });

  it("runs feasibility end-to-end on sample fixture delivery", () => {
    const here = path.dirname(fileURLToPath(import.meta.url));
    const fixtureRoot = path.resolve(here, "../../__fixtures__/sample-coop");
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-scheduler-fixture-"));
    try {
      fs.cpSync(fixtureRoot, tempRoot, { recursive: true });
      const coopDir = path.join(tempRoot, ".coop");
      const graph = load_graph(coopDir);

      const result = analyze_feasibility("DEL-01", graph, "2026-03-10");
      expect(result.summary.total_tasks).toBeGreaterThanOrEqual(8);
      expect(result.summary.critical_path.length).toBeGreaterThan(0);
      expect(result.simulation.schedule["PM-100"]).toBeDefined();
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
