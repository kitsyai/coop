import fs from "node:fs";

import type { CoopEventEmitter } from "../events/emitter";
import type { Task } from "../models/task";
import { stringifyFrontmatter } from "./frontmatter";

const TASK_FIELD_ORDER = [
  "id",
  "short_id",
  "title",
  "type",
  "status",
  "created",
  "updated",
  "aliases",
  "priority",
  "track",
  "delivery_tracks",
  "priority_context",
  "promoted_at",
  "promoted_track",
  "assignee",
  "depends_on",
  "tags",
  "delivery",
  "fix_versions",
  "released_in",
  "acceptance",
  "tests_required",
  "origin",
  "complexity",
  "determinism",
  "story_points",
  "estimate",
  "resources",
  "time",
  "execution",
  "artifacts",
  "governance",
  "risk",
  "metrics",
  "enterprise",
  "comments",
] as const;

const ORDERED_TASK_FIELDS = new Set<string>(TASK_FIELD_ORDER as unknown as string[]);

export interface WriteTaskOptions {
  body?: string;
  raw?: Record<string, unknown>;
  filePath?: string;
  eventEmitter?: CoopEventEmitter;
}

function buildOrderedFrontmatter(task: Task, raw?: Record<string, unknown>): Record<string, unknown> {
  const taskRecord = task as unknown as Record<string, unknown>;
  const ordered: Record<string, unknown> = {};

  for (const key of TASK_FIELD_ORDER) {
    const fromTask = taskRecord[key];
    if (fromTask !== undefined) {
      ordered[key] = fromTask;
      continue;
    }

    if (raw && Object.prototype.hasOwnProperty.call(raw, key)) {
      const fromRaw = raw[key];
      if (fromRaw !== undefined) {
        ordered[key] = fromRaw;
      }
    }
  }

  if (!raw) {
    return ordered;
  }

  for (const key of Object.keys(raw)) {
    if (ORDERED_TASK_FIELDS.has(key)) {
      continue;
    }
    ordered[key] = raw[key];
  }

  return ordered;
}

export function writeTask(task: Task, options: WriteTaskOptions = {}): string {
  const frontmatter = buildOrderedFrontmatter(task, options.raw);
  const output = stringifyFrontmatter(frontmatter, options.body ?? "");
  if (options.filePath) {
    const existedBeforeWrite = fs.existsSync(options.filePath);
    fs.writeFileSync(options.filePath, output, "utf8");
    if (!existedBeforeWrite) {
      options.eventEmitter?.emit({
        type: "task.created",
        timestamp: new Date().toISOString(),
        payload: {
          task_id: task.id,
          title: task.title,
          task_type: task.type,
          file_path: options.filePath,
        },
      });
    }
  }
  return output;
}
