import fs from "node:fs";

import { TaskStatus, TaskType } from "../models/enums";
import type { Task } from "../models/task";
import { parseFrontmatterContent } from "./frontmatter";

export interface ParsedTask {
  task: Task;
  body: string;
  raw: Record<string, unknown>;
}

const REQUIRED_LAYER_A_FIELDS = ["id", "title", "type", "status", "created", "updated"] as const;

function readStringField(raw: Record<string, unknown>, field: string, source: string): string {
  const value = raw[field];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${source}: missing or invalid required field '${field}'.`);
  }
  return value;
}

function validateLayerA(raw: Record<string, unknown>, source: string): void {
  for (const field of REQUIRED_LAYER_A_FIELDS) {
    readStringField(raw, field, source);
  }

  const type = readStringField(raw, "type", source);
  if (!Object.values(TaskType).includes(type as (typeof TaskType)[keyof typeof TaskType])) {
    throw new Error(`${source}: invalid task type '${type}'.`);
  }

  const status = readStringField(raw, "status", source);
  if (!Object.values(TaskStatus).includes(status as (typeof TaskStatus)[keyof typeof TaskStatus])) {
    throw new Error(`${source}: invalid task status '${status}'.`);
  }
}

export function parseTaskContent(content: string, source = "<content>"): ParsedTask {
  const { frontmatter, body } = parseFrontmatterContent(content, source);
  validateLayerA(frontmatter, source);
  return {
    task: frontmatter as unknown as Task,
    body,
    raw: frontmatter,
  };
}

export function parseTaskFile(filePath: string): ParsedTask {
  const content = fs.readFileSync(filePath, "utf8");
  return parseTaskContent(content, filePath);
}
