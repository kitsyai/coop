export type AiProviderName = "mock" | "openai" | "anthropic" | "gemini" | "ollama";

export interface ProviderConfig {
  provider: AiProviderName;
  model: string;
  base_url?: string;
  api_key?: string;
  temperature: number;
  max_output_tokens: number;
  timeout_ms: number;
}

export interface CompletionInput {
  system: string;
  prompt: string;
}

export interface CompletionResult {
  text: string;
  total_tokens?: number;
}

export interface LlmProvider {
  readonly name: AiProviderName;
  complete(input: CompletionInput): Promise<CompletionResult>;
}
