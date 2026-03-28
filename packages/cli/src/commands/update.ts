import fs from "node:fs";

import { IdeaStatus, TaskPriority, TaskStatus, stringifyFrontmatter, type Idea, type Task } from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveOptionalEntityArg } from "../utils/command-args";
import { resolveRepoRoot } from "../utils/repo";
import {
  loadIdeaEntry,
  loadTaskEntry,
  setTaskPlannedHours,
  validateTaskForWrite,
  writeIdeaFile,
  writeTaskEntry,
} from "../utils/work-items";

type UpdateOptions = {
  title?: string;
  priority?: string;
  status?: string;
  assign?: string;
  track?: string;
  deliveryTracksSet?: string[];
  addDeliveryTrack?: string[];
  removeDeliveryTrack?: string[];
  priorityIn?: string[];
  clearPriorityIn?: string[];
  delivery?: string;
  depsSet?: string[];
  addDep?: string[];
  removeDep?: string[];
  tagsSet?: string[];
  addTag?: string[];
  removeTag?: string[];
  fixVersionsSet?: string[];
  addFixVersion?: string[];
  removeFixVersion?: string[];
  releasedInSet?: string[];
  addReleasedIn?: string[];
  removeReleasedIn?: string[];
  storyPoints?: string;
  plannedHours?: string;
  bodyFile?: string;
  bodyStdin?: boolean;
  authorityRefSet?: string[];
  authorityRefAdd?: string[];
  authorityRefRemove?: string[];
  derivedRefSet?: string[];
  derivedRefAdd?: string[];
  derivedRefRemove?: string[];
  acceptanceSet?: string[];
  acceptanceAdd?: string[];
  acceptanceRemove?: string[];
  testsSet?: string[];
  testsAdd?: string[];
  testsRemove?: string[];
  linkedTasksSet?: string[];
  addLinkedTask?: string[];
  removeLinkedTask?: string[];
  dryRun?: boolean;
};

function collect(value: string, previous: string[] = []): string[] {
  return [...previous, value];
}

function unique(items: string[]): string[] {
  return [...new Set(items.map((item) => item.trim()).filter(Boolean))];
}

function removeValues(source: string[] | undefined, values: string[] | undefined): string[] | undefined {
  if (!source) return source;
  const removals = new Set((values ?? []).map((value) => value.trim()));
  const next = source.filter((entry) => !removals.has(entry));
  return next.length > 0 ? next : undefined;
}

function addValues(source: string[] | undefined, values: string[] | undefined): string[] | undefined {
  const next = unique([...(source ?? []), ...(values ?? [])]);
  return next.length > 0 ? next : undefined;
}

function setValues(values: string[] | undefined): string[] | undefined {
  if (!values || values.length === 0) {
    return undefined;
  }
  const next = unique(values);
  return next.length > 0 ? next : undefined;
}

function loadBody(options: { bodyFile?: string; bodyStdin?: boolean }): string | undefined {
  if (options.bodyFile) {
    return fs.readFileSync(options.bodyFile, "utf8");
  }
  if (options.bodyStdin) {
    return fs.readFileSync(0, "utf8");
  }
  return undefined;
}

function applyTrackPriorityOverrides(task: Task, instructions: string[] | undefined): Task {
  if (!instructions || instructions.length === 0) {
    return task;
  }
  const next = { ...(task.priority_context ?? {}) };
  for (const instruction of instructions) {
    const [track, priority] = instruction.split(":", 2).map((part) => part?.trim() ?? "");
    if (!track || !priority) {
      throw new Error(`Invalid --priority-in value '${instruction}'. Expected <track>:<priority>.`);
    }
    if (!Object.values(TaskPriority).includes(priority as TaskPriority)) {
      throw new Error(`Invalid priority '${priority}'. Expected one of ${Object.values(TaskPriority).join(", ")}.`);
    }
    next[track] = priority as TaskPriority;
  }
  return { ...task, priority_context: Object.keys(next).length > 0 ? next : undefined };
}

function clearTrackPriorityOverrides(task: Task, tracks: string[] | undefined): Task {
  if (!tracks || tracks.length === 0 || !task.priority_context) {
    return task;
  }
  const next = { ...task.priority_context };
  for (const track of tracks) {
    delete next[track];
  }
  return { ...task, priority_context: Object.keys(next).length > 0 ? next : undefined };
}

function normalizeTaskStatus(status: string): Task["status"] {
  const value = status.trim().toLowerCase();
  if (!Object.values(TaskStatus).includes(value as Task["status"])) {
    throw new Error(`Invalid status '${status}'. Expected one of ${Object.values(TaskStatus).join(", ")}.`);
  }
  return value as Task["status"];
}

function normalizeTaskPriority(priority: string): TaskPriority {
  const value = priority.trim().toLowerCase();
  if (!Object.values(TaskPriority).includes(value as TaskPriority)) {
    throw new Error(`Invalid priority '${priority}'. Expected one of ${Object.values(TaskPriority).join(", ")}.`);
  }
  return value as TaskPriority;
}

