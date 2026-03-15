import { post_json } from "./http";
import type { CompletionInput, CompletionResult, LlmProvider, ProviderConfig } from "./types";

type GeminiResponse = {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string }>;
    };
  }>;
  usageMetadata?: {
    totalTokenCount?: number;
  };
};

export class GeminiProvider implements LlmProvider {
  readonly name = "gemini" as const;

  constructor(private readonly config: ProviderConfig) {}

  async complete(input: CompletionInput): Promise<CompletionResult> {
    const base = this.config.base_url ?? "https://generativelanguage.googleapis.com/v1beta";
    const key = this.config.api_key ?? "";
    const model = encodeURIComponent(this.config.model);
    const json = await post_json<GeminiResponse>(`${base}/models/${model}:generateContent?key=${key}`, {
      body: {
        systemInstruction: {
          parts: [{ text: input.system }],
        },
        generationConfig: {
          temperature: this.config.temperature,
          maxOutputTokens: this.config.max_output_tokens,
        },
        contents: [
          {
            role: "user",
            parts: [{ text: input.prompt }],
          },
        ],
      },
      timeout_ms: this.config.timeout_ms,
    });

    const text = (json.candidates?.[0]?.content?.parts ?? [])
      .map((part) => part.text?.trim() ?? "")
      .filter(Boolean)
      .join("\n")
      .trim();
    if (!text) {
      throw new Error("Gemini response did not include completion text.");
    }
    return {
      text,
      total_tokens: json.usageMetadata?.totalTokenCount,
    };
  }
}
