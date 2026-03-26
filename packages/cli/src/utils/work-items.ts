import fs from "node:fs";
import path from "node:path";

import {
  effective_priority,
  parseYamlFile,
  parseDeliveryFile,
  parseIdeaFile,
  parseTaskFile,
  stringifyFrontmatter,
  validateStructural,
  validateSemantic,
  writeTask,
  type Track,
  type Delivery,
  type Idea,
  type ParsedIdea,
  type ParsedTask,
  type Task,
  type TaskPriority,
} from "@kitsy/coop-core";

import { resolveReference } from "./aliases";
import { coopDir, listDeliveryFiles, listTrackFiles, readCoopConfig, resolveRepoRoot, todayIsoDate } from "./repo";

function existingTrackMap(root: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const filePath of listTrackFiles(root)) {
    const track = parseYamlFile<Track>(filePath);
    if (track.id?.trim()) {
      map.set(track.id.trim().toLowerCase(), track.id.trim());
    }
  }
  return map;
}

function existingDeliveryMap(root: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const filePath of listDeliveryFiles(root)) {
    const delivery = parseDeliveryFile(filePath).delivery;
    if (delivery.id?.trim()) {
      map.set(delivery.id.trim().toLowerCase(), delivery.id.trim());
    }
  }
  return map;
}

export function resolveExistingTrackId(root: string, trackId: string): string | undefined {
  const normalized = trackId.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === "unassigned") return "unassigned";
  return existingTrackMap(root).get(normalized);
}

export function resolveExistingDeliveryId(root: string, deliveryId: string): string | undefined {
  const normalized = deliveryId.trim().toLowerCase();
  if (!normalized) return undefined;
  return existingDeliveryMap(root).get(normalized);
}

function assertExistingTrackId(root: string, trackId: string): string {
  const resolved = resolveExistingTrackId(root, trackId);
  if (resolved) {
    return resolved;
  }
  throw new Error(
    `Unknown track '${trackId}'. Create it first with \`coop create track --id ${trackId} --name \"${trackId}\"\` or use \`unassigned\`.`,
  );
}

function assertExistingDeliveryId(root: string, deliveryId: string): string {
  const resolved = resolveExistingDeliveryId(root, deliveryId);
  if (resolved) {
    return resolved;
  }
  throw new Error(`Unknown delivery '${deliveryId}'. Create it first with \`coop create delivery --id ${deliveryId} --name \"${deliveryId}\"\`.`);
}

function unique(values: string[]): string[] {
  return Array.from(new Set(values));
}

export function normalizeTaskReferences(root: string, task: Task): Task {
  const next: Task = { ...task };

  if (next.track?.trim()) {
    next.track = assertExistingTrackId(root, next.track.trim());
  }

  if (next.delivery?.trim()) {
    next.delivery = assertExistingDeliveryId(root, next.delivery.trim());
  }

  if (next.delivery_tracks?.length) {
    next.delivery_tracks = unique(next.delivery_tracks.map((trackId) => assertExistingTrackId(root, trackId)));
  }

  if (next.priority_context && typeof next.priority_context === "object") {
    const normalized: Record<string, TaskPriority> = {};
    for (const [trackId, priority] of Object.entries(next.priority_context)) {
      normalized[assertExistingTrackId(root, trackId)] = priority;
    }
    next.priority_context = normalized;
  }

  return next;
}

export function resolveTaskFile(root: string, idOrAlias: string): string {
  const reference = resolveReference(root, idOrAlias, "task");
  return path.join(root, ...reference.file.split("/"));
}

export function resolveIdeaFile(root: string, idOrAlias: string): string {
  const reference = resolveReference(root, idOrAlias, "idea");
  return path.join(root, ...reference.file.split("/"));
}

export function loadTaskEntry(root: string, idOrAlias: string): { filePath: string; parsed: ParsedTask } {
  const filePath = resolveTaskFile(root, idOrAlias);
  return { filePath, parsed: parseTaskFile(filePath) };
}

export function loadIdeaEntry(root: string, idOrAlias: string): { filePath: string; parsed: ParsedIdea } {
  const filePath = resolveIdeaFile(root, idOrAlias);
  return { filePath, parsed: parseIdeaFile(filePath) };
}