function renderTaskPreview(task: Task, body: string): string {
  return stringifyFrontmatter(task as unknown as Record<string, unknown>, body);
}

function normalizeOrigin(task: Task, authorityRefs: string[] | undefined, derivedRefs: string[] | undefined): Task {
  const nextOrigin = {
    ...(task.origin ?? {}),
    authority_refs: authorityRefs,
    derived_refs: derivedRefs,
  };
  const hasAuthority = Array.isArray(nextOrigin.authority_refs) && nextOrigin.authority_refs.length > 0;
  const hasDerived = Array.isArray(nextOrigin.derived_refs) && nextOrigin.derived_refs.length > 0;
  const hasPromoted = Array.isArray(nextOrigin.promoted_from) && nextOrigin.promoted_from.length > 0;
  if (!hasAuthority) {
    delete nextOrigin.authority_refs;
  }
  if (!hasDerived) {
    delete nextOrigin.derived_refs;
  }
  if (!hasPromoted) {
    delete nextOrigin.promoted_from;
  }
  return {
    ...task,
    origin: hasAuthority || hasDerived || hasPromoted ? nextOrigin : undefined,
  };
}

function updateTask(id: string, options: UpdateOptions): void {
  const root = resolveRepoRoot();
  const { filePath, parsed } = loadTaskEntry(root, id);
  let next: Task = {
    ...parsed.task,
    updated: new Date().toISOString().slice(0, 10),
  };

  if (options.title) next.title = options.title.trim();
  if (options.priority) next.priority = normalizeTaskPriority(options.priority);
  if (options.status) next.status = normalizeTaskStatus(options.status);
  if (options.assign !== undefined) next.assignee = options.assign.trim() || null;
  if (options.track) next.track = options.track.trim();
  if (options.delivery !== undefined) next.delivery = options.delivery.trim() || null;
  if (options.storyPoints !== undefined) next.story_points = Number(options.storyPoints);
  if (options.plannedHours !== undefined) next = setTaskPlannedHours(next, Number(options.plannedHours));

  const nextAuthorityRefs =
    options.authorityRefSet && options.authorityRefSet.length > 0
      ? setValues(options.authorityRefSet)
      : addValues(removeValues(next.origin?.authority_refs, options.authorityRefRemove), options.authorityRefAdd);
  const nextDerivedRefs =
    options.derivedRefSet && options.derivedRefSet.length > 0
      ? setValues(options.derivedRefSet)
      : addValues(removeValues(next.origin?.derived_refs, options.derivedRefRemove), options.derivedRefAdd);

  next = {
    ...next,
    delivery_tracks:
      options.deliveryTracksSet && options.deliveryTracksSet.length > 0
        ? setValues(options.deliveryTracksSet)
        : addValues(removeValues(next.delivery_tracks, options.removeDeliveryTrack), options.addDeliveryTrack),
    depends_on:
      options.depsSet && options.depsSet.length > 0
        ? setValues(options.depsSet)
        : addValues(removeValues(next.depends_on, options.removeDep), options.addDep),
    tags:
      options.tagsSet && options.tagsSet.length > 0
        ? setValues(options.tagsSet)
        : addValues(removeValues(next.tags, options.removeTag), options.addTag),
    fix_versions:
      options.fixVersionsSet && options.fixVersionsSet.length > 0
        ? setValues(options.fixVersionsSet)
        : addValues(removeValues(next.fix_versions, options.removeFixVersion), options.addFixVersion),
    released_in:
      options.releasedInSet && options.releasedInSet.length > 0
        ? setValues(options.releasedInSet)
        : addValues(removeValues(next.released_in, options.removeReleasedIn), options.addReleasedIn),
    acceptance:
      options.acceptanceSet && options.acceptanceSet.length > 0
        ? setValues(options.acceptanceSet)
        : addValues(removeValues(next.acceptance, options.acceptanceRemove), options.acceptanceAdd),
    tests_required:
      options.testsSet && options.testsSet.length > 0
        ? setValues(options.testsSet)
        : addValues(removeValues(next.tests_required, options.testsRemove), options.testsAdd),
  };
  next = normalizeOrigin(next, nextAuthorityRefs, nextDerivedRefs);

  next = clearTrackPriorityOverrides(applyTrackPriorityOverrides(next, options.priorityIn), options.clearPriorityIn);
  next = validateTaskForWrite(root, next, filePath);
  const nextBody = loadBody(options) ?? parsed.body;
  if (options.dryRun) {
    console.log(renderTaskPreview(next, nextBody).trimEnd());
    return;
  }
  writeTaskEntry(root, filePath, parsed, next, nextBody);
  console.log(`Updated ${next.id}`);
}

