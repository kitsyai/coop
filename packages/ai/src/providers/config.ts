import type { AiProviderName, ProviderConfig } from "./types";

type UnknownRecord = Record<string, unknown>;

const DEFAULT_MODELS: Record<Exclude<AiProviderName, "mock">, string> = {
  openai: "gpt-5-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.0-flash",
  ollama: "llama3.2",
};

const DEFAULT_KEY_ENV: Record<Exclude<AiProviderName, "mock" | "ollama">, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};

const DEFAULT_BASE_URL: Record<Exclude<AiProviderName, "mock">, string> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
  ollama: "http://localhost:11434",
};

function asRecord(value: unknown): UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  return value as UnknownRecord;
}

function asString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function asFinite(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return value;
}

function readProvider(value: unknown): AiProviderName {
  const normalized = asString(value)?.toLowerCase();
  if (
    normalized === "openai" ||
    normalized === "anthropic" ||
    normalized === "gemini" ||
    normalized === "ollama" ||
    normalized === "mock"
  ) {
    return normalized;
  }
  return "mock";
}

function lookupProviderSection(ai: UnknownRecord, provider: AiProviderName): UnknownRecord {
  return asRecord(ai[provider]);
}

/**
 * Resolves provider runtime settings from config and environment variables.
 * [SPEC: Architecture v2.0 Â§13]
 */
export function resolve_provider_config(config: unknown): ProviderConfig {
  const root = asRecord(config);
  const ai = asRecord(root.ai);
  const provider = readProvider(ai.provider);
  if (provider === "mock") {
    return {
      provider,
      model: "mock-local",
      temperature: 0.2,
      max_output_tokens: 1024,
      timeout_ms: 60_000,
    };
  }

  const section = lookupProviderSection(ai, provider);
  const model = asString(section.model) ?? asString(ai.model) ?? DEFAULT_MODELS[provider];
  const base_url = asString(section.base_url) ?? asString(ai.base_url) ?? DEFAULT_BASE_URL[provider];
  const temperature = asFinite(section.temperature) ?? asFinite(ai.temperature) ?? 0.2;
  const max_output_tokens =
    asFinite(section.max_output_tokens) ?? asFinite(ai.max_output_tokens) ?? 1024;
  const timeout_ms = asFinite(section.timeout_ms) ?? asFinite(ai.timeout_ms) ?? 60_000;

  let api_key: string | undefined;
  if (provider !== "ollama") {
    const envName =
      asString(section.api_key_env) ??
      asString(ai.api_key_env) ??
      DEFAULT_KEY_ENV[provider as Exclude<AiProviderName, "mock" | "ollama">];
    const envValue = envName ? asString(process.env[envName]) : null;
    api_key = asString(section.api_key) ?? asString(ai.api_key) ?? envValue ?? undefined;
    if (!api_key) {
      throw new Error(
        `Missing API key for provider '${provider}'. Set ${
          envName ?? "the configured api_key_env"
        } or ai.${provider}.api_key.`,
      );
    }
  }

  return {
    provider,
    model,
    base_url,
    api_key,
    temperature,
    max_output_tokens,
    timeout_ms,
  };
}
