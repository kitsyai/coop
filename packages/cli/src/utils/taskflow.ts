import fs from "node:fs";
import path from "node:path";

import {
  type PluginActionGitHubPr,
  TaskStatus,
  check_permission,
  resolveTaskTransitions,
  load_auth_config,
  load_graph,
  parseTaskFile,
  run_plugins_for_event,
  schedule_next,
  transition,
  validateStructural,
  writeYamlFile,
  writeTask,
  type ExecutorType,
  type ScoredTask,
  type Task,
} from "@kitsy/coop-core";

import { executeGitHubPluginAction } from "../integrations/github";
import { resolveReference } from "./aliases";
import { coopDir, defaultCoopAuthor, readCoopConfig, resolveRepoRoot, todayIsoDate, resolveCoopHome } from "./repo";
import { resolveExistingDeliveryId, resolveExistingTrackId, sharedDefault } from "./work-items";
import { readWorkingContext } from "./working-context";

export type SelectionOptions = {
  track?: string;
  delivery?: string;
  version?: string;
  executor?: ExecutorType;
  today?: string;
};

export type AssignTaskOptions = {
  to: string;
  actor?: string;
  user?: string;
  force?: boolean;
};

export type TransitionTaskOptions = {
  actor?: string;
  user?: string;
  force?: boolean;
};

type TaskStatusValue = (typeof TaskStatus)[keyof typeof TaskStatus];
type LifecycleActionName = "review" | "complete" | "block" | "unblock" | "reopen" | "cancel";

type LifecycleTransitionResult = {
  task: Task;
  from: string;
  to: string;
  path?: TaskStatusValue[];
  auditPath?: string;
};

const UNIVERSAL_RECOVERY_STATES = new Set<TaskStatusValue>(["todo", "blocked", "canceled"]);

function configDefaultTrack(root: string): string | undefined {
  return sharedDefault(root, "track");
}

function configDefaultDelivery(root: string): string | undefined {
  return sharedDefault(root, "delivery");
}

function configDefaultVersion(root: string): string | undefined {
  return sharedDefault(root, "version");
}

export function resolveSelectionOptions(root: string, options: SelectionOptions): SelectionOptions {
  const context = readWorkingContext(root, resolveCoopHome());
  const track = options.track?.trim() || context.track?.trim() || configDefaultTrack(root);
  const delivery = options.delivery?.trim() || context.delivery?.trim() || configDefaultDelivery(root);
  return {
    ...options,
    track: track ? resolveExistingTrackId(root, track) ?? track : undefined,
    delivery: delivery ? resolveExistingDeliveryId(root, delivery) ?? delivery : undefined,
    version: options.version?.trim() || context.version?.trim() || configDefaultVersion(root),
  };
}

export function selectTopReadyTask(root = resolveRepoRoot(), options: SelectionOptions = {}): {
  graph: ReturnType<typeof load_graph>;
  entry: ScoredTask;
  selection: SelectionOptions;
} {
  const selection = resolveSelectionOptions(root, options);
  const graph = load_graph(coopDir(root));
  const ready = schedule_next(graph, {
    track: selection.track,
    delivery: selection.delivery,
    executor: selection.executor,
    today: selection.today,
    limit: 1,
  });
  const entry = ready[0];
  if (!entry) {
    const scope = selection.delivery ? ` delivery '${selection.delivery}'` : "";
    const track = selection.track ? ` track '${selection.track}'` : "";
    throw new Error(`No ready task found for${scope}${track}.`);
  }
  return { graph, entry, selection };
}

