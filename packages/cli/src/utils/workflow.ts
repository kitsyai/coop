import { TaskStatus, resolveTaskTransitions, validateResolvedTaskTransitions, type CoopConfig } from "@kitsy/coop-core";

import { readCoopConfig, writeCoopConfig } from "./repo";

type RawWorkflowConfig = {
  task_transitions?: Partial<Record<(typeof TaskStatus)[keyof typeof TaskStatus], (typeof TaskStatus)[keyof typeof TaskStatus][]>>;
  track_overrides?: Record<string, unknown>;
};

export function allTaskStatuses(): Array<(typeof TaskStatus)[keyof typeof TaskStatus]> {
  return Object.values(TaskStatus);
}

export function normalizeTaskStatusesCsv(value: string): Array<(typeof TaskStatus)[keyof typeof TaskStatus]> {
  const entries = value
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter(Boolean);
  return normalizeTaskStatuses(entries);
}

export function normalizeTaskStatuses(
  values: string[],
): Array<(typeof TaskStatus)[keyof typeof TaskStatus]> {
  const unique = Array.from(new Set(values.map((value) => value.trim().toLowerCase()).filter(Boolean)));
  for (const entry of unique) {
    if (!allTaskStatuses().includes(entry as (typeof TaskStatus)[keyof typeof TaskStatus])) {
      throw new Error(`Invalid task status '${entry}'. Expected one of ${allTaskStatuses().join(", ")}.`);
    }
  }
  return unique as Array<(typeof TaskStatus)[keyof typeof TaskStatus]>;
}

export function assertTaskStatus(value: string): (typeof TaskStatus)[keyof typeof TaskStatus] {
  const normalized = value.trim().toLowerCase();
  if (!allTaskStatuses().includes(normalized as (typeof TaskStatus)[keyof typeof TaskStatus])) {
    throw new Error(`Invalid task status '${value}'. Expected one of ${allTaskStatuses().join(", ")}.`);
  }
  return normalized as (typeof TaskStatus)[keyof typeof TaskStatus];
}

function currentWorkflowConfig(root: string): { rawConfig: Record<string, unknown>; workflow: RawWorkflowConfig } {
  const rawConfig = readCoopConfig(root).raw;
  const workflow =
    typeof rawConfig.workflow === "object" && rawConfig.workflow !== null
      ? ({ ...(rawConfig.workflow as Record<string, unknown>) } as RawWorkflowConfig)
      : {};
  return { rawConfig, workflow };
}

function validateWorkflowConfigOrThrow(config: Record<string, unknown>): void {
  const resolved = resolveTaskTransitions(config as unknown as CoopConfig);
  const errors = validateResolvedTaskTransitions(resolved);
  if (errors.length > 0) {
    throw new Error(errors.join("\n"));
  }
}

export function readEffectiveWorkflowTransitions(root: string): Map<(typeof TaskStatus)[keyof typeof TaskStatus], Set<(typeof TaskStatus)[keyof typeof TaskStatus]>> {
  return resolveTaskTransitions(readCoopConfig(root).raw as unknown as CoopConfig);
}

export function readWorkflowTransitionOverrides(
  root: string,
): Partial<Record<(typeof TaskStatus)[keyof typeof TaskStatus], (typeof TaskStatus)[keyof typeof TaskStatus][]>> {
  const workflow =
    typeof readCoopConfig(root).raw.workflow === "object" && readCoopConfig(root).raw.workflow !== null
      ? (readCoopConfig(root).raw.workflow as RawWorkflowConfig)
      : {};
  return { ...(workflow.task_transitions ?? {}) };
}

export function setWorkflowTransitionTargets(
  root: string,
  fromStatus: string,
  targets: string[],
): Array<(typeof TaskStatus)[keyof typeof TaskStatus]> {
  const from = assertTaskStatus(fromStatus);
  const normalizedTargets = normalizeTaskStatuses(targets);
  const { rawConfig, workflow } = currentWorkflowConfig(root);
  const nextTransitions = { ...(workflow.task_transitions ?? {}) };
  nextTransitions[from] = normalizedTargets;
  const nextWorkflow: RawWorkflowConfig = {
    ...workflow,
    task_transitions: nextTransitions,
    track_overrides: workflow.track_overrides ?? {},
  };
  const nextConfig = {
    ...rawConfig,
    workflow: nextWorkflow,
  };
  validateWorkflowConfigOrThrow(nextConfig);
  writeCoopConfig(root, nextConfig);
  return normalizedTargets;
}

export function addWorkflowTransitionTarget(
  root: string,
  fromStatus: string,
  toStatus: string,
): Array<(typeof TaskStatus)[keyof typeof TaskStatus]> {
  const from = assertTaskStatus(fromStatus);
  const target = assertTaskStatus(toStatus);
  const effective = readEffectiveWorkflowTransitions(root);
  const next = Array.from(new Set([...(effective.get(from) ?? []), target]));
  return setWorkflowTransitionTargets(root, from, next);
}

export function removeWorkflowTransitionTarget(
  root: string,
  fromStatus: string,
  toStatus: string,
): Array<(typeof TaskStatus)[keyof typeof TaskStatus]> {
  const from = assertTaskStatus(fromStatus);
  const target = assertTaskStatus(toStatus);
  const effective = readEffectiveWorkflowTransitions(root);
  const next = Array.from(effective.get(from) ?? []).filter((status) => status !== target);
  return setWorkflowTransitionTargets(root, from, next);
}

export function resetWorkflowTransitionStatus(
  root: string,
  fromStatus: string,
): void {
  const from = assertTaskStatus(fromStatus);
  const { rawConfig, workflow } = currentWorkflowConfig(root);
  const nextTransitions = { ...(workflow.task_transitions ?? {}) };
  delete nextTransitions[from];
  const nextWorkflow: RawWorkflowConfig = {
    ...workflow,
    task_transitions: nextTransitions,
    track_overrides: workflow.track_overrides ?? {},
  };
  const nextConfig = {
    ...rawConfig,
    workflow: nextWorkflow,
  };
  validateWorkflowConfigOrThrow(nextConfig);
  writeCoopConfig(root, nextConfig);
}

export function resetAllWorkflowTransitions(root: string): void {
  const { rawConfig, workflow } = currentWorkflowConfig(root);
  const nextWorkflow: RawWorkflowConfig = {
    ...workflow,
    task_transitions: {},
    track_overrides: workflow.track_overrides ?? {},
  };
  const nextConfig = {
    ...rawConfig,
    workflow: nextWorkflow,
  };
  validateWorkflowConfigOrThrow(nextConfig);
  writeCoopConfig(root, nextConfig);
}

export function formatWorkflowTransitions(
  transitions: Map<(typeof TaskStatus)[keyof typeof TaskStatus], Set<(typeof TaskStatus)[keyof typeof TaskStatus]>>,
  fromStatus?: string,
): string {
  const lines: string[] = [];
  const statuses = fromStatus ? [assertTaskStatus(fromStatus)] : allTaskStatuses();
  for (const status of statuses) {
    const targets = Array.from(transitions.get(status) ?? []);
    lines.push(`${status}: ${targets.join(", ") || "(none)"}`);
  }
  return lines.join("\n");
}
