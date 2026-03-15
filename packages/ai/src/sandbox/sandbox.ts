import type { AgentContract } from "../contracts/contract";

export type FileAccessMode = "read" | "write";

export interface SandboxRunState {
  tokens_used: number;
  duration_minutes: number;
  file_changes: number;
}

function normalizePath(input: string): string {
  const collapsed = input
    .replace(/\\/g, "/")
    .replace(/\/+/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/$/, "")
    .trim();
  return collapsed.length > 0 ? collapsed : ".";
}

function isSubPath(candidate: string, parent: string): boolean {
  const pathValue = normalizePath(candidate);
  const parentValue = normalizePath(parent);
  if (parentValue === "." || parentValue === "") return true;
  return pathValue === parentValue || pathValue.startsWith(`${parentValue}/`);
}

function normalizeCommand(command: string): string {
  return command.trim().replace(/\s+/g, " ").toLowerCase();
}

function commandMatchesRule(command: string, rule: string): boolean {
  const normalizedCommand = normalizeCommand(command);
  const normalizedRule = normalizeCommand(rule);
  return (
    normalizedCommand === normalizedRule || normalizedCommand.startsWith(`${normalizedRule} `)
  );
}

function hasBlockedShellSyntax(command: string): boolean {
  return /(\|\||&&|[|;]|`|\$\()/.test(command);
}

/**
 * Validates whether a shell command is permitted by the contract sandbox.
 * [SPEC: Architecture v2.0 Â§13.2]
 */
export function validate_command(command: string, contract: AgentContract): boolean {
  if (!command || command.trim().length === 0) return false;
  if (hasBlockedShellSyntax(command)) return false;

  if (contract.permissions.forbidden_commands.some((rule) => commandMatchesRule(command, rule))) {
    return false;
  }

  const allowed = contract.permissions.allowed_commands;
  if (allowed.length === 0) {
    return true;
  }
  return allowed.some((rule) => commandMatchesRule(command, rule));
}

/**
 * Validates whether the requested file access is within sandboxed paths.
 * [SPEC: Architecture v2.0 Â§13.2]
 */
export function validate_file_access(pathValue: string, mode: FileAccessMode, contract: AgentContract): boolean {
  if (!pathValue || pathValue.trim().length === 0) return false;
  const normalized = normalizePath(pathValue);
  const canRead = contract.permissions.read_paths.some((readPath) => isSubPath(normalized, readPath));
  if (!canRead) return false;
  if (mode === "read") return true;
  return contract.permissions.write_paths.some((writePath) => isSubPath(normalized, writePath));
}

export function constraint_violation_reasons(
  runState: SandboxRunState,
  contract: AgentContract,
): string[] {
  const reasons: string[] = [];
  if (runState.tokens_used > contract.constraints.max_tokens) {
    reasons.push("token budget exceeded");
  }
  if (runState.duration_minutes > contract.constraints.max_duration_minutes) {
    reasons.push("duration limit exceeded");
  }
  if (runState.file_changes > contract.constraints.max_file_changes) {
    reasons.push("file change limit exceeded");
  }
  return reasons;
}

/**
 * Enforces token/time/file-change constraints for an active run.
 * [SPEC: Architecture v2.0 Â§13.2]
 */
export function enforce_constraints(runState: SandboxRunState, contract: AgentContract): boolean {
  return constraint_violation_reasons(runState, contract).length === 0;
}
