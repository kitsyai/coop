import fs from "node:fs";
import path from "node:path";

import { parseIdeaFile, type Task } from "@kitsy/coop-core";
import type { Command } from "commander";

import { resolveReference } from "../utils/aliases";
import { ensureCoopInitialized, resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { loadTaskEntry, loadTrackEntries, resolveDeliveryEntry, resolveExistingTrackId, taskEffectivePriority } from "../utils/work-items";
import { readWorkingContext } from "../utils/working-context";

type ShowOptions = {
  compact?: boolean;
};

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (Array.isArray(value)) return value.length > 0 ? value.join(", ") : "-";
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

function pushListSection(lines: string[], title: string, values?: string[]): void {
  lines.push(`${title}:`);
  if (!values || values.length === 0) {
    lines.push("- none");
    return;
  }
  for (const value of values) {
    lines.push(`- ${value}`);
  }
}

function loadComputedFromIndex(root: string, taskId: string): Record<string, unknown> | null {
  const indexPath = path.join(ensureCoopInitialized(root), ".index", "tasks.json");
  if (!fs.existsSync(indexPath)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  } catch {
    return null;
  }

  if (Array.isArray(parsed)) {
    const match = parsed.find((entry) => {
      if (!entry || typeof entry !== "object") return false;
      return (entry as Record<string, unknown>).id === taskId;
    });
    if (!match || typeof match !== "object") return null;
    const record = match as Record<string, unknown>;
    const computed = record.computed;
    return computed && typeof computed === "object" ? (computed as Record<string, unknown>) : record;
  }

  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const tasks = record.tasks;
    if (Array.isArray(tasks)) {
      const match = tasks.find((entry) => {
        if (!entry || typeof entry !== "object") return false;
        return (entry as Record<string, unknown>).id === taskId;
      });
      if (match && typeof match === "object") {
        const asRecord = match as Record<string, unknown>;
        const computed = asRecord.computed;
        return computed && typeof computed === "object" ? (computed as Record<string, unknown>) : asRecord;
      }
    }

    const direct = record[taskId];
    if (direct && typeof direct === "object") {
      return direct as Record<string, unknown>;
    }
  }

  return null;
}

function formatTimeSummary(task: Task): string {
  const planned = task.time?.planned_hours;
  const worked = (task.time?.logs ?? []).filter((entry) => entry.kind === "worked").reduce((sum, entry) => sum + entry.hours, 0);
  const plannedLogged = (task.time?.logs ?? []).filter((entry) => entry.kind === "planned").reduce((sum, entry) => sum + entry.hours, 0);
  return `planned_hours=${planned ?? "-"} | planned_logged=${plannedLogged || 0} | worked=${worked || 0}`;
}

