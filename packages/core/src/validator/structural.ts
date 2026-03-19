import path from "node:path";

import { TaskStatus, TaskType } from "../models/enums";
import type { Task } from "../models/task";
import type { ValidationError } from "./types";

const ID_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)+$/;
const ALIAS_PATTERN = /^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_RE = /^[a-f0-9]{64}$/i;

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

function validateStringArrayField(
  errors: ValidationError[],
  field: string,
  value: unknown,
  options: { minLength?: number } = {},
): void {
  if (value === undefined) {
    return;
  }

  if (!Array.isArray(value)) {
    errors.push(error(field, `struct.${field}_array`, `Field '${field}' must be an array of strings.`));
    return;
  }

  for (const entry of value) {
    if (typeof entry !== "string" || entry.trim().length < (options.minLength ?? 1)) {
      errors.push(
        error(field, `struct.${field}_string`, `Field '${field}' entries must be non-empty strings.`),
      );
      return;
    }
  }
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

  const aliases = (task as Task & { aliases?: unknown }).aliases;
  if (aliases !== undefined) {
    if (!Array.isArray(aliases)) {
      errors.push(error("aliases", "struct.aliases_array", "Field 'aliases' must be an array of strings."));
    } else {
      const seen = new Set<string>();
      for (const rawAlias of aliases) {
        if (typeof rawAlias !== "string" || rawAlias.trim().length === 0) {
          errors.push(error("aliases", "struct.aliases_string", "Field 'aliases' entries must be non-empty strings."));
          continue;
        }
        const normalized = rawAlias.trim().toUpperCase().replace(/_/g, ".");
        if (!ALIAS_PATTERN.test(normalized)) {
          errors.push(
            error(
              "aliases",
              "struct.aliases_pattern",
              `Alias '${rawAlias}' is invalid. Use letters/numbers with '.' or '-' separators.`,
            ),
          );
          continue;
        }
        if (seen.has(normalized)) {
          errors.push(error("aliases", "struct.aliases_unique", `Alias '${rawAlias}' is duplicated.`));
          continue;
        }
        seen.add(normalized);
      }
    }
  }

  validateStringArrayField(errors, "acceptance", task.acceptance);
  validateStringArrayField(errors, "tests_required", task.tests_required);

  if (task.origin !== undefined) {
    if (!task.origin || typeof task.origin !== "object" || Array.isArray(task.origin)) {
      errors.push(error("origin", "struct.origin_object", "Field 'origin' must be an object."));
    } else {
      validateStringArrayField(errors, "origin.authority_refs", task.origin.authority_refs);
      validateStringArrayField(errors, "origin.derived_refs", task.origin.derived_refs);
      validateStringArrayField(errors, "origin.promoted_from", task.origin.promoted_from);
      validateStringArrayField(errors, "origin.promoted_to", task.origin.promoted_to);
      if (
        task.origin.snapshot_sha256 !== undefined &&
        (typeof task.origin.snapshot_sha256 !== "string" || !SHA256_RE.test(task.origin.snapshot_sha256))
      ) {
        errors.push(
          error(
            "origin.snapshot_sha256",
            "struct.origin_snapshot_sha256",
            "Field 'origin.snapshot_sha256' must be a 64-character SHA-256 hex string.",
          ),
        );
      }
    }
  }

  return errors;
}
