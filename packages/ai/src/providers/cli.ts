import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import type { Task } from "@kitsy/coop-core";
import type { AgentContract } from "../contracts/contract";
import type { AgentClient, AgentResponse } from "../executor/executor";
import type { CompletionInput, CompletionResult, LlmProvider, ProviderConfig } from "./types";

type CliProviderName = Extract<ProviderConfig["provider"], "codex_cli" | "claude_cli" | "gemini_cli">;

export interface CliRunnerInvocation {
  command: string;
  args: string[];
  cwd: string;
  input?: string;
  timeout_ms: number;
}

export interface CliRunnerResult {
  status: number | null;
  stdout: string;
  stderr: string;
  error?: Error;
}

export type CliRunner = (invocation: CliRunnerInvocation) => CliRunnerResult;

export interface CliRuntimeOptions {
  cwd?: string;
  runner?: CliRunner;
}

function defaultRunner(invocation: CliRunnerInvocation): CliRunnerResult {
  const result = spawnSync(invocation.command, invocation.args, {
    cwd: invocation.cwd,
    encoding: "utf8",
    input: invocation.input,
    timeout: invocation.timeout_ms,
    windowsHide: true,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: result.error,
  };
}

function asText(result: CliRunnerResult): string {
  return [result.stdout, result.stderr]
    .map((value) => value.trim())
    .filter(Boolean)
    .join("\n")
    .trim();
}

function requireSuccess(provider: string, result: CliRunnerResult): void {
  if ((result.status ?? 1) === 0 && !result.error) {
    return;
  }
  const details = asText(result) || result.error?.message || "unknown error";
  throw new Error(`${provider} execution failed: ${details}`);
}

function tempOutputFile(prefix: string): string {
  return path.join(os.tmpdir(), `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}.txt`);
}

function combinedPrompt(input: CompletionInput): string {
  return [input.system.trim(), input.prompt.trim()].filter(Boolean).join("\n\n");
}

function completionInvocation(config: ProviderConfig, input: CompletionInput, cwd: string): CliRunnerInvocation {
  if (config.provider === "codex_cli") {
    const outputFile = tempOutputFile("coop-codex-complete");
    return {
      command: config.command ?? "codex",
      args: [
        "exec",
        "-C",
        cwd,
        "--skip-git-repo-check",
        "--sandbox",
        "read-only",
        ...(config.model ? ["--model", config.model] : []),
        "--output-last-message",
        outputFile,
        ...(config.args ?? []),
        "-",
      ],
      cwd,
      input: combinedPrompt(input),
      timeout_ms: config.timeout_ms,
    };
  }
  if (config.provider === "claude_cli") {
    return {
      command: config.command ?? "claude",
      args: [
        "-p",
        combinedPrompt(input),
        "--output-format",
        "text",
        "--permission-mode",
        "plan",
        ...(config.model ? ["--model", config.model] : []),
        ...(config.args ?? []),
      ],
      cwd,
      timeout_ms: config.timeout_ms,
    };
  }
  return {
    command: config.command ?? "gemini",
    args: [
      "-p",
      combinedPrompt(input),
      "--output-format",
      "text",
      "--approval-mode",
      "plan",
      ...(config.model ? ["--model", config.model] : []),
      ...(config.args ?? []),
    ],
    cwd,
    timeout_ms: config.timeout_ms,
  };
}

function readCodexOutput(invocation: CliRunnerInvocation): string | null {
  const index = invocation.args.indexOf("--output-last-message");
  const outputFile = index >= 0 ? invocation.args[index + 1] : undefined;
  if (!outputFile) return null;
  if (!fs.existsSync(outputFile)) return null;
  try {
    return fs.readFileSync(outputFile, "utf8").trim();
  } finally {
    fs.rmSync(outputFile, { force: true });
  }
}

export class CliCompletionProvider implements LlmProvider {
  readonly name: CliProviderName;
  private readonly config: ProviderConfig;
  private readonly cwd: string;
  private readonly runner: CliRunner;

  constructor(config: ProviderConfig, options: CliRuntimeOptions = {}) {
    this.name = config.provider as CliProviderName;
    this.config = config;
    this.cwd = path.resolve(options.cwd ?? process.cwd());
    this.runner = options.runner ?? defaultRunner;
  }

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const invocation = completionInvocation(this.config, input, this.cwd);
    const result = this.runner(invocation);
    requireSuccess(this.name, result);
    const codexOutput = this.config.provider === "codex_cli" ? readCodexOutput(invocation) : null;
    return {
      text: codexOutput || result.stdout.trim() || result.stderr.trim(),
    };
  }
}

