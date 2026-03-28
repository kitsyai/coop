import path from "node:path";

import {
  type PluginActionGitHubPr,
  TaskStatus,
  check_permission,
  load_auth_config,
  load_graph,
  parseTaskFile,
  run_plugins_for_event,
  schedule_next,
  transition,
  validateStructural,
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
): Map<string, (typeof TaskStatus)[keyof typeof TaskStatus]> {
  const task = graph.nodes.get(taskId);
  const statuses = new Map<string, (typeof TaskStatus)[keyof typeof TaskStatus]>();
  for (const depId of task?.depends_on ?? []) {
    const depTask = graph.nodes.get(depId);
    if (!depTask) continue;
    statuses.set(depId, depTask.status);
  }
  return statuses;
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
  const event = {
    type: "task.transitioned" as const,
    timestamp: new Date().toISOString(),
    payload: {
      task_id: result.task.id,
      from: parsed.task.status,
      to: result.task.status,
      actor: options.actor ?? user,
    },
  };
  const pluginResults = await run_plugins_for_event(coopPath, event, {
    graph: load_graph(coopPath),
    action_handlers: {
      github_pr: async (plugin, trigger, action) =>
        executeGitHubPluginAction(root, plugin, trigger, action as PluginActionGitHubPr, result.task.id),
    },
  });
  for (const pluginResult of pluginResults) {
    if (!pluginResult.success) {
      console.warn(`[COOP][plugin:${pluginResult.plugin_id}] ${pluginResult.error ?? "trigger execution failed."}`);
    }
  }

  return { task: result.task, from: parsed.task.status, to: result.task.status };
}
