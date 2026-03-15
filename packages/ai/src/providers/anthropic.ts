import { post_json } from "./http";
import type { CompletionInput, CompletionResult, LlmProvider, ProviderConfig } from "./types";

type AnthropicResponse = {
  content?: Array<{ type?: string; text?: string }>;
  usage?: { input_tokens?: number; output_tokens?: number };
};

export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic" as const;

  constructor(private readonly config: ProviderConfig) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const base = this.config.base_url ?? "https://api.anthropic.com/v1";
    const json = await post_json<AnthropicResponse>(`${base}/messages`, {
      headers: {
        "x-api-key": this.config.api_key ?? "",
        "anthropic-version": "2023-06-01",
      },
      body: {
        model: this.config.model,
        max_tokens: this.config.max_output_tokens,
        temperature: this.config.temperature,
        system: input.system,
        messages: [{ role: "user", content: input.prompt }],
      },
      timeout_ms: this.config.timeout_ms,
    });

    const text = (json.content ?? [])
      .filter((part) => part.type === "text" && typeof part.text === "string")
      .map((part) => part.text?.trim() ?? "")
      .filter(Boolean)
      .join("\n")
      .trim();
    if (!text) {
      throw new Error("Anthropic response did not include completion text.");
    }
    const tokens = (json.usage?.input_tokens ?? 0) + (json.usage?.output_tokens ?? 0);
    return {
      text,
      total_tokens: tokens > 0 ? tokens : undefined,
    };
  }
}