export function formatSelectedTask(entry: ScoredTask, selection: SelectionOptions = {}): string {
  const lines = [
    `Selected task: ${entry.task.id}`,
    `Short ID: ${entry.task.short_id ?? "-"}`,
    `Title: ${entry.task.title}`,
    `Priority: ${selection.track && entry.task.priority_context?.[selection.track] ? `${entry.task.priority ?? "-"} -> ${entry.task.priority_context[selection.track]}` : entry.task.priority ?? "-"}`,
    `Track: ${entry.task.track ?? "-"}`,
    `Delivery Tracks: ${entry.task.delivery_tracks && entry.task.delivery_tracks.length > 0 ? entry.task.delivery_tracks.join(", ") : "-"}`,
    `Score: ${entry.score.toFixed(1)}`,
    `Capacity fit: ${entry.fits_capacity ? "yes" : "no"}`,
    `WIP fit: ${entry.fits_wip ? "yes" : "no"}`,
  ];
  if (selection.delivery) {
    lines.push(`Delivery: ${selection.delivery}`);
  }
  if (selection.executor) {
    lines.push(`Executor: ${selection.executor}`);
  }
  lines.push(`Depends on: ${entry.task.depends_on && entry.task.depends_on.length > 0 ? entry.task.depends_on.join(", ") : "-"}`);
  if (entry.task.acceptance && entry.task.acceptance.length > 0) {
    lines.push("Acceptance:");
    for (const item of entry.task.acceptance) {
      lines.push(`- ${item}`);
    }
  }
  if (entry.task.tests_required && entry.task.tests_required.length > 0) {
    lines.push("Tests Required:");
    for (const item of entry.task.tests_required) {
      lines.push(`- ${item}`);
    }
  }
  if (entry.task.origin?.authority_refs && entry.task.origin.authority_refs.length > 0) {
    lines.push("Authority Refs:");
    for (const item of entry.task.origin.authority_refs) {
      lines.push(`- ${item}`);
    }
  }
  return lines.join("\n");
}

function collectAssignableUsers(
  graph: ReturnType<typeof load_graph>,
  taskTrack: string | undefined,
): Set<string> {
  const trackId = taskTrack?.trim() || "unassigned";
  const track = graph.tracks.get(trackId);
  const profileIds =
    track && Array.isArray(track.capacity_profiles) && track.capacity_profiles.length > 0
      ? track.capacity_profiles
      : Array.from(graph.resources.keys());

  const users = new Set<string>();
  for (const profileId of profileIds) {
    const profile = graph.resources.get(profileId);
    if (!profile) continue;
    if (profile.type === "human") {
      for (const member of profile.members ?? []) {
        if (member.id) users.add(member.id);
      }
      continue;
    }
    if (profile.type === "ai") {
      for (const agent of profile.agents ?? []) {
        if (agent.id) users.add(agent.id);
      }
      continue;
    }
    for (const node of profile.nodes ?? []) {
      if (node.id) users.add(node.id);
    }
  }
  return users;
}

