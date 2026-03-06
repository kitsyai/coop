import type { Task } from "../models/task";
import { validateReferential, type ReferentialValidationContext } from "./referential";
import { validateSemantic, type SemanticValidationContext } from "./semantic";
import { validateStructural, type StructuralValidationContext } from "./structural";
import type { ValidationError } from "./types";

export * from "./referential";
export * from "./semantic";
export * from "./structural";
export * from "./transition";
export * from "./types";

export interface ValidationContext
  extends StructuralValidationContext,
    ReferentialValidationContext,
    SemanticValidationContext {}

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationError[];
  issues: ValidationError[];
}

export function validate(task: Task, context: ValidationContext = {}): ValidationResult {
  const issues = [
    ...validateStructural(task, context),
    ...validateReferential(task, context),
    ...validateSemantic(task, context),
  ];

  const errors = issues.filter((issue) => issue.level === "error");
  const warnings = issues.filter((issue) => issue.level === "warning");
  return {
    valid: errors.length === 0,
    errors,
    warnings,
    issues,
  };
}
