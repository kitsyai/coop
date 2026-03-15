import { spawnSync } from "node:child_process";
import path from "node:path";

import type { Run, RunStatus, RunStepResult, Task, TaskGraph } from "@kitsy/coop-core";

import type { AgentContract } from "../contracts/contract";
import { finalize_run, log_step, write_run, create_run } from "../logging/run-logger";
import {
  constraint_violation_reasons,
  enforce_constraints,
  validate_command,
  type SandboxRunState,
} from "../sandbox/sandbox";

export interface AgentResponse {
  summary: string;
  tokens_used?: number;
  file_changes?: number;
}

export interface AgentClient {
  generate(input: {
    task: Task;
    step: NonNullable<NonNullable<Task["execution"]>["runbook"]>[number];
    contract: AgentContract;
    prompt: string;
  }): Promise<AgentResponse>;
  review(input: {
    task: Task;
    step: NonNullable<NonNullable<Task["execution"]>["runbook"]>[number];
    contract: AgentContract;
    prompt: string;
  }): Promise<AgentResponse>;
}

export interface ExecuteTaskOptions {
  repo_root?: string;
  coop_dir?: string;
  step?: string;
  on_progress?: (message: string) => void;
  agent_client?: AgentClient;
}

export interface RunResult {
  status: RunStatus;
  run: Run;
  log_path: string;
}