export function writeIdeaFile(filePath: string, parsed: ParsedIdea, idea: Idea, body = parsed.body): void {
  const output = stringifyFrontmatter({ ...parsed.raw, ...idea }, body);
  fs.writeFileSync(filePath, output, "utf8");
}

export function validateTaskForWrite(root: string, task: Task, filePath: string): Task {
  const normalized = normalizeTaskReferences(root, task);
  const structuralIssues = validateStructural(normalized, { filePath });
  const semanticIssues = validateSemantic(normalized);
  const errors = [...structuralIssues, ...semanticIssues].filter((issue) => issue.level === "error");
  if (errors.length > 0) {
    throw new Error(errors.map((issue) => `- ${issue.message}`).join("\n"));
  }
  return normalized;
}

export function writeTaskEntry(root: string, filePath: string, parsed: ParsedTask, task: Task, body = parsed.body): void {
  const normalized = validateTaskForWrite(root, task, filePath);
  writeTask(normalized, {
    body,
    raw: parsed.raw,
    filePath,
  });
}

export function appendTaskComment(task: Task, author: string, body: string, at = new Date().toISOString()): Task {
  return {
    ...task,
    updated: todayIsoDate(),
    comments: [...(task.comments ?? []), { at, author, body }],
  };
}

export function appendTaskTimeLog(
  task: Task,
  actor: string,
  kind: "planned" | "worked",
  hours: number,
  note?: string,
  at = new Date().toISOString(),
): Task {
  const current = task.time ?? {};
  return {
    ...task,
    updated: todayIsoDate(),
    time: {
      ...current,
      logs: [...(current.logs ?? []), { at, actor, kind, hours, note }],
    },
  };
}

export function setTaskPlannedHours(task: Task, plannedHours: number): Task {
  return {
    ...task,
    updated: todayIsoDate(),
    time: {
      ...(task.time ?? {}),
      planned_hours: plannedHours,
    },
  };
}

export function promoteTaskForContext(
  task: Task,
  context: { track?: string; version?: string },
): Task {
  const next: Task = {
    ...task,
    updated: todayIsoDate(),
    fix_versions: [...(task.fix_versions ?? [])],
    delivery_tracks: [...(task.delivery_tracks ?? [])],
    priority_context: { ...(task.priority_context ?? {}) },
  };

  const scopedTrack = context.track?.trim();
  if (scopedTrack) {
    if (task.track?.trim() !== scopedTrack && !next.delivery_tracks?.includes(scopedTrack)) {
      next.delivery_tracks = [...(next.delivery_tracks ?? []), scopedTrack];
    }
    next.priority_context = {
      ...(next.priority_context ?? {}),
      [scopedTrack]: "p0",
    };
  } else {
    next.priority = "p0";
  }

  const version = context.version?.trim();
  if (version && !next.fix_versions?.includes(version)) {
    next.fix_versions = [...(next.fix_versions ?? []), version];
  }

  return next;
}

export function taskEffectivePriority(task: Task, track?: string): TaskPriority {
  return effective_priority(task, track);
}

export function resolveDeliveryEntry(root: string, ref: string): { filePath: string; delivery: Delivery; body: string } {
  const files = listDeliveryFiles(root);
  const target = ref.trim().toLowerCase();
  const entries = files.map((filePath) => {
    const parsed = parseDeliveryFile(filePath);
    return { filePath, delivery: parsed.delivery, body: parsed.body };
  });
  const direct = entries.find((entry) => entry.delivery.id.toLowerCase() === target);
  if (direct) return direct;
  const byName = entries.filter((entry) => entry.delivery.name.toLowerCase() === target);
  if (byName.length === 1) return byName[0]!;
  if (byName.length > 1) {
    throw new Error(`Multiple deliveries match '${ref}'. Use the delivery id.`);
  }
  throw new Error(`Delivery '${ref}' not found.`);
}

export function sharedDefault(root: string, key: "track" | "delivery" | "version"): string | undefined {
  const config = readCoopConfig(root).raw;
  const defaults =
    typeof config.defaults === "object" && config.defaults !== null ? (config.defaults as Record<string, unknown>) : {};
  const value = defaults[key];
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function resolveCurrentRoot(): string {
  return resolveRepoRoot();
}

export function projectArtifactsDir(root: string): string {
  return readCoopConfig(root).artifactsDir;
}

export function projectCoopDir(root: string): string {
  return coopDir(root);
}
