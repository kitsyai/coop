import { describe, expect, it } from "vitest";

import { build_graph } from "../../graph";
import type { Delivery } from "../../models/delivery";
import type { HumanResource, ResourceProfile } from "../../models/resource";
import type { Task } from "../../models/task";
import type { Track } from "../../models/track";
import { analyze_what_if } from "../what-if";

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
    },
    ...overrides,
  };
}

function resource(hours_per_week: number): HumanResource {
  return {
    id: "backend_team",
    type: "human",
    members: [{ id: "dev1", hours_per_week }],
    defaults: {
      hours_per_week,
    },
    overhead: {
      meetings_percent: 0,
      context_switch_percent: 0,
    },
  };
}

function graphWith(
  tasks: Task[],
  options: {
    deliveries?: Delivery[];
    resources?: ResourceProfile[];
    tracks?: Track[];
  } = {},
) {
  return build_graph(tasks, {
    deliveries: new Map((options.deliveries ?? []).map((value) => [value.id, value])),
    resources: new Map((options.resources ?? [resource(20)]).map((value) => [value.id, value])),
    tracks: new Map((options.tracks ?? [track()]).map((value) => [value.id, value])),
  });
}

describe("what-if analysis", () => {
  it("removing a task reduces effort and pulls projected date earlier", () => {
    const tasks = [
      task({ id: "A", resources: { human_hours: 8 } }),
      task({ id: "B", depends_on: ["A"], resources: { human_hours: 8 } }),
      task({ id: "C", depends_on: ["A", "B"], resources: { human_hours: 8 } }),
      task({ id: "D", depends_on: ["A"], resources: { human_hours: 8 } }),
    ];
    const del = delivery({
      scope: { include: ["A", "B", "C", "D"], exclude: [] },
      target_date: "2026-04-30",
      budget: { engineering_hours: 60 },
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(8)],
    });

    const result = analyze_what_if(
      { delivery_id: "DEL-1", graph, today: "2026-03-10" },
      { kind: "without", task_id: "C" },
    );

    expect(result.scenario.summary.effort_hours.required).toBeLessThan(result.baseline.summary.effort_hours.required);
    expect((result.scenario.summary.dates.projected ?? "") <= (result.baseline.summary.dates.projected ?? "")).toBe(true);
  });

  it("adding capacity reduces utilization", () => {
    const tasks = [
      task({ id: "A", resources: { human_hours: 12 } }),
      task({ id: "B", resources: { human_hours: 12 } }),
    ];
    const del = delivery({
      scope: { include: ["A", "B"], exclude: [] },
      target_date: "2026-03-31",
      budget: { engineering_hours: 40 },
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(12)],
    });

    const result = analyze_what_if(
      { delivery_id: "DEL-1", graph, today: "2026-03-10" },
      { kind: "add_member", target: "backend" },
    );

    const baselineUtilization = result.baseline.simulation.utilization_by_track.find((entry) => entry.track === "backend");
    const scenarioUtilization = result.scenario.simulation.utilization_by_track.find((entry) => entry.track === "backend");
    expect((scenarioUtilization?.utilization ?? 1) < (baselineUtilization?.utilization ?? 1)).toBe(true);
  });

  it("shifting deadline changes buffer", () => {
    const tasks = [task({ id: "A", resources: { human_hours: 8 } })];
    const del = delivery({
      scope: { include: ["A"], exclude: [] },
      target_date: "2026-03-20",
      budget: { engineering_hours: 20 },
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(8)],
    });

    const result = analyze_what_if(
      { delivery_id: "DEL-1", graph, today: "2026-03-10" },
      { kind: "target", target_date: "2026-03-31" },
    );

    expect(result.baseline.summary.dates.buffer_days).not.toBe(result.scenario.summary.dates.buffer_days);
    expect(result.scenario.summary.dates.target).toBe("2026-03-31");
  });

  it("does not mutate the original graph", () => {
    const tasks = [
      task({ id: "A", resources: { human_hours: 8 } }),
      task({ id: "B", depends_on: ["A"], resources: { human_hours: 8 } }),
    ];
    const del = delivery({
      scope: { include: ["A", "B"], exclude: [] },
    });
    const graph = graphWith(tasks, {
      deliveries: [del],
      resources: [resource(8)],
    });

    analyze_what_if(
      { delivery_id: "DEL-1", graph, today: "2026-03-10" },
      [
        { kind: "without", task_id: "B" },
        { kind: "target", target_date: "2026-03-31" },
        { kind: "add_member", target: "backend" },
      ],
    );

    expect(graph.deliveries.get("DEL-1")?.target_date).toBe("2026-04-15");
    expect(graph.deliveries.get("DEL-1")?.scope.include).toEqual(["A", "B"]);
    expect((graph.resources.get("backend_team") as HumanResource).members).toHaveLength(1);
  });
});
