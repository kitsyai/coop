import { post_json } from "./http";
import type { CompletionInput, CompletionResult, LlmProvider, ProviderConfig } from "./types";

type OllamaResponse = {
  message?: { content?: string };
  prompt_eval_count?: number;
  eval_count?: number;
};

export class OllamaProvider implements LlmProvider {
  readonly name = "ollama" as const;

  constructor(private readonly config: ProviderConfig) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const base = this.config.base_url ?? "http://localhost:11434";
    const json = await post_json<OllamaResponse>(`${base}/api/chat`, {
      body: {
        model: this.config.model,
        stream: false,
        options: {
          temperature: this.config.temperature,
          num_predict: this.config.max_output_tokens,
        },
        messages: [
          { role: "system", content: input.system },
          { role: "user", content: input.prompt },
        ],
      },
      timeout_ms: this.config.timeout_ms,
    });

    const text = json.message?.content?.trim();
    if (!text) {
      throw new Error("Ollama response did not include completion text.");
    }
    const tokens = (json.prompt_eval_count ?? 0) + (json.eval_count ?? 0);
    return {
      text,
      total_tokens: tokens > 0 ? tokens : undefined,
    };
  }
}
