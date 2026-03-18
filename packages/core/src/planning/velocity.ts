import fs from "node:fs";
import path from "node:path";

import type { TaskGraph } from "../graph/types";
import type { CoopConfig } from "../models/config";
import type { Run } from "../models/run";
import { parseYamlFile } from "../parser";
import { effort_or_default } from "./estimation";

export type VelocityTrend = "accelerating" | "stable" | "decelerating";

export interface VelocityPoint {
  week_index: number;
  week_start: string;
  week_end: string;
  completed_tasks: number;
  delivered_hours: number;
}

export interface VelocityMetrics {
  window_weeks: number;
  completed_runs: number;
  tasks_completed_total: number;
  delivered_hours_total: number;
  tasks_completed_per_week: number;
  hours_delivered_per_week: number;
  accuracy_ratio: number | null;
  trend: VelocityTrend;
  points: VelocityPoint[];
}

const DEFAULT_ESTIMATION_CONFIG: CoopConfig = {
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
};

function asDate(value: string | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const parsed = new Date(value);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`Invalid date '${value}'.`);
  }
  return parsed;
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date.getTime());
  const day = copy.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  copy.setUTCDate(copy.getUTCDate() + offset);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const out = new Date(date.getTime());
  out.setUTCDate(out.getUTCDate() + days);
  return out;
}

function durationHours(run: Run): number {
  const fromSteps = run.steps.reduce((sum, step) => sum + (step.duration_seconds ?? 0), 0) / 3600;
  if (fromSteps > 0) {
    return fromSteps;
  }
  if (run.completed) {
    const started = asDate(run.started);
    const completed = asDate(run.completed);
    return Math.max(0, completed.getTime() - started.getTime()) / (60 * 60 * 1000);
  }
  return 0;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function detectTrend(points: VelocityPoint[]): VelocityTrend {
  if (points.length < 4) {
    return "stable";
  }

  const midpoint = Math.floor(points.length / 2);
  const firstHalf = points.slice(0, midpoint).map((point) => point.completed_tasks);
  const secondHalf = points.slice(midpoint).map((point) => point.completed_tasks);
  const firstAverage = mean(firstHalf);
  const secondAverage = mean(secondHalf);
  if (firstAverage === 0 && secondAverage === 0) {
    return "stable";
  }
  if (firstAverage === 0 && secondAverage > 0) {
    return "accelerating";
  }

  const ratio = secondAverage / Math.max(firstAverage, 0.0001);
  if (ratio >= 1.15) {
    return "accelerating";
  }
  if (ratio <= 0.85) {
    return "decelerating";
  }
  return "stable";
}

/**
 * Loads completed run logs from `.coop/runs/*.yml`.
 * [SPEC: Architecture v2.0 §12]
 */
export function load_completed_runs(coopDir: string): Run[] {
  const runsDir = path.join(coopDir, "runs");
  if (!fs.existsSync(runsDir)) {
    return [];
  }

  return fs
    .readdirSync(runsDir)
    .filter((entry) => entry.toLowerCase().endsWith(".yml") || entry.toLowerCase().endsWith(".yaml"))
    .sort((a, b) => a.localeCompare(b))
    .map((entry) => parseYamlFile<Run>(path.join(runsDir, entry)))
    .filter((run) => run.status === "completed" && typeof run.completed === "string");
}

/**
 * Computes historical delivery velocity from completed run logs.
 * [SPEC: Scheduler v2.0 §5.3]
 */
export function compute_velocity(
  runs: Run[],
  windowWeeks: number,
  options: {
    today?: string | Date;
    graph?: TaskGraph;
  } = {},
): VelocityMetrics {
  const normalizedWindow = Number.isInteger(windowWeeks) && windowWeeks > 0 ? windowWeeks : 4;
  const today = startOfWeek(asDate(options.today ?? new Date()));
  const windowStart = addDays(today, -7 * (normalizedWindow - 1));

  const pointMap = new Map<string, { tasks: Set<string>; hours: number; index: number; end: string }>();
  for (let weekIndex = 0; weekIndex < normalizedWindow; weekIndex += 1) {
    const weekStart = addDays(windowStart, weekIndex * 7);
    const weekEnd = addDays(weekStart, 6);
    pointMap.set(isoDate(weekStart), {
      tasks: new Set<string>(),
      hours: 0,
      index: weekIndex,
      end: isoDate(weekEnd),
    });
  }

  let completedRuns = 0;
  let estimatedHours = 0;
  let actualHours = 0;
  for (const run of runs) {
    if (!run.completed) continue;
    const completedAt = asDate(run.completed);
    const weekStart = startOfWeek(completedAt);
    const weekKey = isoDate(weekStart);
    const bucket = pointMap.get(weekKey);
    if (!bucket) continue;

    completedRuns += 1;
    const hours = durationHours(run);
    actualHours += hours;
    bucket.tasks.add(run.task);
    bucket.hours += hours;

    const task = options.graph?.nodes.get(run.task);
    if (task) {
      estimatedHours += effort_or_default(task, DEFAULT_ESTIMATION_CONFIG);
    }
  }

  const points = Array.from(pointMap.entries())
    .sort((a, b) => a[1].index - b[1].index)
    .map(([weekStart, bucket]) => ({
      week_index: bucket.index,
      week_start: weekStart,
      week_end: bucket.end,
      completed_tasks: bucket.tasks.size,
      delivered_hours: Number(bucket.hours.toFixed(2)),
    }));

  const tasksCompletedTotal = points.reduce((sum, point) => sum + point.completed_tasks, 0);
  const deliveredHoursTotal = points.reduce((sum, point) => sum + point.delivered_hours, 0);

  return {
    window_weeks: normalizedWindow,
    completed_runs: completedRuns,
    tasks_completed_total: tasksCompletedTotal,
    delivered_hours_total: Number(deliveredHoursTotal.toFixed(2)),
    tasks_completed_per_week: Number((tasksCompletedTotal / normalizedWindow).toFixed(2)),
    hours_delivered_per_week: Number((deliveredHoursTotal / normalizedWindow).toFixed(2)),
    accuracy_ratio: estimatedHours > 0 ? Number((actualHours / estimatedHours).toFixed(3)) : null,
    trend: detectTrend(points),
    points,
  };
}
