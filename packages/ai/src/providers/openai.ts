import { post_json } from "./http";
import type { CompletionInput, CompletionResult, LlmProvider, ProviderConfig } from "./types";

type OpenAiResponse = {
  choices?: Array<{ message?: { content?: string } }>;
  usage?: { total_tokens?: number };
};

export class OpenAiProvider implements LlmProvider {
  readonly name = "openai" as const;

  constructor(private readonly config: ProviderConfig) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const base = this.config.base_url ?? "https://api.openai.com/v1";
    const json = await post_json<OpenAiResponse>(`${base}/chat/completions`, {
      headers: {
        authorization: `Bearer ${this.config.api_key ?? ""}`,
      },
      body: {
        model: this.config.model,
        temperature: this.config.temperature,
        max_tokens: this.config.max_output_tokens,
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.prompt },
        ],
      },
      timeout_ms: this.config.timeout_ms,
    });

    const text = json.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw new Error("OpenAI response did not include completion text.");
    }
    return {
      text,
      total_tokens: json.usage?.total_tokens,
    };
  }
}
