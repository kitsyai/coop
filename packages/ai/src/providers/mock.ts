import type { CompletionInput, CompletionResult, LlmProvider } from "./types";

export class MockProvider implements LlmProvider {
  readonly name = "mock" as const;

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const preview = input.prompt.trim().split(/\r?\n/).slice(0, 3).join(" ").slice(0, 120);
    const text = `MOCK_RESPONSE: ${preview}`;
    return {
      text,
      total_tokens: Math.max(1, Math.ceil((input.system.length + input.prompt.length) / 4)),
    };
  }
}
