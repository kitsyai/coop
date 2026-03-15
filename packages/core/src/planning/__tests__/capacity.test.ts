import { describe, expect, it } from "vitest";

import type { Delivery } from "../../models/delivery";
import type { HumanResource, ResourceProfile } from "../../models/resource";
import type { Task } from "../../models/task";
import type { Track } from "../../models/track";
import type { TaskGraph } from "../../graph/types";
import {
  allocate,
  allocate_ai,
  allocate_ai_tokens,
  build_capacity_ledger,
  check_wip,
  effective_weekly_hours,
  get_remaining_tokens,
  type CapacityLedger,
} from "../capacity";

function baseTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-101",
    title: "Task",
    type: "feature",
    status: "todo",
    created: "2026-03-06",
    updated: "2026-03-06",
    ...overrides,
  };
}

function humanProfile(overrides: Partial<HumanResource> = {}): HumanResource {
  return {
    id: "backend_team",
    type: "human",
    members: [
      { id: "a", hours_per_week: 40 },
      { id: "b", hours_per_week: 40 },
      { id: "c", hours_per_week: 40 },
    ],
    overhead: {
      meetings_percent: 15,
      context_switch_percent: 10,
    },
    ...overrides,
  };
}

function baseDelivery(overrides: Partial<Delivery> = {}): Delivery {
  return {
    id: "DEL-1",
    name: "Delivery",
    status: "planning",
    target_date: "2026-03-31",
    started_date: null,
    delivered_date: null,
    budget: {},
    capacity_profiles: ["backend_team"],
    scope: {
      include: [],
      exclude: [],
    },
    ...overrides,
  };
}

function emptyGraph(tasks: Task[]): TaskGraph {
  const nodes = new Map<string, Task>(tasks.map((task) => [task.id, task]));
  return {
    nodes,
    forward: new Map(),
    reverse: new Map(),
    topological_order: [],
    tracks: new Map(),
    resources: new Map(),
    deliveries: new Map(),
  };
}

describe("capacity planning", () => {
  it("computes effective weekly hours with overhead (3x40h, 15% meetings, 10% context switch)", () => {
    const hours = effective_weekly_hours(humanProfile(), "2026-03-09", "2026-03-15");
    expect(hours).toBeCloseTo(91.8, 5);
  });

  it("deducts PTO/unavailability windows from weekly hours", () => {
    const profile = humanProfile({
      members: [
        {
          id: "a",
          hours_per_week: 40,
          availability: [{ from: "2026-03-10", to: "2026-03-11", hours_per_day: 0 }],
        },
      ],
      overhead: {
        meetings_percent: 0,
        context_switch_percent: 0,
      },
    });
    const hours = effective_weekly_hours(profile, "2026-03-09", "2026-03-15");
    expect(hours).toBe(24);
  });

  it("allocates a 6h task successfully in a 91.8h week", () => {
    const resources = new Map<string, ResourceProfile>([["backend_team", humanProfile()]]);
    const ledger = build_capacity_ledger(baseDelivery(), resources, "2026-03-09");
    const result = allocate(
      ledger,
      baseTask({
        track: "backend",
        resources: { human_hours: 6 },
      }),
      0,
    );
    expect(result.success).toBe(true);
    expect(result.duration_weeks).toBe(1);
  });

  it("spans a task across two weeks when first week capacity is nearly full", () => {
    const ledger: CapacityLedger = {
      slots: new Map([["backend", new Map([[0, 2], [1, 10]])]]),
      weeks: new Map([
        [0, { start: "2026-03-09", end: "2026-03-15" }],
        [1, { start: "2026-03-16", end: "2026-03-22" }],
      ]),
      ai_tokens: new Map(),
      ai_tokens_by_agent: new Map(),
      ai_tokens_consumed_by_agent: new Map(),
    };

    const result = allocate(
      ledger,
      baseTask({
        track: "backend",
        resources: { human_hours: 6 },
      }),
      0,
    );

    expect(result.success).toBe(true);
    expect(result.start_week).toBe(0);
    expect(result.end_week).toBe(1);
    expect(result.duration_weeks).toBe(2);
    expect(ledger.slots.get("backend")?.get(0)).toBe(0);
    expect(ledger.slots.get("backend")?.get(1)).toBe(6);
  });

  it("enforces WIP limits (6 in progress/review tasks with limit 6 is blocked)", () => {
    const track: Track = {
      id: "backend",
      name: "Backend",
      capacity_profiles: [],
      constraints: {
        max_concurrent_tasks: 6,
      },
    };

    const tasks = [
      baseTask({ id: "PM-1", track: "backend", status: "in_progress" }),
      baseTask({ id: "PM-2", track: "backend", status: "in_progress" }),
      baseTask({ id: "PM-3", track: "backend", status: "in_progress" }),
      baseTask({ id: "PM-4", track: "backend", status: "in_progress" }),
      baseTask({ id: "PM-5", track: "backend", status: "in_progress" }),
      baseTask({ id: "PM-6", track: "backend", status: "in_review" }),
    ];
    const graph = emptyGraph(tasks);
    expect(check_wip(track, graph)).toBe(false);
  });

  it("allocates AI tokens and fails when day budget is exhausted", () => {
    const ledger: CapacityLedger = {
      slots: new Map(),
      weeks: new Map(),
      ai_tokens: new Map([["2026-03-10", 100]]),
      ai_tokens_by_agent: new Map(),
      ai_tokens_consumed_by_agent: new Map(),
    };

    const first = allocate_ai(
      ledger,
      baseTask({
        resources: { ai_tokens: 80 },
      }),
      "2026-03-10",
    );
    expect(first.success).toBe(true);
    expect(ledger.ai_tokens.get("2026-03-10")).toBe(20);

    const second = allocate_ai(
      ledger,
      baseTask({
        resources: { ai_tokens: 30 },
      }),
      "2026-03-10",
    );
    expect(second.success).toBe(false);
    expect(second.reason).toBe("ai_capacity_exhausted");
  });

  it("tracks per-agent token allocation and remaining capacity", () => {
    const ledger: CapacityLedger = {
      slots: new Map(),
      weeks: new Map(),
      ai_tokens: new Map([["2026-03-10", 150]]),
      ai_tokens_by_agent: new Map([
        ["claude-sonnet", new Map([["2026-03-10", 120]])],
        ["claude-opus", new Map([["2026-03-10", 30]])],
      ]),
      ai_tokens_consumed_by_agent: new Map(),
    };

    expect(get_remaining_tokens(ledger, "claude-sonnet", "2026-03-10")).toBe(120);
    expect(allocate_ai_tokens(ledger, "claude-sonnet", 80, "2026-03-10")).toBe(true);
    expect(get_remaining_tokens(ledger, "claude-sonnet", "2026-03-10")).toBe(40);
    expect(ledger.ai_tokens.get("2026-03-10")).toBe(70);
    expect(allocate_ai_tokens(ledger, "claude-opus", 40, "2026-03-10")).toBe(false);
  });
});
