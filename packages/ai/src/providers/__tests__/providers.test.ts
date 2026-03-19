import fs from "node:fs";

import { describe, expect, it } from "vitest";

import { resolve_provider_config } from "../config";
import { create_provider } from "../factory";
import { CliAgentClient, CliCompletionProvider, create_provider_agent_client, create_provider_idea_decomposer, create_provider_refinement_client, type CliRunnerInvocation, type CliRunnerResult } from "../index";

function fakeRunner(handler: (invocation: CliRunnerInvocation) => CliRunnerResult) {
  return handler;
}

describe("provider config", () => {
  it("defaults to mock provider when not configured", () => {
    const resolved = resolve_provider_config({});
    expect(resolved.provider).toBe("mock");
    expect(resolved.model).toBe("mock-local");
  });

  it("requires API key for cloud providers", () => {
    const previous = process.env.OPENAI_API_KEY;
    try {
      delete process.env.OPENAI_API_KEY;
      expect(() =>
        resolve_provider_config({
          ai: {
            provider: "openai",
          },
        }),
      ).toThrow(/Missing API key/i);
    } finally {
      process.env.OPENAI_API_KEY = previous;
    }
  });

  it("reads API key from env for openai provider", () => {
    const previous = process.env.OPENAI_API_KEY;
    try {
      process.env.OPENAI_API_KEY = "test-key";
      const resolved = resolve_provider_config({
        ai: {
          provider: "openai",
          model: "gpt-5-mini",
        },
      });
      expect(resolved.provider).toBe("openai");
      expect(resolved.api_key).toBe("test-key");
    } finally {
      process.env.OPENAI_API_KEY = previous;
    }
  });

  it("resolves cli-backed providers without API keys", () => {
    const resolved = resolve_provider_config({
      ai: {
        provider: "codex_cli",
        model: "gpt-5-codex",
        codex_cli: {
          command: "codex",
          args: ["--profile", "test"],
        },
      },
    });
    expect(resolved.provider).toBe("codex_cli");
    expect(resolved.command).toBe("codex");
    expect(resolved.args).toEqual(["--profile", "test"]);
  });
});

