import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

import { writeYamlFile, type Run, type RunStatus, type RunStepResult, type Task } from "@kitsy/coop-core";

function randomSuffix(): string {
  return crypto.randomBytes(2).toString("hex").toUpperCase();
}

function compactDateToken(now: Date): string {
  return now.toISOString().replace(/[-:]/g, "").slice(0, 15);
}

function generateRunId(now: Date): string {
  return `RUN-${compactDateToken(now)}-${randomSuffix()}`;
}

function cloneRun(run: Run): Run {
  return {
    ...run,
    steps: run.steps.map((step) => ({ ...step })),
    resources_consumed: { ...run.resources_consumed },
  };
}

/**
 * Creates an execution run envelope for a task and executor.
 * [SPEC: Architecture v2.0 Â§12]
 */
export function create_run(task: Task, executor: string, now = new Date()): Run {
  return {
    id: generateRunId(now),
    task: task.id,
    executor,
    status: "running",
    started: now.toISOString(),
    steps: [],
    resources_consumed: {
      ai_tokens: 0,
      compute_minutes: 0,
      file_changes: 0,
    },
  };
}

/**
 * Appends a step result to an existing run.
 * [SPEC: Architecture v2.0 Â§12]
 */
export function log_step(run: Run, step: RunStepResult): Run {
  const next = cloneRun(run);
  next.steps.push({ ...step });
  return next;
}

/**
 * Finalizes a run status and completion timestamp.
 * [SPEC: Architecture v2.0 Â§12]
 */
export function finalize_run(run: Run, status: RunStatus, now = new Date()): Run {
  const next = cloneRun(run);
  next.status = status;
  next.completed = now.toISOString();
  return next;
}

/**
 * Persists a run log under .coop/runs/.
 * [SPEC: Architecture v2.0 Â§12]
 */
export function write_run(run: Run, coopDir: string): string {
  const runsDir = path.join(coopDir, "runs");
  fs.mkdirSync(runsDir, { recursive: true });
  const filePath = path.join(runsDir, `${run.id}.yml`);
  writeYamlFile(filePath, run as unknown as Record<string, unknown>);
  return filePath;
}
