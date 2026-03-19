import { describe, expect, it } from "vitest";

import { resolve_provider_config } from "../config";
import { create_provider } from "../factory";
import { create_provider_agent_client, create_provider_idea_decomposer, create_provider_refinement_client } from "../provider-client";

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
});
