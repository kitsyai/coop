import type { Task } from "../models/task";
import type { CoopConfig } from "../models/config";
import { effort_or_default } from "./estimation";

const DEFAULT_CONFIG: CoopConfig = {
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

function sample_standard_normal(rng: () => number): number {
  let u = 0;
  let v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function sample_gamma(shape: number, rng: () => number): number {
  if (shape <= 0) {
    throw new Error("Gamma shape must be > 0.");
  }
  if (shape < 1) {
    const u = rng();
    return sample_gamma(shape + 1, rng) * Math.pow(u, 1 / shape);
  }

  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  while (true) {
    const x = sample_standard_normal(rng);
    const v = Math.pow(1 + c * x, 3);
    if (v <= 0) continue;
    const u = rng();
    if (u < 1 - 0.0331 * Math.pow(x, 4)) {
      return d * v;
    }
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
}

function sample_beta(alpha: number, beta: number, rng: () => number): number {
  const x = sample_gamma(alpha, rng);
  const y = sample_gamma(beta, rng);
  return x / (x + y);
}

/**
 * Samples from the standard PERT-Beta distribution.
 * [SPEC: Scheduler v2.0 Â§10.1]
 */
export function sample_pert_beta(
  optimistic: number,
  expected: number,
  pessimistic: number,
  rng: () => number = Math.random,
): number {
  if (!Number.isFinite(optimistic) || !Number.isFinite(expected) || !Number.isFinite(pessimistic)) {
    throw new Error("PERT inputs must be finite numbers.");
  }
  if (optimistic <= 0 || expected <= 0 || pessimistic <= 0) {
    throw new Error("PERT inputs must be positive.");
  }
  if (optimistic > pessimistic) {
    throw new Error("PERT optimistic must be <= pessimistic.");
  }
  if (optimistic === pessimistic) {
    return optimistic;
  }

  const expectedClamped = Math.min(pessimistic, Math.max(optimistic, expected));
  const range = pessimistic - optimistic;
  const lambda = 4;
  const alpha = 1 + lambda * ((expectedClamped - optimistic) / range);
  const beta = 1 + lambda * ((pessimistic - expectedClamped) / range);
  const sample = sample_beta(alpha, beta, rng);
  return optimistic + sample * range;
}

/**
 * Samples task effort for Monte Carlo simulation.
 * Tasks with estimates use PERT-Beta; others use +/-30% around fallback effort.
 * [SPEC: Scheduler v2.0 Â§10.1]
 */
export function sample_task_hours(task: Task, rng: () => number = Math.random): number {
  if (task.estimate) {
    return sample_pert_beta(
      task.estimate.optimistic_hours,
      task.estimate.expected_hours,
      task.estimate.pessimistic_hours,
      rng,
    );
  }

  const base = effort_or_default(task, DEFAULT_CONFIG);
  const min = base * 0.7;
  const max = base * 1.3;
  return min + (max - min) * rng();
}