function buildExecutionPrompt(
  task: Task,
  contract: AgentContract,
  step: NonNullable<NonNullable<Task["execution"]>["runbook"]>[number],
  prompt: string,
  mode: "execute" | "review",
): string {
  const sections = [
    mode === "execute"
      ? "You are executing a COOP task inside the repo. Make the necessary file changes, run allowed commands when needed, and finish with a concise summary."
      : "You are reviewing a COOP task inside the repo. Inspect the current workspace and return concise review findings only.",
    `Task: ${task.id} - ${task.title}`,
    `Goal: ${contract.goal}`,
    `Step: ${step.step} (${step.action})`,
    contract.context.acceptance_criteria.length > 0 ? `Acceptance: ${contract.context.acceptance_criteria.join(" | ")}` : "",
    contract.context.tests_required.length > 0 ? `Tests Required: ${contract.context.tests_required.join(" | ")}` : "",
    contract.context.authority_refs.length > 0 ? `Authority Refs: ${contract.context.authority_refs.join(" | ")}` : "",
    contract.context.derived_refs.length > 0 ? `Derived Refs: ${contract.context.derived_refs.join(" | ")}` : "",
    contract.permissions.read_paths.length > 0 ? `Allowed Read Paths: ${contract.permissions.read_paths.join(", ")}` : "",
    contract.permissions.write_paths.length > 0 ? `Allowed Write Paths: ${contract.permissions.write_paths.join(", ")}` : "",
    contract.permissions.allowed_commands.length > 0 ? `Allowed Commands: ${contract.permissions.allowed_commands.join(", ")}` : "",
    contract.permissions.forbidden_commands.length > 0 ? `Forbidden Commands: ${contract.permissions.forbidden_commands.join(", ")}` : "",
    prompt,
  ].filter(Boolean);
  return sections.join("\n\n");
}

function countGitChanges(repoRoot: string, runner: CliRunner, timeoutMs: number): number {
  const result = runner({
    command: "git",
    args: ["status", "--porcelain"],
    cwd: repoRoot,
    timeout_ms: timeoutMs,
  });
  if ((result.status ?? 1) !== 0) return 0;
  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean).length;
}

function executionInvocation(
  config: ProviderConfig,
  prompt: string,
  repoRoot: string,
  mode: "execute" | "review",
): CliRunnerInvocation {
  if (config.provider === "codex_cli") {
    const outputFile = tempOutputFile("coop-codex-run");
    return {
      command: config.command ?? "codex",
      args: [
        "exec",
        "-C",
        repoRoot,
        "--skip-git-repo-check",
        "--sandbox",
        mode === "execute" ? "workspace-write" : "read-only",
        ...(mode === "execute" ? ["--full-auto"] : []),
        ...(config.model ? ["--model", config.model] : []),
        "--output-last-message",
        outputFile,
        ...(config.args ?? []),
        "-",
      ],
      cwd: repoRoot,
      input: prompt,
      timeout_ms: config.timeout_ms,
    };
  }
  if (config.provider === "claude_cli") {
    return {
      command: config.command ?? "claude",
      args: [
        "-p",
        prompt,
        "--output-format",
        "text",
        "--permission-mode",
        mode === "execute" ? "bypassPermissions" : "plan",
        ...(config.model ? ["--model", config.model] : []),
        ...(config.args ?? []),
      ],
      cwd: repoRoot,
      timeout_ms: config.timeout_ms,
    };
  }
  return {
    command: config.command ?? "gemini",
    args: [
      "-p",
      prompt,
      "--output-format",
      "text",
      "--approval-mode",
      mode === "execute" ? "yolo" : "plan",
      ...(config.model ? ["--model", config.model] : []),
      ...(config.args ?? []),
    ],
    cwd: repoRoot,
    timeout_ms: config.timeout_ms,
  };
}

export class CliAgentClient implements AgentClient {
  private readonly config: ProviderConfig;
  private readonly repoRoot: string;
  private readonly runner: CliRunner;

  constructor(config: ProviderConfig, options: CliRuntimeOptions = {}) {
    this.config = config;
    this.repoRoot = path.resolve(options.cwd ?? process.cwd());
    this.runner = options.runner ?? defaultRunner;
  }

  async generate(input: {
    task: Task;
    step: NonNullable<NonNullable<Task["execution"]>["runbook"]>[number];
    contract: AgentContract;
    prompt: string;
  }): Promise<AgentResponse> {
    const before = countGitChanges(this.repoRoot, this.runner, this.config.timeout_ms);
    const prompt = buildExecutionPrompt(input.task, input.contract, input.step, input.prompt, "execute");
    const invocation = executionInvocation(this.config, prompt, this.repoRoot, "execute");
    const result = this.runner(invocation);
    requireSuccess(this.config.provider, result);
    const after = countGitChanges(this.repoRoot, this.runner, this.config.timeout_ms);
    const codexOutput = this.config.provider === "codex_cli" ? readCodexOutput(invocation) : null;
    return {
      summary: codexOutput || result.stdout.trim() || result.stderr.trim() || `Completed ${input.step.step}.`,
      file_changes: Math.max(0, after - before),
    };
  }

  async review(input: {
    task: Task;
    step: NonNullable<NonNullable<Task["execution"]>["runbook"]>[number];
    contract: AgentContract;
    prompt: string;
  }): Promise<AgentResponse> {
    const prompt = buildExecutionPrompt(input.task, input.contract, input.step, input.prompt, "review");
    const invocation = executionInvocation(this.config, prompt, this.repoRoot, "review");
    const result = this.runner(invocation);
    requireSuccess(this.config.provider, result);
    const codexOutput = this.config.provider === "codex_cli" ? readCodexOutput(invocation) : null;
    return {
      summary: codexOutput || result.stdout.trim() || result.stderr.trim() || `Reviewed ${input.step.step}.`,
      file_changes: 0,
    };
  }
}
