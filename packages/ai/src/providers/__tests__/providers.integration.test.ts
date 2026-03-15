import { afterEach, describe, expect, it, vi } from "vitest";

import { AnthropicProvider } from "../anthropic";
import { GeminiProvider } from "../gemini";
import { OllamaProvider } from "../ollama";
import { OpenAiProvider } from "../openai";
import type { ProviderConfig } from "../types";

type CapturedRequest = {
  url: string;
  init: RequestInit;
};

const originalFetch = globalThis.fetch;

function config(provider: ProviderConfig["provider"], overrides: Partial<ProviderConfig> = {}): ProviderConfig {
  return {
    provider,
    model: "test-model",
    base_url: "https://provider.example.com",
    api_key: "test-key",
    temperature: 0.1,
    max_output_tokens: 256,
    timeout_ms: 5_000,
    ...overrides,
  };
}

function jsonBody(init: RequestInit): Record<string, unknown> {
  const raw = init.body;
  if (typeof raw !== "string") return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function mockFetchWithJson(payload: Record<string, unknown>, capture: CapturedRequest[]): void {
  const fn = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    capture.push({
      url: typeof input === "string" ? input : input.toString(),
      init: init ?? {},
    });
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
  globalThis.fetch = fn as unknown as typeof fetch;
}

afterEach(() => {
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

describe("provider integration payload mapping", () => {
  it("maps OpenAI chat completion request/response shape", async () => {
    const calls: CapturedRequest[] = [];
    mockFetchWithJson(
      {
        choices: [{ message: { content: "openai-text" } }],
        usage: { total_tokens: 42 },
      },
      calls,
    );

    const provider = new OpenAiProvider(config("openai"));
    const result = await provider.complete({ system: "sys", prompt: "hello" });

    expect(result.text).toBe("openai-text");
    expect(result.total_tokens).toBe(42);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/chat/completions");
    expect(calls[0]?.init.headers).toMatchObject({ authorization: "Bearer test-key" });
    const body = jsonBody(calls[0]?.init ?? {});
    expect(body.model).toBe("test-model");
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "hello" },
    ]);
  });

  it("maps Anthropic messages request/response shape", async () => {
    const calls: CapturedRequest[] = [];
    mockFetchWithJson(
      {
        content: [{ type: "text", text: "anthropic-text" }],
        usage: { input_tokens: 10, output_tokens: 15 },
      },
      calls,
    );

    const provider = new AnthropicProvider(config("anthropic"));
    const result = await provider.complete({ system: "review-system", prompt: "review prompt" });

    expect(result.text).toBe("anthropic-text");
    expect(result.total_tokens).toBe(25);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/messages");
    expect(calls[0]?.init.headers).toMatchObject({
      "x-api-key": "test-key",
      "anthropic-version": "2023-06-01",
    });
    const body = jsonBody(calls[0]?.init ?? {});
    expect(body.system).toBe("review-system");
    expect(body.messages).toEqual([{ role: "user", content: "review prompt" }]);
  });

  it("maps Gemini generateContent request/response shape", async () => {
    const calls: CapturedRequest[] = [];
    mockFetchWithJson(
      {
        candidates: [{ content: { parts: [{ text: "gemini-text" }] } }],
        usageMetadata: { totalTokenCount: 99 },
      },
      calls,
    );

    const provider = new GeminiProvider(config("gemini", { base_url: "https://gemini.example.com/v1beta" }));
    const result = await provider.complete({ system: "planner", prompt: "decompose this" });

    expect(result.text).toBe("gemini-text");
    expect(result.total_tokens).toBe(99);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/models/test-model:generateContent?key=test-key");
    const body = jsonBody(calls[0]?.init ?? {});
    expect(body.systemInstruction).toEqual({ parts: [{ text: "planner" }] });
    expect(body.contents).toEqual([{ role: "user", parts: [{ text: "decompose this" }] }]);
  });

  it("maps Ollama chat request/response shape", async () => {
    const calls: CapturedRequest[] = [];
    mockFetchWithJson(
      {
        message: { content: "ollama-text" },
        prompt_eval_count: 7,
        eval_count: 8,
      },
      calls,
    );

    const provider = new OllamaProvider(config("ollama", { api_key: undefined, base_url: "http://localhost:11434" }));
    const result = await provider.complete({ system: "sys", prompt: "run" });

    expect(result.text).toBe("ollama-text");
    expect(result.total_tokens).toBe(15);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.url).toContain("/api/chat");
    const body = jsonBody(calls[0]?.init ?? {});
    expect(body.stream).toBe(false);
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "run" },
    ]);
  });
});