function updateIdea(id: string, options: UpdateOptions): void {
  const root = resolveRepoRoot();
  const { filePath, parsed } = loadIdeaEntry(root, id);
  const nextStatus = options.status?.trim().toLowerCase();
  if (nextStatus && !Object.values(IdeaStatus).includes(nextStatus as Idea["status"])) {
    throw new Error(`Invalid idea status '${options.status}'. Expected one of ${Object.values(IdeaStatus).join(", ")}.`);
  }
  const next: Idea = {
    ...parsed.idea,
    title: options.title?.trim() || parsed.idea.title,
    status: (nextStatus as Idea["status"]) || parsed.idea.status,
    tags:
      (options.tagsSet && options.tagsSet.length > 0
        ? setValues(options.tagsSet)
        : addValues(removeValues(parsed.idea.tags, options.removeTag), options.addTag)) ?? [],
    linked_tasks:
      (options.linkedTasksSet && options.linkedTasksSet.length > 0
        ? setValues(options.linkedTasksSet)
        : addValues(removeValues(parsed.idea.linked_tasks, options.removeLinkedTask), options.addLinkedTask)) ?? [],
  };
  const nextBody = loadBody(options) ?? parsed.body;
  if (options.dryRun) {
    console.log(stringifyFrontmatter(next as unknown as Record<string, unknown>, nextBody).trimEnd());
    return;
  }
  writeIdeaFile(filePath, parsed, next, nextBody);
  console.log(`Updated ${next.id}`);
}

export function registerUpdateCommand(program: Command): void {
  program
    .command("update")
    .description("Update an existing COOP task or idea")
    .argument("<id-or-type>", "Task or idea id/alias, or an explicit entity type")
    .argument("[id]", "Entity id when an explicit type is provided")
    .option("--title <title>")
    .option("--priority <priority>")
    .option("--status <status>")
    .option("--assign <user>")
    .option("--track <id>", "Set the task home/origin track")
    .option("--delivery <id>", "Set the task primary delivery id")
    .option("--story-points <n>")
    .option("--planned-hours <n>")
    .option("--delivery-tracks-set <id>", "Replace the full delivery_tracks list", collect, [])
    .option("--add-delivery-track <id>", "", collect, [])
    .option("--remove-delivery-track <id>", "", collect, [])
    .option("--priority-in <track:priority>", "", collect, [])
    .option("--clear-priority-in <track>", "", collect, [])
    .option("--deps-set <id>", "Replace the full depends_on list", collect, [])
    .option("--add-dep <id>", "", collect, [])
    .option("--remove-dep <id>", "", collect, [])
    .option("--tags-set <tag>", "Replace the full tags list", collect, [])
    .option("--add-tag <tag>", "", collect, [])
    .option("--remove-tag <tag>", "", collect, [])
    .option("--fix-versions-set <v>", "Replace the full fix_versions list", collect, [])
    .option("--add-fix-version <v>", "", collect, [])
    .option("--remove-fix-version <v>", "", collect, [])
    .option("--released-in-set <v>", "Replace the full released_in list", collect, [])
    .option("--add-released-in <v>", "", collect, [])
    .option("--remove-released-in <v>", "", collect, [])
    .option("--authority-ref-set <ref>", "Replace the full authority_refs list", collect, [])
    .option("--authority-ref-add <ref>", "", collect, [])
    .option("--authority-ref-remove <ref>", "", collect, [])
    .option("--derived-ref-set <ref>", "Replace the full derived_refs list", collect, [])
    .option("--derived-ref-add <ref>", "", collect, [])
    .option("--derived-ref-remove <ref>", "", collect, [])
    .option("--acceptance-set <text>", "Replace the full acceptance list; repeat the flag to set multiple entries", collect, [])
    .option("--acceptance-add <text>", "", collect, [])
    .option("--acceptance-remove <text>", "", collect, [])
    .option("--tests-set <text>", "Replace the full tests_required list; repeat the flag to set multiple entries", collect, [])
    .option("--tests-add <text>", "", collect, [])
    .option("--tests-remove <text>", "", collect, [])
    .option("--linked-tasks-set <id>", "Replace the full linked_tasks list on an idea", collect, [])
    .option("--add-linked-task <id>", "", collect, [])
    .option("--remove-linked-task <id>", "", collect, [])
    .option("--body-file <path>")
    .option("--body-stdin")
    .option("--dry-run")
    .action((first: string, second: string | undefined, options: UpdateOptions) => {
      let resolved = resolveOptionalEntityArg(first, second, ["task", "idea"], "task");
      if (!second && resolved.entity === "task") {
        try {
          updateTask(resolved.id, options);
          return;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (!message.includes("not found")) {
            throw error;
          }
          resolved = { entity: "idea", id: first.trim() };
        }
      }
      if (resolved.entity === "idea") {
        updateIdea(resolved.id, options);
        return;
      }
      updateTask(resolved.id, options);
    });
}
