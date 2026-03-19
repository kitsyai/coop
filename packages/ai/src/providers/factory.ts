import { resolve_provider_config } from "./config";
import { AnthropicProvider } from "./anthropic";
import { CliCompletionProvider } from "./cli";
import { GeminiProvider } from "./gemini";
import { MockProvider } from "./mock";
import { OllamaProvider } from "./ollama";
import { OpenAiProvider } from "./openai";
import type { LlmProvider } from "./types";

/**
 * Creates an LLM provider instance from COOP config.
 * [SPEC: Architecture v2.0 Â§13]
 */
export function create_provider(config: unknown): LlmProvider {
  const resolved = resolve_provider_config(config);
  switch (resolved.provider) {
    case "openai":
      return new OpenAiProvider(resolved);
    case "anthropic":
      return new AnthropicProvider(resolved);
    case "gemini":
      return new GeminiProvider(resolved);
    case "ollama":
      return new OllamaProvider(resolved);
    case "codex_cli":
    case "claude_cli":
    case "gemini_cli":
      return new CliCompletionProvider(resolved);
    case "mock":
    default:
      return new MockProvider();
  }
}
