import { describe, expect, it } from "vitest";

import { build_graph } from "../../graph";
import type { Delivery } from "../../models/delivery";
import type { HumanResource } from "../../models/resource";
import type { Task } from "../../models/task";
import type { Track } from "../../models/track";
import { monte_carlo_forecast, sample_pert_beta } from "../";

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function toDayOffset(origin: string, value: string | null): number {
  if (!value) return Number.NaN;
  const from = new Date(`${origin}T00:00:00.000Z`);
  const to = new Date(`${value}T00:00:00.000Z`);
  return Math.round((to.getTime() - from.getTime()) / (24 * 60 * 60 * 1000));
}

function makeTask(id: string, depends_on: string[] = [], estimate?: Task["estimate"]): Task {
  return {
    id,
    title: `Task ${id}`,
    type: "feature",
    status: "todo",
    created: "2026-03-10",
    updated: "2026-03-10",
    track: "backend",
    depends_on,
    complexity: "small",
    estimate:
      estimate ??
      {
        optimistic_hours: 2,
        expected_hours: 4,
        pessimistic_hours: 8,
      },
  };
}

function fixture(
  tasks: Task[],
  options: { targetDate?: string; memberHoursPerWeek?: number } = {},
): { delivery: Delivery; graph: ReturnType<typeof build_graph> } {
  const delivery: Delivery = {
    id: "DEL-1",
    name: "MVP",
    status: "planning",
    target_date: options.targetDate ?? "2026-04-15",
    started_date: null,
    delivered_date: null,
    budget: { engineering_hours: 500 },
    capacity_profiles: ["backend_team"],
    scope: {
      include: tasks.map((task) => task.id),
      exclude: [],
    },
  };

  const track: Track = {
    id: "backend",
    name: "Backend",
    capacity_profiles: ["backend_team"],
    constraints: {
      max_concurrent_tasks: 20,
    },
  };

  const resource: HumanResource = {
    id: "backend_team",
    type: "human",
    members: [{ id: "dev1", hours_per_week: options.memberHoursPerWeek ?? 80 }],
    overhead: {
      meetings_percent: 0,
      context_switch_percent: 0,
    },
  };

  return {
    delivery,
    graph: build_graph(tasks, {
      tracks: new Map([[track.id, track]]),
      resources: new Map([[resource.id, resource]]),
      deliveries: new Map([[delivery.id, delivery]]),
    }),
  };
}

describe("monte carlo forecasting", () => {
  it("samples PERT-Beta values within optimistic/pessimistic bounds", () => {
    const rng = seeded(42);
    for (let i = 0; i < 500; i += 1) {
      const sample = sample_pert_beta(2, 4, 8, rng);
      expect(sample).toBeGreaterThanOrEqual(2);
      expect(sample).toBeLessThanOrEqual(8);
    }
  });

  it("keeps percentile ordering monotonic", async () => {
    const tasks = [makeTask("A"), makeTask("B", ["A"]), makeTask("C", ["B"])];
    const { delivery, graph } = fixture(tasks);

    const result = await monte_carlo_forecast(delivery, graph, {
      iterations: 2000,
      today: "2026-03-10",
      rng: seeded(1),
    });

    expect(result.p50).toBeTruthy();
    expect(result.p75).toBeTruthy();
    expect(result.p85).toBeTruthy();
    expect(result.p95).toBeTruthy();
    expect((result.p50 ?? "") <= (result.p75 ?? "")).toBe(true);
    expect((result.p75 ?? "") <= (result.p85 ?? "")).toBe(true);
    expect((result.p85 ?? "") <= (result.p95 ?? "")).toBe(true);
  });

  it("is stable across runs within 5% for p50", async () => {
    const tasks = [makeTask("A"), makeTask("B", ["A"]), makeTask("C", ["B"]), makeTask("D", ["C"])];
    const { delivery, graph } = fixture(tasks);
    const today = "2026-03-10";

    const first = await monte_carlo_forecast(delivery, graph, {
      iterations: 3000,
      today,
      rng: seeded(100),
    });
    const second = await monte_carlo_forecast(delivery, graph, {
      iterations: 3000,
      today,
      rng: seeded(200),
    });

    const p50a = toDayOffset(today, first.p50);
    const p50b = toDayOffset(today, second.p50);
    const baseline = Math.max(1, Math.abs(p50a));
    const relativeDiff = Math.abs(p50a - p50b) / baseline;
    expect(relativeDiff).toBeLessThanOrEqual(0.05);
  });

  it("returns equal percentiles when all task durations have zero variance", async () => {
    const zero = { optimistic_hours: 6, expected_hours: 6, pessimistic_hours: 6 };
    const tasks = [makeTask("A", [], zero), makeTask("B", ["A"], zero), makeTask("C", ["B"], zero)];
    const { delivery, graph } = fixture(tasks);

    const result = await monte_carlo_forecast(delivery, graph, {
      iterations: 1000,
      today: "2026-03-10",
      rng: seeded(7),
    });

    expect(result.p50).toBe(result.p75);
    expect(result.p75).toBe(result.p85);
    expect(result.p85).toBe(result.p95);
  });

  it("matches single-thread and worker-thread forecasts for the same seed", async () => {
    const tasks = [makeTask("A"), makeTask("B", ["A"]), makeTask("C", ["B"]), makeTask("D", ["C"])];
    const { delivery, graph } = fixture(tasks);

    const single = await monte_carlo_forecast(delivery, graph, {
      iterations: 1500,
      workers: 1,
      today: "2026-03-10",
      seed: 12345,
    });
    const parallel = await monte_carlo_forecast(delivery, graph, {
      iterations: 1500,
      workers: 2,
      today: "2026-03-10",
      seed: 12345,
    });

    expect(parallel.successful_iterations).toBe(single.successful_iterations);
    expect(parallel.p50).toBe(single.p50);
    expect(parallel.p75).toBe(single.p75);
    expect(parallel.p85).toBe(single.p85);
    expect(parallel.p95).toBe(single.p95);
  }, 20_000);

  it("performance smoke: 200 tasks x 500 iterations completes under 30s", async () => {
    const tasks: Task[] = [];
    for (let i = 0; i < 200; i += 1) {
      const id = `T-${i + 1}`;
      tasks.push(makeTask(id, []));
    }
    const { delivery, graph } = fixture(tasks, {
      targetDate: "2026-12-31",
      memberHoursPerWeek: 200,
    });

    const started = Date.now();
    const result = await monte_carlo_forecast(delivery, graph, {
      iterations: 500,
      today: "2026-03-10",
      rng: seeded(999),
    });
    const elapsed = Date.now() - started;

    expect(result.successful_iterations).toBe(500);
    expect(elapsed).toBeLessThan(30_000);
  }, 35_000);
});