describe("provider adapters", () => {
  it("creates a mock provider and mock-backed clients", async () => {
    const provider = create_provider({ ai: { provider: "mock" } });
    const completed = await provider.complete({
      system: "sys",
      prompt: "hello",
    });
    expect(completed.text).toContain("MOCK_RESPONSE");

    const agent = create_provider_agent_client({ ai: { provider: "mock" } });
    const generated = await agent.generate({
      task: {
        id: "PM-1",
        title: "Task",
        type: "feature",
        status: "todo",
        created: "2026-03-10",
        updated: "2026-03-10",
      },
      step: { step: "generate", action: "generate" },
      contract: {
        task_id: "PM-1",
        goal: "Goal",
        executor: "mock",
        permissions: { read_paths: ["."], write_paths: ["."], allowed_commands: [], forbidden_commands: [] },
        constraints: { max_tokens: 10, max_duration_minutes: 1, max_file_changes: 1, require_tests: false },
        context: {
          paths: [],
          files: [],
          tasks: [],
          acceptance_criteria: [],
          tests_required: [],
          authority_refs: [],
          derived_refs: [],
          related_task_artifacts: [],
        },
        output_requirements: [],
      },
      prompt: "build it",
    });
    expect(generated.summary).toContain("MOCK_RESPONSE");

    const decomposer = create_provider_idea_decomposer({ ai: { provider: "mock" } });
    const drafts = await decomposer.decompose("prompt", {
      idea_id: "IDEA-1",
      title: "Title",
      body: "Body",
    });
    expect(Array.isArray(drafts)).toBe(true);

    const refinement = create_provider_refinement_client({ ai: { provider: "mock" } });
    const refinedTask = await refinement.refineTask("prompt", {
      task: {
        id: "PM-1",
        title: "Task",
        type: "feature",
        status: "todo",
        created: "2026-03-10",
        updated: "2026-03-10",
      },
      body: "## Objective\nTask",
    });
    expect(refinedTask).toBeNull();
  });

  it("uses cli-backed completion providers for planning flows", async () => {
    const invocations: CliRunnerInvocation[] = [];
    const provider = new CliCompletionProvider(
      {
        provider: "claude_cli",
        model: "sonnet",
        command: "claude",
        args: [],
        temperature: 0.2,
        max_output_tokens: 4096,
        timeout_ms: 10_000,
      },
      {
        cwd: "C:/repo",
        runner: fakeRunner((invocation) => {
          invocations.push(invocation);
          return {
            status: 0,
            stdout: '{"summary":"ok","proposals":[]}',
            stderr: "",
          };
        }),
      },
    );

    const result = await provider.complete({
      system: "SYSTEM",
      prompt: "PROMPT",
    });

    expect(result.text).toContain('"summary":"ok"');
    expect(invocations[0]?.command).toBe("claude");
    expect(invocations[0]?.args).toContain("--permission-mode");
    expect(invocations[0]?.args).toContain("plan");
  });

  it("uses cli-backed agent clients for repo execution", async () => {
    const invocations: CliRunnerInvocation[] = [];
    const agent = new CliAgentClient(
      {
        provider: "gemini_cli",
        model: "gemini-2.5-pro",
        command: "gemini",
        args: [],
        temperature: 0.2,
        max_output_tokens: 4096,
        timeout_ms: 10_000,
      },
      {
        cwd: "C:/repo",
        runner: fakeRunner((invocation) => {
          invocations.push(invocation);
          if (invocation.command === "git") {
            return { status: 0, stdout: "", stderr: "" };
          }
          return {
            status: 0,
            stdout: "agent-complete",
            stderr: "",
          };
        }),
      },
    );

    const generated = await agent.generate({
      task: {
        id: "PM-2",
        title: "Task",
        type: "feature",
        status: "todo",
        created: "2026-03-10",
        updated: "2026-03-10",
      },
      step: { step: "generate", action: "generate" },
      contract: {
        task_id: "PM-2",
        goal: "Goal",
        executor: "gemini-cli",
        permissions: { read_paths: ["."], write_paths: ["."], allowed_commands: [], forbidden_commands: [] },
        constraints: { max_tokens: 10, max_duration_minutes: 1, max_file_changes: 1, require_tests: false },
        context: {
          paths: [],
          files: [],
          tasks: [],
          acceptance_criteria: ["Criterion"],
          tests_required: ["Test"],
          authority_refs: ["docs/spec.md#task"],
          derived_refs: [],
          related_task_artifacts: [],
        },
        output_requirements: [],
      },
      prompt: "implement",
    });

    expect(generated.summary).toBe("agent-complete");
    const geminiInvocation = invocations.find((entry) => entry.command === "gemini");
    expect(geminiInvocation?.args).toContain("--approval-mode");
    expect(geminiInvocation?.args).toContain("yolo");
  });

  it("creates cli-backed agent clients through config selector", async () => {
    const invocations: CliRunnerInvocation[] = [];
    const agent = create_provider_agent_client(
      {
        ai: {
          provider: "codex_cli",
          model: "gpt-5-codex",
        },
      },
      {
        cwd: "C:/repo",
        runner: fakeRunner((invocation) => {
          invocations.push(invocation);
          if (invocation.command === "git") {
            return { status: 0, stdout: "", stderr: "" };
          }
          const outputPathIndex = invocation.args.indexOf("--output-last-message");
          if (outputPathIndex >= 0 && invocation.args[outputPathIndex + 1]) {
            fs.writeFileSync(invocation.args[outputPathIndex + 1], "codex-output", "utf8");
          }
          return { status: 0, stdout: "", stderr: "" };
        }),
      },
    );

    const reviewed = await agent.review({
      task: {
        id: "PM-3",
        title: "Review task",
        type: "feature",
        status: "in_review",
        created: "2026-03-10",
        updated: "2026-03-10",
      },
      step: { step: "review", action: "review", reviewer: "ai" },
      contract: {
        task_id: "PM-3",
        goal: "Goal",
        executor: "codex",
        permissions: { read_paths: ["."], write_paths: ["."], allowed_commands: [], forbidden_commands: [] },
        constraints: { max_tokens: 10, max_duration_minutes: 1, max_file_changes: 1, require_tests: false },
        context: {
          paths: [],
          files: [],
          tasks: [],
          acceptance_criteria: [],
          tests_required: [],
          authority_refs: [],
          derived_refs: [],
          related_task_artifacts: [],
        },
        output_requirements: [],
      },
      prompt: "review",
    });

    expect(reviewed.summary).toBe("codex-output");
    const codexInvocation = invocations.find((entry) => entry.command === "codex");
    expect(codexInvocation?.args).toContain("exec");
    expect(codexInvocation?.args).toContain("--sandbox");
  });
});
