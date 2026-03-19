import type { Task, TaskGraph } from "@kitsy/coop-core";

import type { AgentContract } from "./contract";

const DEFAULT_FORBIDDEN_COMMANDS = ["rm -rf", "git push", "deploy"];
const DEFAULT_OUTPUT_REQUIREMENTS = [
  "All changes on a feature branch",
  "PR description with acceptance criteria mapping",
  "Test coverage report",
];

type UnknownConfig = Record<string, unknown>;

function asRecord(value: unknown): UnknownConfig {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  return value as UnknownConfig;
}

function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out = value
    .filter((entry): entry is string => typeof entry === "string")
    .map((entry) => entry.trim())
    .filter(Boolean);
  return out;
}

function asBoolean(value: unknown, fallback: boolean): boolean {
  if (typeof value === "boolean") return value;
  return fallback;
}

function asFiniteNumber(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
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

function dedupe(values: string[]): string[] {
  return Array.from(new Set(values));
}

function taskAcceptance(task: Task): string[] {
  const maybe = asRecord(task).acceptance;
  return asStringArray(maybe) ?? [];
}

function taskTestsRequired(task: Task): string[] {
  const maybe = asRecord(task).tests_required;
  return asStringArray(maybe) ?? [];
}

function taskOriginRefs(task: Task): { authority_refs: string[]; derived_refs: string[] } {
  const origin = asRecord(asRecord(task).origin);
  return {
    authority_refs: asStringArray(origin.authority_refs) ?? [],
    derived_refs: asStringArray(origin.derived_refs) ?? [],
  };
}

function collectRelatedArtifacts(task: Task, graph: TaskGraph): AgentContract["context"]["related_task_artifacts"] {
  const context = asRecord(task.execution?.context ?? {});
  const relatedTaskIds = dedupe(asStringArray(context.tasks) ?? []);

  const artifacts: AgentContract["context"]["related_task_artifacts"] = [];
  for (const taskId of relatedTaskIds) {
    const related = graph.nodes.get(taskId);
    if (!related) continue;
    const produces = related.artifacts?.produces ?? [];
    artifacts.push({
      task_id: related.id,
      artifacts: produces.map((artifact) => ({
        type: artifact.type,
        target: artifact.target,
        path: artifact.path,
      })),
    });
  }
  return artifacts;
}

function computeGoal(task: Task): string {
  const acceptance = taskAcceptance(task);
  if (acceptance.length === 0) {
    return task.title.trim();
  }
  return `${task.title.trim()}. Acceptance criteria: ${acceptance.join("; ")}`;
}

function readAiConfig(config: unknown): {
  default_executor: string;
  token_budget_per_task: number;
  permissions: UnknownConfig;
  constraints: UnknownConfig;
} {
  const root = asRecord(config);
  const ai = asRecord(root.ai);
  const permissions = asRecord(ai.permissions);
  const constraints = asRecord(ai.constraints);
  const default_executor =
    typeof ai.default_executor === "string" && ai.default_executor.trim().length > 0
      ? ai.default_executor.trim()
      : "claude-sonnet";
  const token_budget_per_task = asFiniteNumber(ai.token_budget_per_task) ?? 50_000;
  return {
    default_executor,
    token_budget_per_task,
    permissions,
    constraints,
  };
}

function validateContract(contract: AgentContract): void {
  if (contract.constraints.max_tokens <= 0) {
    throw new Error("Invalid contract: constraints.max_tokens must be positive.");
  }

  for (const writePath of contract.permissions.write_paths) {
    const allowed = contract.permissions.read_paths.some((readPath) =>
      isSubPath(writePath, readPath),
    );
    if (!allowed) {
      throw new Error(
        `Invalid contract: write path '${writePath}' is outside declared read paths.`,
      );
    }
  }
}

/**
 * Builds a sandboxed AI agent contract from a task and repo graph context.
 * [SPEC: Architecture v2.0 Â§13.1, Task Schema v2.0 Â§8]
 */
export function build_contract(task: Task, graph: TaskGraph, config: unknown): AgentContract {
  const ai = readAiConfig(config);
  const execution = task.execution;
  const executionContext = asRecord(execution?.context ?? {});

  const defaultReadPaths = asStringArray(ai.permissions.read_paths) ?? ["."];
  const defaultWritePaths = asStringArray(ai.permissions.write_paths) ?? defaultReadPaths;
  const defaultAllowedCommands = asStringArray(ai.permissions.allowed_commands) ?? [];
  const defaultForbiddenCommands =
    asStringArray(ai.permissions.forbidden_commands) ?? DEFAULT_FORBIDDEN_COMMANDS;

  const read_paths = dedupe(
    (execution?.permissions?.read_paths ?? defaultReadPaths).map((entry) => normalizePath(entry)),
  );
  const write_paths = dedupe(
    (execution?.permissions?.write_paths ?? defaultWritePaths).map((entry) => normalizePath(entry)),
  );
  const forbidden_commands = dedupe(
    (execution?.permissions?.forbidden_commands ?? defaultForbiddenCommands).map((entry) =>
      entry.trim(),
    ),
  );
  const candidate_allowed = dedupe(
    (execution?.permissions?.allowed_commands ?? defaultAllowedCommands).map((entry) =>
      entry.trim(),
    ),
  );
  const allowed_commands = candidate_allowed.filter(
    (allowed) =>
      !forbidden_commands.some((forbidden) => commandMatchesRule(allowed, forbidden)),
  );

  const constraintsConfig = ai.constraints;
  const max_tokens =
    execution?.constraints?.max_tokens ??
    asFiniteNumber(constraintsConfig.max_tokens) ??
    ai.token_budget_per_task;
  const max_duration_minutes =
    execution?.constraints?.max_duration_minutes ??
    asFiniteNumber(constraintsConfig.max_duration_minutes) ??
    30;
  const max_file_changes =
    execution?.constraints?.max_file_changes ??
    asFiniteNumber(constraintsConfig.max_file_changes) ??
    20;
  const require_tests = asBoolean(
    execution?.constraints?.require_tests ?? constraintsConfig.require_tests,
    true,
  );

  const taskContextPaths = asStringArray(executionContext.paths) ?? [];
  const taskContextFiles = asStringArray(executionContext.files) ?? [];
  const taskContextTasks = asStringArray(executionContext.tasks) ?? [];
  const acceptance_criteria = taskAcceptance(task);
  const tests_required = taskTestsRequired(task);
  const origin_refs = taskOriginRefs(task);
  const related_task_artifacts = collectRelatedArtifacts(task, graph);
  const output_requirements = [
    ...DEFAULT_OUTPUT_REQUIREMENTS,
    ...(tests_required.length > 0 ? tests_required.map((entry) => `Required test: ${entry}`) : []),
    ...(task.artifacts?.produces ?? []).map((artifact) => {
      if (artifact.path) {
        return `Produce ${artifact.type} artifact at ${artifact.path}`;
      }
      if (artifact.target) {
        return `Produce ${artifact.type} artifact targeting ${artifact.target}`;
      }
      return `Produce ${artifact.type} artifact`;
    }),
  ];

  const contract: AgentContract = {
    task_id: task.id,
    goal: computeGoal(task),
    executor: execution?.agent ?? ai.default_executor,
    permissions: {
      read_paths,
      write_paths,
      allowed_commands,
      forbidden_commands,
    },
    constraints: {
      max_tokens,
      max_duration_minutes,
      max_file_changes,
      require_tests,
    },
    context: {
      paths: taskContextPaths,
      files: taskContextFiles,
      tasks: taskContextTasks,
      acceptance_criteria,
      tests_required,
      authority_refs: origin_refs.authority_refs,
      derived_refs: origin_refs.derived_refs,
      related_task_artifacts,
    },
    output_requirements,
  };

  validateContract(contract);
  return contract;
}