function showTask(taskId: string, options: ShowOptions = {}): void {
  const root = resolveRepoRoot();
  const context = readWorkingContext(root, resolveCoopHome());
  const { filePath, parsed } = loadTaskEntry(root, taskId);
  const task = parsed.task;
  const body = parsed.body.trim();
  const computed = loadComputedFromIndex(root, task.id);

  if (options.compact) {
    const compactLines = [
      `Task: ${task.id}`,
      `Short ID: ${task.short_id ?? "-"}`,
      `Title: ${task.title}`,
      `Status: ${task.status}`,
      `Priority: ${task.priority ?? "-"}`,
      `Effective Priority: ${taskEffectivePriority(task, context.track)}`,
      `Track: ${task.track ?? "-"}`,
      `Delivery: ${task.delivery ?? "-"}`,
      `Assignee: ${task.assignee ?? "-"}`,
      `Depends On: ${stringify(task.depends_on)}`,
      `Acceptance: ${task.acceptance && task.acceptance.length > 0 ? task.acceptance.join(" | ") : "-"}`,
      `Tests Required: ${task.tests_required && task.tests_required.length > 0 ? task.tests_required.join(", ") : "-"}`,
      `File: ${path.relative(root, filePath)}`,
    ];
    console.log(compactLines.join("\n"));
    return;
  }

  const lines = [
    `Task: ${task.id}`,
    `Short ID: ${task.short_id ?? "-"}`,
    `Title: ${task.title}`,
    `Status: ${task.status}`,
    `Type: ${task.type}`,
    `Priority: ${task.priority ?? "-"}`,
    `Effective Priority: ${taskEffectivePriority(task, context.track)}`,
    `Track: ${task.track ?? "-"}`,
    `Delivery Tracks: ${stringify(task.delivery_tracks)}`,
    `Priority Context: ${stringify(task.priority_context)}`,
    `Assignee: ${task.assignee ?? "-"}`,
    `Delivery: ${task.delivery ?? "-"}`,
    `Fix Versions: ${stringify(task.fix_versions)}`,
    `Released In: ${stringify(task.released_in)}`,
    `Story Points: ${task.story_points ?? "-"}`,
    `Time: ${formatTimeSummary(task)}`,
    `Aliases: ${stringify(task.aliases)}`,
    `Depends On: ${stringify(task.depends_on)}`,
    `Tags: ${stringify(task.tags)}`,
    `Created: ${task.created}`,
    `Updated: ${task.updated}`,
    `File: ${path.relative(root, filePath)}`,
    "",
  ];

  pushListSection(lines, "Acceptance", task.acceptance);
  lines.push("");
  pushListSection(lines, "Tests Required", task.tests_required);
  lines.push("");
  lines.push("Origin:");
  if (!task.origin) {
    lines.push("- none");
  } else {
    lines.push(`- Authority Refs: ${stringify(task.origin.authority_refs)}`);
    lines.push(`- Derived Refs: ${stringify(task.origin.derived_refs)}`);
    lines.push(`- Promoted From: ${stringify(task.origin.promoted_from)}`);
    lines.push(`- Promoted To: ${stringify(task.origin.promoted_to)}`);
    lines.push(`- Snapshot SHA256: ${task.origin.snapshot_sha256 ?? "-"}`);
  }
  lines.push("", "Comments:");
  if (!task.comments || task.comments.length === 0) {
    lines.push("- none");
  } else {
    for (const comment of task.comments) {
      lines.push(`- ${comment.at} ${comment.author}: ${comment.body}`);
    }
  }
  lines.push("", "Time Logs:");
  if (!task.time?.logs || task.time.logs.length === 0) {
    lines.push("- none");
  } else {
    for (const entry of task.time.logs) {
      lines.push(`- ${entry.at} ${entry.actor} ${entry.kind} ${entry.hours}h${entry.note ? ` (${entry.note})` : ""}`);
    }
  }
  lines.push("", "Body:", body || "-", "", "Computed:");

  if (!computed) {
    lines.push(`index not built (${path.relative(root, path.join(ensureCoopInitialized(root), ".index", "tasks.json"))} missing)`);
  } else {
    for (const [key, value] of Object.entries(computed)) {
      lines.push(`- ${key}: ${stringify(value)}`);
    }
  }

  console.log(lines.join("\n"));
}

function showIdea(ideaId: string, options: ShowOptions = {}): void {
  const root = resolveRepoRoot();
  const target = resolveReference(root, ideaId, "idea");
  const ideaFile = path.join(root, ...target.file.split("/"));
  const parsed = parseIdeaFile(ideaFile);
  const idea = parsed.idea;
  const body = parsed.body.trim();

  if (options.compact) {
    console.log(
      [
        `Idea: ${idea.id}`,
        `Short ID: ${idea.short_id ?? "-"}`,
        `Title: ${idea.title}`,
        `Status: ${idea.status}`,
        `Tags: ${stringify(idea.tags)}`,
        `Linked Tasks: ${stringify(idea.linked_tasks)}`,
        `File: ${path.relative(root, ideaFile)}`,
      ].join("\n"),
    );
    return;
  }

  const lines = [
    `Idea: ${idea.id}`,
    `Short ID: ${idea.short_id ?? "-"}`,
    `Title: ${idea.title}`,
    `Status: ${idea.status}`,
    `Author: ${idea.author}`,
    `Source: ${idea.source}`,
    `Aliases: ${stringify(idea.aliases)}`,
    `Tags: ${stringify(idea.tags)}`,
    `Linked Tasks: ${stringify(idea.linked_tasks)}`,
    `Created: ${idea.created}`,
    `File: ${path.relative(root, ideaFile)}`,
    "",
    "Body:",
    body || "-",
  ];

  console.log(lines.join("\n"));
}

