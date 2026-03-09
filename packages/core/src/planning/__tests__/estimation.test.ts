import { describe, expect, it } from "vitest";

import type { CoopConfig } from "../../models/config";
import type { Task } from "../../models/task";
import { effort_or_default, pert_hours, pert_stddev, task_effort_hours } from "../estimation";

function baseTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-101",
    title: "Estimate me",
    type: "feature",
    status: "todo",
    created: "2026-03-06",
    updated: "2026-03-06",
    ...overrides,
  };
}

function baseConfig(overrides: Partial<CoopConfig> = {}): CoopConfig {
  return {
    version: 2,
    project: {
      name: "COOP",
      id: "coop",
    },
    defaults: {
      task: {
        complexity: "medium",
      },
    },
    ...overrides,
  };
}

describe("estimation", () => {
  it("computes PERT hours using (opt + 4*exp + pess) / 6", () => {
    const hours = pert_hours({
      optimistic_hours: 4,
      expected_hours: 6,
      pessimistic_hours: 12,
    });
    expect(hours).toBeCloseTo(6.6666666667, 10);
    expect(Number(hours.toFixed(2))).toBe(6.67);
  });

  it("computes PERT stddev using (pess - opt) / 6", () => {
    const stddev = pert_stddev({
      optimistic_hours: 4,
      expected_hours: 6,
      pessimistic_hours: 12,
    });
    expect(stddev).toBeCloseTo(1.3333333333, 10);
    expect(Number(stddev.toFixed(2))).toBe(1.33);
  });

  it("uses effort priority: human_hours > estimate > complexity", () => {
    const task = baseTask({
      complexity: "small",
      estimate: {
        optimistic_hours: 1,
        expected_hours: 2,
        pessimistic_hours: 7,
      },
      resources: {
        human_hours: 10,
      },
    });
    expect(task_effort_hours(task)).toBe(10);
  });

  it("falls back to estimate when human_hours is missing", () => {
    const task = baseTask({
      estimate: {
        optimistic_hours: 2,
        expected_hours: 4,
        pessimistic_hours: 8,
      },
      complexity: "large",
    });
    expect(task_effort_hours(task)).toBeCloseTo((2 + 4 * 4 + 8) / 6, 10);
  });

  it("falls back to complexity hours for trivial/small/medium/large", () => {
    expect(task_effort_hours(baseTask({ complexity: "trivial" }))).toBe(1);
    expect(task_effort_hours(baseTask({ complexity: "small" }))).toBe(4);
    expect(task_effort_hours(baseTask({ complexity: "medium" }))).toBe(12);
    expect(task_effort_hours(baseTask({ complexity: "large" }))).toBe(32);
  });

  it("throws when complexity is unknown without estimate", () => {
    expect(() => task_effort_hours(baseTask({ complexity: "unknown" }))).toThrow(/unknown/i);
  });

  it("throws when complexity and estimate are both missing", () => {
    expect(() => task_effort_hours(baseTask())).toThrow(/missing complexity and estimate/i);
  });

  it("effort_or_default uses config default complexity when task is missing complexity", () => {
    const task = baseTask({
      complexity: undefined,
      estimate: undefined,
      resources: undefined,
    });
    const config = baseConfig({
      defaults: {
        task: {
          complexity: "small",
        },
      },
    });
    expect(effort_or_default(task, config)).toBe(4);
  });

  it("effort_or_default preserves priority order with config present", () => {
    const task = baseTask({
      complexity: undefined,
      estimate: {
        optimistic_hours: 3,
        expected_hours: 6,
        pessimistic_hours: 9,
      },
      resources: {
        human_hours: 7,
      },
    });
    expect(effort_or_default(task, baseConfig())).toBe(7);
  });
});
