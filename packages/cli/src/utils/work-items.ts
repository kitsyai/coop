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
  writeYamlFile,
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
import {
  coopDir,
  generateStableShortId,
  listDeliveryFiles,
  listTrackFiles,
  readCoopConfig,
  resolveRepoRoot,
  todayIsoDate,
} from "./repo";

export type TrackEntry = { track: Track; filePath: string };
export type DeliveryEntry = { delivery: Delivery; filePath: string; body: string; raw: Record<string, unknown> };

function writeTrackFile(filePath: string, track: Track): void {
  writeYamlFile(filePath, track as unknown as Record<string, unknown>);
}

function writeDeliveryFile(filePath: string, delivery: Delivery, raw: Record<string, unknown>, body: string): void {
  const payload = { ...raw, ...delivery };
  if (body.trim().length > 0) {
    fs.writeFileSync(filePath, stringifyFrontmatter(payload, body), "utf8");
    return;
  }
  writeYamlFile(filePath, payload);
}

export function loadTrackEntries(root: string): TrackEntry[] {
  const rawEntries = listTrackFiles(root)
    .map((filePath) => ({ track: parseYamlFile<Track>(filePath), filePath }))
    .sort((a, b) => a.track.id.localeCompare(b.track.id));
  const used = rawEntries
    .map((entry) => entry.track.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
  let mutated = false;
  for (const entry of rawEntries) {
    if (entry.track.short_id?.trim()) {
      continue;
    }
    entry.track.short_id = generateStableShortId(root, "track", entry.track.id, used);
    used.push(entry.track.short_id);
    writeTrackFile(entry.filePath, entry.track);
    mutated = true;
  }
  return mutated ? rawEntries.map((entry) => ({ track: parseYamlFile<Track>(entry.filePath), filePath: entry.filePath })) : rawEntries;
}

export function loadDeliveryEntries(root: string): DeliveryEntry[] {
  const rawEntries = listDeliveryFiles(root)
    .map((filePath) => {
      const parsed = parseDeliveryFile(filePath);
      return { delivery: parsed.delivery, filePath, body: parsed.body, raw: parsed.raw };
    })
    .sort((a, b) => a.delivery.id.localeCompare(b.delivery.id));
  const used = rawEntries
    .map((entry) => entry.delivery.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
  let mutated = false;
  for (const entry of rawEntries) {
    if (entry.delivery.short_id?.trim()) {
      continue;
    }
    entry.delivery.short_id = generateStableShortId(root, "delivery", entry.delivery.id, used);
    used.push(entry.delivery.short_id);
    writeDeliveryFile(entry.filePath, entry.delivery, entry.raw, entry.body);
    mutated = true;
  }
  return mutated
    ? rawEntries.map((entry) => {
        const parsed = parseDeliveryFile(entry.filePath);
        return { delivery: parsed.delivery, filePath: entry.filePath, body: parsed.body, raw: parsed.raw };
      })
    : rawEntries;
}

function resolveUniqueShortId<T extends { id: string; short_id?: string; name?: string }>(
  entries: T[],
  value: string,
): T | undefined {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  const exact = entries.find((entry) => entry.short_id?.toLowerCase() === normalized);
  if (exact) return exact;
  if (normalized.length < 6) return undefined;
  const matches = entries.filter((entry) => entry.short_id?.toLowerCase().startsWith(normalized));
  if (matches.length === 1) {
    return matches[0];
  }
  if (matches.length > 1) {
    throw new Error(`Ambiguous short id '${value}'. Candidates: ${matches.map((entry) => entry.id).join(", ")}.`);
  }
  return undefined;
}

export function resolveExistingTrackId(root: string, trackId: string): string | undefined {
  const normalized = trackId.trim().toLowerCase();
  if (!normalized) return undefined;
  if (normalized === "unassigned") return "unassigned";
  const entries = loadTrackEntries(root);
  const byId = entries.find((entry) => entry.track.id.trim().toLowerCase() === normalized);
  if (byId) return byId.track.id.trim();
  const byShort = resolveUniqueShortId(entries.map((entry) => entry.track), normalized);
  if (byShort) return byShort.id.trim();
  const byName = entries.filter((entry) => entry.track.name.trim().toLowerCase() === normalized);
  if (byName.length === 1) return byName[0]!.track.id.trim();
  if (byName.length > 1) {
    throw new Error(`Multiple tracks match '${trackId}'. Use the track id or short id.`);
  }
  return undefined;
}

export function resolveExistingDeliveryId(root: string, deliveryId: string): string | undefined {
  const normalized = deliveryId.trim().toLowerCase();
  if (!normalized) return undefined;
  const entries = loadDeliveryEntries(root);
  const byId = entries.find((entry) => entry.delivery.id.trim().toLowerCase() === normalized);
  if (byId) return byId.delivery.id.trim();
  const byShort = resolveUniqueShortId(entries.map((entry) => entry.delivery), normalized);
  if (byShort) return byShort.id.trim();
  const byName = entries.filter((entry) => entry.delivery.name.trim().toLowerCase() === normalized);
  if (byName.length === 1) return byName[0]!.delivery.id.trim();
  if (byName.length > 1) {
    throw new Error(`Multiple deliveries match '${deliveryId}'. Use the delivery id or short id.`);
  }
  return undefined;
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
  const parsed = parseTaskFile(filePath);
  if (!parsed.task.short_id?.trim()) {
    const shortId = generateStableShortId(root, "task", parsed.task.id);
    const nextTask = { ...parsed.task, short_id: shortId };
    const nextRaw = { ...parsed.raw, short_id: shortId };
    writeTask(nextTask, { body: parsed.body, raw: nextRaw, filePath });
    return { filePath, parsed: parseTaskFile(filePath) };
  }
  return { filePath, parsed };
}

export function loadIdeaEntry(root: string, idOrAlias: string): { filePath: string; parsed: ParsedIdea } {
  const filePath = resolveIdeaFile(root, idOrAlias);
  const parsed = parseIdeaFile(filePath);
  if (!parsed.idea.short_id?.trim()) {
    const shortId = generateStableShortId(root, "idea", parsed.idea.id);
    const nextRaw = { ...parsed.raw, short_id: shortId };
    const output = stringifyFrontmatter(nextRaw, parsed.body);
    fs.writeFileSync(filePath, output, "utf8");
    return { filePath, parsed: parseIdeaFile(filePath) };
  }
  return { filePath, parsed };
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
    promoted_at: new Date().toISOString(),
    promoted_track: context.track?.trim() || null,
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
  const target = ref.trim().toLowerCase();
  const entries = loadDeliveryEntries(root);
  const direct = entries.find((entry) => entry.delivery.id.toLowerCase() === target);
  if (direct) return direct;
  const byShort = resolveUniqueShortId(entries.map((entry) => entry.delivery), target);
  if (byShort) {
    return entries.find((entry) => entry.delivery.id === byShort.id)!;
  }
  const byName = entries.filter((entry) => entry.delivery.name.toLowerCase() === target);
  if (byName.length === 1) return byName[0]!;
  if (byName.length > 1) {
    throw new Error(`Multiple deliveries match '${ref}'. Use the delivery id or short id.`);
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