function showDelivery(ref: string, options: ShowOptions = {}): void {
  const root = resolveRepoRoot();
  const { filePath, delivery, body } = resolveDeliveryEntry(root, ref);
  if (options.compact) {
    console.log(
      [
        `Delivery: ${delivery.id}`,
        `Short ID: ${delivery.short_id ?? "-"}`,
        `Name: ${delivery.name}`,
        `Status: ${delivery.status}`,
        `Target Date: ${delivery.target_date ?? "-"}`,
        `Scope Include: ${delivery.scope.include.length > 0 ? delivery.scope.include.join(", ") : "-"}`,
        `File: ${path.relative(root, filePath)}`,
      ].join("\n"),
    );
    return;
  }
  const lines = [
    `Delivery: ${delivery.id}`,
    `Short ID: ${delivery.short_id ?? "-"}`,
    `Name: ${delivery.name}`,
    `Status: ${delivery.status}`,
    `Target Date: ${delivery.target_date ?? "-"}`,
    `Started Date: ${delivery.started_date ?? "-"}`,
    `Delivered Date: ${delivery.delivered_date ?? "-"}`,
    `Capacity Profiles: ${delivery.capacity_profiles.length > 0 ? delivery.capacity_profiles.join(", ") : "-"}`,
    `Scope Include: ${delivery.scope.include.length > 0 ? delivery.scope.include.join(", ") : "-"}`,
    `Scope Exclude: ${delivery.scope.exclude.length > 0 ? delivery.scope.exclude.join(", ") : "-"}`,
    `File: ${path.relative(root, filePath)}`,
    "",
    "Body:",
    body.trim() || "-",
  ];
  console.log(lines.join("\n"));
}

function showTrack(ref: string, options: ShowOptions = {}): void {
  const root = resolveRepoRoot();
  const resolvedId = resolveExistingTrackId(root, ref);
  if (!resolvedId) {
    throw new Error(`Track '${ref}' not found.`);
  }
  const entry = loadTrackEntries(root).find((candidate) => candidate.track.id === resolvedId);
  if (!entry) {
    throw new Error(`Track '${ref}' not found.`);
  }
  const track = entry.track;
  const base = [
    `Track: ${track.id}`,
    `Short ID: ${track.short_id ?? "-"}`,
    `Name: ${track.name}`,
    `Profiles: ${(track.capacity_profiles ?? []).join(", ") || "-"}`,
    `Max WIP: ${track.constraints?.max_concurrent_tasks ?? "-"}`,
    `Allowed Types: ${(track.constraints?.allowed_types ?? []).join(", ") || "-"}`,
    `File: ${path.relative(root, entry.filePath)}`,
  ];
  console.log((options.compact ? base.filter((line) => !line.startsWith("Allowed Types")) : base).join("\n"));
}

function showByReference(ref: string, options: ShowOptions = {}): void {
  const root = resolveRepoRoot();
  try {
    const resolved = resolveReference(root, ref);
    if (resolved.type === "task") {
      showTask(ref, options);
      return;
    }
    showIdea(ref, options);
    return;
  } catch {
    try {
      showDelivery(ref, options);
    } catch {
      showTrack(ref, options);
    }
  }
}

export function registerShowCommand(program: Command): void {
  const show = program
    .command("show")
    .description("Show detailed COOP entities")
    .argument("[ref]", "Task, idea, or delivery reference")
    .option("--compact", "Show a smaller summary view")
    .action((ref: string | undefined, options: ShowOptions) => {
      if (!ref?.trim()) {
        throw new Error("Provide a task, idea, or delivery reference.");
      }
      showByReference(ref, options);
    });

  show
    .command("task")
    .description("Show task details")
    .argument("<id>", "Task ID")
    .option("--compact", "Show a smaller summary view")
    .action((id: string, options: ShowOptions) => {
      showTask(id, options);
    });

  show
    .command("idea")
    .description("Show idea details")
    .argument("<id>", "Idea ID")
    .option("--compact", "Show a smaller summary view")
    .action((id: string, options: ShowOptions) => {
      showIdea(id, options);
    });

  show
    .command("track")
    .description("Show track details")
    .argument("<id>", "Track id, short id, or unique name")
    .option("--compact", "Show a smaller summary view")
    .action((id: string, options: ShowOptions) => {
      showTrack(id, options);
    });

  show
    .command("delivery")
    .description("Show delivery details")
    .argument("<id>", "Delivery id or name")
    .option("--compact", "Show a smaller summary view")
    .action((id: string, options: ShowOptions) => {
      showDelivery(id, options);
    });
}