export async function assignTaskByReference(root: string, id: string, options: AssignTaskOptions): Promise<{ task: Task; from: string | null; to: string }> {
  const coopPath = coopDir(root);
  const graph = load_graph(coopPath);
  const reference = resolveReference(root, id, "task");
  const existing = graph.nodes.get(reference.id);
  if (!existing) {
    throw new Error(`Task '${reference.id}' not found.`);
  }

  const user = options.user?.trim() || defaultCoopAuthor(root);
  const configView = readCoopConfig(root);
  const auth = load_auth_config(configView.raw);
  const allowed = check_permission(user, "assign_task", { config: auth });
  if (!allowed) {
    if (!options.force) {
      throw new Error(`User '${user}' is not permitted to assign task '${reference.id}'. Re-run with --force to override.`);
    }
    console.warn(`[COOP][auth] override: user '${user}' forced assign_task on '${reference.id}'.`);
  }

  const assignee = options.to?.trim();
  if (!assignee) {
    throw new Error("Assignee is required.");
  }

  const allowedUsers = collectAssignableUsers(graph, existing.track);
  if (allowedUsers.size === 0) {
    throw new Error(`No assignable users found in resource profiles for track '${existing.track ?? "unassigned"}'.`);
  }
  if (!allowedUsers.has(assignee)) {
    const known = Array.from(allowedUsers).sort((a, b) => a.localeCompare(b));
    throw new Error(
      `Assignee '${assignee}' is not in resource profiles for track '${existing.track ?? "unassigned"}'. Known: ${known.join(", ")}.`,
    );
  }

  const filePath = path.join(root, ...reference.file.split("/"));
  const parsed = parseTaskFile(filePath);
  const from = parsed.task.assignee ?? null;
  const actor = options.actor?.trim() || user;
  if (from === assignee) {
    return { task: parsed.task, from, to: assignee };
  }

  const nextTask = {
    ...parsed.task,
    assignee,
    updated: todayIsoDate(),
  };
  const structuralIssues = validateStructural(nextTask, { filePath });
  if (structuralIssues.length > 0) {
    const errors = structuralIssues.map((issue) => `- ${issue.message}`).join("\n");
    throw new Error(`Updated task is structurally invalid:\n${errors}`);
  }

  writeTask(nextTask, {
    body: parsed.body,
    raw: parsed.raw,
    filePath,
  });

  const event = {
    type: "task.assigned" as const,
    timestamp: new Date().toISOString(),
    payload: {
      task_id: parsed.task.id,
      from,
      to: assignee,
      actor,
    },
  };
  const pluginResults = await run_plugins_for_event(coopPath, event, { graph });
  for (const result of pluginResults) {
    if (!result.success) {
      console.warn(`[COOP][plugin:${result.plugin_id}] ${result.error ?? "trigger execution failed."}`);
    }
  }

  return { task: nextTask, from, to: assignee };
}

function dependencyStatusMapForTask(
  taskId: string,
  graph: ReturnType<typeof load_graph>,
): Map<Task["id"], TaskStatusValue> {
  const task = graph.nodes.get(taskId);
  const statuses = new Map<Task["id"], TaskStatusValue>();
  for (const depId of task?.depends_on ?? []) {
    const depTask = graph.nodes.get(depId);
    if (!depTask) continue;
    statuses.set(depId, depTask.status);
  }
  return statuses;
}

function isDirectlyAllowed(
  from: TaskStatusValue,
  to: TaskStatusValue,
  transitions: Map<TaskStatusValue, Set<TaskStatusValue>>,
): boolean {
  return transitions.get(from)?.has(to) ?? false;
}

function findRecoveryPaths(
  from: TaskStatusValue,
  to: TaskStatusValue,
  transitions: Map<TaskStatusValue, Set<TaskStatusValue>>,
): TaskStatusValue[][] {
  const queue: TaskStatusValue[][] = [[from]];
  const paths: TaskStatusValue[][] = [];
  const bestDepth = new Map<TaskStatusValue, number>([[from, 0]]);
  let shortest: number | null = null;

  while (queue.length > 0) {
    const currentPath = queue.shift()!;
    const current = currentPath[currentPath.length - 1]!;
    const depth = currentPath.length - 1;
    if (shortest !== null && depth >= shortest) {
      continue;
    }

    for (const next of transitions.get(current) ?? []) {
      if (next !== to && !UNIVERSAL_RECOVERY_STATES.has(next)) {
        continue;
      }
      if (currentPath.includes(next)) {
        continue;
      }
      const nextPath = [...currentPath, next];
      if (next === to) {
        shortest = nextPath.length - 1;
        paths.push(nextPath);
        continue;
      }
      const best = bestDepth.get(next);
      if (best !== undefined && best <= depth + 1) {
        continue;
      }
      bestDepth.set(next, depth + 1);
      queue.push(nextPath);
    }
  }

  return shortest === null ? [] : paths.filter((path) => path.length - 1 === shortest);
}

