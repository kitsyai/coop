import path from "node:path";

import {
  CoopEventEmitter,
  check_permission,
  load_auth_config,
  load_graph,
  parseTaskFile,
  run_plugins_for_event,
  validateStructural,
  writeTask,
} from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveReference } from "../utils/aliases";
import { coopDir, defaultCoopAuthor, readCoopConfig, resolveRepoRoot, todayIsoDate } from "../utils/repo";

type AssignTaskOptions = {
  to: string;
  actor?: string;
  user?: string;
  force?: boolean;
};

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

export function registerAssignCommand(program: Command): void {
  const assign = program.command("assign").description("Assignment commands");

  assign
    .command("task")
    .description("Assign a task to a user from resource profiles")
    .argument("<id>", "Task id or alias")
    .requiredOption("--to <assignee>", "Assignee id")
    .option("--actor <actor>", "Actor performing assignment")
    .option("--user <user>", "Current user for advisory authorization checks")
    .option("--force", "Override advisory authorization checks")
    .action(async (id: string, options: AssignTaskOptions) => {
      const root = resolveRepoRoot();
      const coopPath = coopDir(root);
      const graph = load_graph(coopPath);
      const reference = resolveReference(root, id, "task");
      const existing = graph.nodes.get(reference.id);
      if (!existing) {
        throw new Error(`Task '${reference.id}' not found.`);
      }

      const user = options.user?.trim() || defaultCoopAuthor(root);
      const auth = load_auth_config(readCoopConfig(root).raw);
      const allowed = check_permission(user, "assign_task", { config: auth });
      if (!allowed) {
        if (!options.force) {
          throw new Error(
            `User '${user}' is not permitted to assign task '${reference.id}'. Re-run with --force to override.`,
          );
        }
        console.warn(`[COOP][auth] override: user '${user}' forced assign_task on '${reference.id}'.`);
      }

      const assignee = options.to?.trim();
      if (!assignee) {
        throw new Error("Assignee is required. Use --to <assignee>.");
      }

      const allowedUsers = collectAssignableUsers(graph, existing.track);
      if (allowedUsers.size === 0) {
        throw new Error(
          `No assignable users found in resource profiles for track '${existing.track ?? "unassigned"}'.`,
        );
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
        console.log(`Task ${parsed.task.id} is already assigned to ${assignee}.`);
        return;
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

      const emitter = new CoopEventEmitter();
      const pluginRuns: Promise<void>[] = [];
      emitter.on("task.assigned", (event) => {
        pluginRuns.push(
          run_plugins_for_event(coopPath, event, { graph }).then((results) => {
            for (const result of results) {
              if (!result.success) {
                console.warn(`[COOP][plugin:${result.plugin_id}] ${result.error ?? "trigger execution failed."}`);
              }
            }
          }),
        );
      });

      emitter.emit({
        type: "task.assigned",
        timestamp: new Date().toISOString(),
        payload: {
          task_id: parsed.task.id,
          from,
          to: assignee,
          actor,
        },
      });

      writeTask(nextTask, {
        body: parsed.body,
        raw: parsed.raw,
        filePath,
      });
      await Promise.allSettled(pluginRuns);

      console.log(`Assigned ${parsed.task.id}: ${from ?? "-"} -> ${assignee}`);
    });
}