function defaultAgentClient(): AgentClient {
  return {
    async generate(input) {
      const tokenEstimate = Math.max(1, Math.ceil(input.prompt.length / 4));
      return {
        summary: `Generated draft for '${input.step.step}'.`,
        tokens_used: tokenEstimate,
        file_changes: 0,
      };
    },
    async review(input) {
      const tokenEstimate = Math.max(1, Math.ceil(input.prompt.length / 6));
      return {
        summary: `AI review for '${input.step.step}' completed.`,
        tokens_used: tokenEstimate,
        file_changes: 0,
      };
    },
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function durationSeconds(startMs: number): number {
  return Math.max(0, Math.round((Date.now() - startMs) / 1000));
}

function countChangedFiles(repoRoot: string): number {
  const result = spawnSync("git", ["status", "--porcelain"], {
    cwd: repoRoot,
    encoding: "utf8",
    windowsHide: true,
  });
  if ((result.status ?? 1) !== 0) {
    return 0;
  }
  return (result.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}

function executeCommand(command: string, repoRoot: string): { ok: boolean; summary: string; exitCode: number } {
  const result = spawnSync(command, {
    cwd: repoRoot,
    shell: true,
    encoding: "utf8",
    windowsHide: true,
  });
  const stdout = (result.stdout ?? "").trim();
  const stderr = (result.stderr ?? "").trim();
  const exitCode = result.status ?? 1;
  const summary = [stdout, stderr].filter(Boolean).join("\n").trim();
  return {
    ok: exitCode === 0,
    summary: summary || `Command exited with code ${exitCode}.`,
    exitCode,
  };
}

function buildPrompt(task: Task, contract: AgentContract, stepId: string, description: string): string {
  const sections = [
    `Task: ${task.id}`,
    `Goal: ${contract.goal}`,
    `Step: ${stepId}`,
    description ? `Description: ${description}` : "",
    contract.context.acceptance_criteria.length > 0
      ? `Acceptance: ${contract.context.acceptance_criteria.join(" | ")}`
      : "",
    contract.context.paths.length > 0 ? `Context paths: ${contract.context.paths.join(", ")}` : "",
    contract.context.files.length > 0 ? `Context files: ${contract.context.files.join(", ")}` : "",
  ].filter(Boolean);
  return sections.join("\n");
}

/**
 * Executes a task runbook in a sandbox and writes an immutable run log.
 * [SPEC: Architecture v2.0 Â§12, Â§13.2]
 */
export async function execute_task(
  task: Task,
  contract: AgentContract,
  _graph: TaskGraph,
  options: ExecuteTaskOptions = {},
): Promise<RunResult> {
  const runbook = task.execution?.runbook ?? [];
  if (runbook.length === 0) {
    throw new Error(`Task '${task.id}' has no execution.runbook steps.`);
  }

  const selectedSteps = options.step
    ? runbook.filter((step) => step.step === options.step)
    : runbook;
  if (selectedSteps.length === 0) {
    throw new Error(`Step '${options.step}' not found in task '${task.id}'.`);
  }

  const repoRoot = options.repo_root ?? process.cwd();
  const coopDir = options.coop_dir ?? path.join(repoRoot, ".coop");
  const onProgress = options.on_progress ?? (() => {});
  const agent = options.agent_client ?? defaultAgentClient();
  const runState: SandboxRunState = {
    tokens_used: 0,
    duration_minutes: 0,
    file_changes: countChangedFiles(repoRoot),
  };

  let run = create_run(task, contract.executor);
  let finalStatus: RunStatus = "running";

  for (const step of selectedSteps) {
    const started = nowIso();
    const startMs = Date.now();
    onProgress(`Running step '${step.step}' (${step.action})...`);

    let stepStatus: RunStepResult["status"] = "completed";
    let outputSummary = "";
    let notes: string | undefined;
    let exitCode: number | undefined;
    let stepTokens = 0;

    if (step.action === "run" || step.action === "test") {
      if (!step.command) {
        throw new Error(`Step '${step.step}' requires a command for action '${step.action}'.`);
      }
      if (!validate_command(step.command, contract)) {
        stepStatus = "failed";
        outputSummary = `Command rejected by sandbox: ${step.command}`;
      } else {
        const command = executeCommand(step.command, repoRoot);
        stepStatus = command.ok ? "completed" : "failed";
        outputSummary = command.summary;
        exitCode = command.exitCode;
      }
    } else if (step.action === "generate") {
      const prompt = buildPrompt(task, contract, step.step, step.description ?? "");
      const response = await agent.generate({ task, step, contract, prompt });
      stepTokens = response.tokens_used ?? 0;
      runState.tokens_used += stepTokens;
      outputSummary = response.summary;
      runState.file_changes += response.file_changes ?? 0;
    } else if (step.action === "review") {
      if ((step.reviewer ?? "human") === "human") {
        stepStatus = "paused";
        notes = "Waiting for human reviewer.";
        outputSummary = notes;
      } else {
        const prompt = buildPrompt(task, contract, step.step, step.description ?? "Perform review");
        const response = await agent.review({ task, step, contract, prompt });
        stepTokens = response.tokens_used ?? 0;
        runState.tokens_used += stepTokens;
        outputSummary = response.summary;
      }
    } else {
      stepStatus = "failed";
      outputSummary = `Unsupported action '${step.action}'.`;
    }

    const duration = durationSeconds(startMs);
    runState.duration_minutes += duration / 60;
    runState.file_changes = Math.max(runState.file_changes, countChangedFiles(repoRoot));

    const stepResult: RunStepResult = {
      step: step.step,
      action: step.action,
      status: stepStatus,
      started,
      completed: nowIso(),
      duration_seconds: duration,
      output_summary: outputSummary,
      reviewer: step.reviewer,
      notes,
      exit_code: exitCode,
      tokens_used: stepTokens || undefined,
    };
    run = log_step(run, stepResult);
    run.resources_consumed.ai_tokens = runState.tokens_used;
    run.resources_consumed.compute_minutes = Number(runState.duration_minutes.toFixed(2));
    run.resources_consumed.file_changes = runState.file_changes;

    if (!enforce_constraints(runState, contract)) {
      finalStatus = "paused";
      const reasons = constraint_violation_reasons(runState, contract);
      run = log_step(run, {
        step: `${step.step}-constraint-check`,
        action: "constraint",
        status: "paused",
        started: nowIso(),
        completed: nowIso(),
        duration_seconds: 0,
        notes: reasons.join("; "),
        output_summary: reasons.join("; "),
      });
      break;
    }

    if (stepStatus === "failed") {
      finalStatus = "failed";
      break;
    }

    if (stepStatus === "paused") {
      finalStatus = "paused";
      break;
    }
  }

  if (finalStatus === "running") {
    finalStatus = "completed";
  }

  run = finalize_run(run, finalStatus);
  const logPath = write_run(run, coopDir);
  return {
    status: finalStatus,
    run,
    log_path: logPath,
  };
}