function findUniqueRecoveryPath(
  from: TaskStatusValue,
  to: TaskStatusValue,
  transitions: Map<TaskStatusValue, Set<TaskStatusValue>>,
): TaskStatusValue[] | null {
  const paths = findRecoveryPaths(from, to, transitions);
  if (paths.length === 0) {
    return null;
  }
  if (paths.length > 1) {
    throw new Error(
      `No unique safe recovery path for ${from} -> ${to}. Manual sequence candidates: ${paths
        .map((path) => path.join(" -> "))
        .join(" | ")}.`,
    );
  }
  return paths[0]!;
}

function writeTransitionAuditRecord(
  root: string,
  task: Task,
  command: LifecycleActionName,
  requestedTarget: TaskStatusValue,
  pathTaken: TaskStatusValue[],
  actor: string,
): string {
  const timestamp = new Date().toISOString();
  const fileSafeTimestamp = timestamp.replace(/[:.]/g, "-");
  const auditDir = path.join(coopDir(root), "audits", "transitions", task.id);
  fs.mkdirSync(auditDir, { recursive: true });
  const filePath = path.join(auditDir, `${fileSafeTimestamp}.yml`);
  writeYamlFile(filePath, {
    task_id: task.id,
    actor,
    requested_command: command,
    requested_target_status: requestedTarget,
    actual_transition_path: pathTaken,
    timestamp,
    source: "auto_hop_recovery",
  });
  return filePath;
}

async function emitTransitionPluginEvent(
  root: string,
  coopPath: string,
  task: Task,
  fromStatus: TaskStatusValue,
  toStatus: TaskStatusValue,
  actor: string,
): Promise<void> {
  const event = {
    type: "task.transitioned" as const,
    timestamp: new Date().toISOString(),
    payload: {
      task_id: task.id,
      from: fromStatus,
      to: toStatus,
      actor,
    },
  };
  const pluginResults = await run_plugins_for_event(coopPath, event, {
    graph: load_graph(coopPath),
    action_handlers: {
      github_pr: async (plugin, trigger, action) =>
        executeGitHubPluginAction(root, plugin, trigger, action as PluginActionGitHubPr, task.id),
    },
  });
  for (const pluginResult of pluginResults) {
    if (!pluginResult.success) {
      console.warn(`[COOP][plugin:${pluginResult.plugin_id}] ${pluginResult.error ?? "trigger execution failed."}`);
    }
  }
}

export async function transitionTaskByReference(
  root: string,
  id: string,
  status: string,
  options: TransitionTaskOptions,
): Promise<{ task: Task; from: string; to: string }> {
  const target = status.toLowerCase();
  if (!Object.values(TaskStatus).includes(target as (typeof TaskStatus)[keyof typeof TaskStatus])) {
    throw new Error(`Invalid target status '${status}'.`);
  }

  const coopPath = coopDir(root);
  const graph = load_graph(coopPath);
  const reference = resolveReference(root, id, "task");
  const existing = graph.nodes.get(reference.id);
  if (!existing) {
    throw new Error(`Task '${reference.id}' not found.`);
  }
  const user = options.user?.trim() || defaultCoopAuthor(root);
  const configView = readCoopConfig(root);
  const auth = load_auth_config(configView.raw);
  const allowed = check_permission(user, "transition_task", {
    config: auth,
    taskOwner: existing.assignee ?? null,
  });
  if (!allowed) {
    if (!options.force) {
      throw new Error(`User '${user}' is not permitted to transition task '${reference.id}'. Re-run with --force to override.`);
    }
    console.warn(`[COOP][auth] override: user '${user}' forced transition_task on '${reference.id}'.`);
  }

  const filePath = path.join(root, ...reference.file.split("/"));
  const parsed = parseTaskFile(filePath);
  const result = transition(parsed.task, target as (typeof TaskStatus)[keyof typeof TaskStatus], {
    actor: options.actor ?? user,
    dependencyStatuses: dependencyStatusMapForTask(reference.id, graph),
    config: configView.raw,
  });

  if (!result.success) {
    throw new Error(result.error ?? "Transition failed.");
  }

  const structuralIssues = validateStructural(result.task, { filePath });
  if (structuralIssues.length > 0) {
    const errors = structuralIssues.map((issue) => `- ${issue.message}`).join("\n");
    throw new Error(`Updated task is structurally invalid:\n${errors}`);
  }

  writeTask(result.task, {
    body: parsed.body,
    raw: parsed.raw,
    filePath,
  });
  await emitTransitionPluginEvent(root, coopPath, result.task, parsed.task.status, result.task.status, options.actor ?? user);

  return { task: result.task, from: parsed.task.status, to: result.task.status };
}

