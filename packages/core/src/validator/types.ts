export type ValidationLevel = "error" | "warning";

export interface ValidationError {
  level: ValidationLevel;
  field: string;
  message: string;
  rule: string;
}
