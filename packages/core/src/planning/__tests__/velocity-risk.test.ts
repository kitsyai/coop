import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CoopEventEmitter } from "../../events";
import { build_graph } from "../../graph";
import type { Delivery } from "../../models/delivery";
import type { HumanResource } from "../../models/resource";
import type { Run } from "../../models/run";
import type { Task } from "../../models/task";
import type { Track } from "../../models/track";
import { writeYamlFile } from "../../parser";
import { compute_velocity, detect_delivery_risks, load_completed_runs } from "../";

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
    target_date: "2026-03-31",
    started_date: null,
    delivered_date: null,
    budget: {
      engineering_hours: 120,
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
      max_concurrent_tasks: 3,
    },
    ...overrides,
  };
}

function resource(hoursPerWeek: number): HumanResource {
  return {
    id: "backend_team",
    type: "human",
    members: [{ id: "dev1", hours_per_week: hoursPerWeek }],
    overhead: {
      meetings_percent: 0,
      context_switch_percent: 0,
    },
  };
}

function run(overrides: Partial<Run> = {}): Run {
  return {
    id: "RUN-1",
    task: "PM-1",
    executor: "mock",
    status: "completed",
    started: "2026-03-10T09:00:00.000Z",
    completed: "2026-03-10T11:00:00.000Z",
    steps: [
      {
        step: "generate",
        action: "generate",
        status: "completed",
        started: "2026-03-10T09:00:00.000Z",
        completed: "2026-03-10T11:00:00.000Z",
        duration_seconds: 7200,
      },
    ],
    resources_consumed: {
      ai_tokens: 100,
      compute_minutes: 120,
      file_changes: 1,
    },
    ...overrides,
  };
}

describe("velocity and risk detection", () => {
  it("loads completed runs and computes weekly velocity metrics", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-velocity-"));
    try {
      const coopDir = path.join(root, ".coop");
      const runsDir = path.join(coopDir, "runs");
      fs.mkdirSync(runsDir, { recursive: true });
      writeYamlFile(path.join(runsDir, "RUN-1.yml"), run() as unknown as Record<string, unknown>);
      writeYamlFile(
        path.join(runsDir, "RUN-2.yml"),
        run({
          id: "RUN-2",
          task: "PM-2",
          started: "2026-03-17T09:00:00.000Z",
          completed: "2026-03-17T10:00:00.000Z",
          steps: [
            {
              step: "generate",
              action: "generate",
              status: "completed",
              started: "2026-03-17T09:00:00.000Z",
              completed: "2026-03-17T10:00:00.000Z",
              duration_seconds: 3600,
            },
          ],
        }) as unknown as Record<string, unknown>,
      );

      const tasks = [
        task({ id: "PM-1", resources: { human_hours: 4 } }),
        task({ id: "PM-2", resources: { human_hours: 2 } }),
      ];
      const del = delivery({ scope: { include: ["PM-1", "PM-2"], exclude: [] } });
      const graph = build_graph(tasks, {
        deliveries: new Map([[del.id, del]]),
        resources: new Map([[resource(20).id, resource(20)]]),
        tracks: new Map([[track().id, track()]]),
      });

      const runs = load_completed_runs(coopDir);
      const metrics = compute_velocity(runs, 4, { today: "2026-03-18", graph });
      expect(runs).toHaveLength(2);
      expect(metrics.completed_runs).toBe(2);
      expect(metrics.tasks_completed_total).toBe(2);
      expect(metrics.delivered_hours_total).toBe(3);
      expect(metrics.accuracy_ratio).toBeCloseTo(0.5, 3);
      expect(metrics.points).toHaveLength(4);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("detects delivery risks and emits delivery.at_risk", () => {
    const tasks = [
      task({
        id: "A",
        resources: { human_hours: 12 },
        status: "todo",
        risk: { level: "high" },
      }),
      task({
        id: "B",
        depends_on: ["A"],
        resources: { human_hours: 12 },
        status: "todo",
      }),
    ];
    const del = delivery({
      scope: { include: ["A", "B"], exclude: [] },
      target_date: "2026-03-12",
      budget: { engineering_hours: 30 },
    });
    const graph = build_graph(tasks, {
      deliveries: new Map([[del.id, del]]),
      resources: new Map([[resource(12).id, resource(12)]]),
      tracks: new Map([[track().id, track()]]),
    });

    const emitter = new CoopEventEmitter();
    const emitted: string[][] = [];
    emitter.on("delivery.at_risk", (event) => {
      emitted.push(event.payload.risks);
    });

    const risks = detect_delivery_risks(
      del,
      graph,
      {
        window_weeks: 4,
        completed_runs: 0,
        tasks_completed_total: 0,
        delivered_hours_total: 0,
        tasks_completed_per_week: 0,
        hours_delivered_per_week: 0,
        accuracy_ratio: null,
        trend: "decelerating",
        points: [],
      },
      { today: "2026-03-10", eventEmitter: emitter },
    );

    expect(risks.some((risk) => risk.type === "behind_schedule")).toBe(true);
    expect(risks.some((risk) => risk.type === "capacity_crunch")).toBe(true);
    expect(risks.some((risk) => risk.type === "critical_path_not_started")).toBe(true);
    expect(risks.some((risk) => risk.type === "high_risk_critical_path")).toBe(true);
    expect(emitted).toHaveLength(1);
  });
});