export async function lifecycleTransitionTaskByReference(
  root: string,
  id: string,
  command: LifecycleActionName,
  targetStatus: TaskStatusValue,
  options: TransitionTaskOptions,
): Promise<LifecycleTransitionResult> {
  const coopPath = coopDir(root);
  const graph = load_graph(coopPath);
  const reference = resolveReference(root, id, "task");
  const existing = graph.nodes.get(reference.id);
  if (!existing) {
    throw new Error(`Task '${reference.id}' not found.`);
  }

  const user = options.user?.trim() || defaultCoopAuthor(root);
  const actor = options.actor?.trim() || user;
  const configView = readCoopConfig(root);
  const auth = load_auth_config(configView.raw);
  const allowed = check_permission(user, "transition_task", {
    config: auth,
    taskOwner: existing.assignee ?? null,
  });
  if (!allowed) {
    if (!options.force) {
      throw new Error(`User '${user}' is not permitted to transition task '${reference.id}'. Re-run with --force to override.`);
    }
    console.warn(`[COOP][auth] override: user '${user}' forced transition_task on '${reference.id}'.`);
  }

  const filePath = path.join(root, ...reference.file.split("/"));
  const parsed = parseTaskFile(filePath);
  const transitions = resolveTaskTransitions(configView.raw);
  const fromStatus = parsed.task.status;

  if (isDirectlyAllowed(fromStatus, targetStatus, transitions)) {
    const direct = await transitionTaskByReference(root, id, targetStatus, options);
    return { ...direct };
  }

  if (!UNIVERSAL_RECOVERY_STATES.has(targetStatus)) {
    const direct = await transitionTaskByReference(root, id, targetStatus, options);
    return { ...direct };
  }

  const recoveryPath = findUniqueRecoveryPath(fromStatus, targetStatus, transitions);
  if (!recoveryPath || recoveryPath.length < 2) {
    const allowedTargets = Array.from(transitions.get(fromStatus) ?? []);
    throw new Error(
      `Invalid transition ${fromStatus} -> ${targetStatus}. Allowed: ${allowedTargets.join(", ") || "none"}.`,
    );
  }
  if (recoveryPath.length === 2) {
    const direct = await transitionTaskByReference(root, id, targetStatus, options);
    return { ...direct };
  }

  let currentTask = parsed.task;
  const dependencyStatuses = dependencyStatusMapForTask(reference.id, graph);
  for (const nextStatus of recoveryPath.slice(1)) {
    const result = transition(currentTask, nextStatus, {
      actor,
      dependencyStatuses,
      config: configView.raw,
    });
    if (!result.success) {
      throw new Error(result.error ?? "Transition failed.");
    }
    currentTask = result.task;
  }

  const structuralIssues = validateStructural(currentTask, { filePath });
  if (structuralIssues.length > 0) {
    const errors = structuralIssues.map((issue) => `- ${issue.message}`).join("\n");
    throw new Error(`Updated task is structurally invalid:\n${errors}`);
  }

  writeTask(currentTask, {
    body: parsed.body,
    raw: parsed.raw,
    filePath,
  });
  const auditPath = writeTransitionAuditRecord(root, currentTask, command, targetStatus, recoveryPath, actor);
  await emitTransitionPluginEvent(root, coopPath, currentTask, parsed.task.status, currentTask.status, actor);
  return {
    task: currentTask,
    from: parsed.task.status,
    to: currentTask.status,
    path: recoveryPath,
    auditPath,
  };
}
