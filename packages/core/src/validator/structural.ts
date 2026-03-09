import path from "node:path";

import { TaskStatus, TaskType } from "../models/enums";
import type { Task } from "../models/task";
import type { ValidationError } from "./types";

const ID_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export interface StructuralValidationContext {
  filePath?: string;
}

function error(field: string, rule: string, message: string): ValidationError {
  return { level: "error", field, rule, message };
}

function isIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) {
    return false;
  }
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.valueOf())) {
    return false;
  }
  return date.toISOString().slice(0, 10) === value;
}

export function validateStructural(task: Task, context: StructuralValidationContext = {}): ValidationError[] {
  const errors: ValidationError[] = [];

  const required: Array<keyof Task> = ["id", "title", "type", "status", "created", "updated"];
  for (const field of required) {
    const value = task[field];
    if (typeof value !== "string" || value.trim().length === 0) {
      errors.push(
        error(String(field), "struct.required_layer_a", `Field '${String(field)}' must be a non-empty string.`),
      );
    }
  }

  if (typeof task.id === "string" && task.id.trim().length > 0 && !ID_PATTERN.test(task.id)) {
    errors.push(error("id", "struct.id_pattern", `Task id '${task.id}' must match ${ID_PATTERN}.`));
  }

  if (
    typeof task.type === "string" &&
    !Object.values(TaskType).includes(task.type as (typeof TaskType)[keyof typeof TaskType])
  ) {
    errors.push(error("type", "struct.type_enum", `Invalid task type '${task.type}'.`));
  }

  if (
    typeof task.status === "string" &&
    !Object.values(TaskStatus).includes(task.status as (typeof TaskStatus)[keyof typeof TaskStatus])
  ) {
    errors.push(error("status", "struct.status_enum", `Invalid task status '${task.status}'.`));
  }

  if (typeof task.created === "string" && !isIsoDate(task.created)) {
    errors.push(error("created", "struct.created_iso_date", `Field 'created' must be an ISO date (YYYY-MM-DD).`));
  }

  if (typeof task.updated === "string" && !isIsoDate(task.updated)) {
    errors.push(error("updated", "struct.updated_iso_date", `Field 'updated' must be an ISO date (YYYY-MM-DD).`));
  }

  if (context.filePath) {
    const expected = path.basename(context.filePath, path.extname(context.filePath));
    if (typeof task.id === "string" && task.id !== expected) {
      errors.push(
        error("id", "struct.id_matches_filename", `Task id '${task.id}' must match filename '${expected}'.`),
      );
    }
  }

  return errors;
}
