import type { AiProviderName, ProviderConfig } from "./types";

type UnknownRecord = Record<string, unknown>;

const DEFAULT_MODELS: Record<Exclude<AiProviderName, "mock">, string> = {
  openai: "gpt-5-mini",
  anthropic: "claude-3-5-sonnet-latest",
  gemini: "gemini-2.0-flash",
  ollama: "llama3.2",
  codex_cli: "gpt-5-codex",
  claude_cli: "sonnet",
  gemini_cli: "gemini-2.5-pro",
};

const DEFAULT_COMMAND: Record<Extract<AiProviderName, "codex_cli" | "claude_cli" | "gemini_cli">, string> = {
  codex_cli: "codex",
  claude_cli: "claude",
  gemini_cli: "gemini",
};

const DEFAULT_KEY_ENV: Record<Extract<AiProviderName, "openai" | "anthropic" | "gemini">, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};

const DEFAULT_BASE_URL: Record<Extract<AiProviderName, "openai" | "anthropic" | "gemini" | "ollama">, string> = {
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
    normalized === "mock" ||
    normalized === "codex_cli" ||
    normalized === "claude_cli" ||
    normalized === "gemini_cli"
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

  if (provider === "codex_cli" || provider === "claude_cli" || provider === "gemini_cli") {
    const section = lookupProviderSection(ai, provider);
    const model = asString(section.model) ?? asString(ai.model) ?? DEFAULT_MODELS[provider];
    const timeout_ms = asFinite(section.timeout_ms) ?? asFinite(ai.timeout_ms) ?? 300_000;
    const command = asString(section.command) ?? DEFAULT_COMMAND[provider];
    const argsRaw = Array.isArray(section.args) ? section.args : Array.isArray(ai.args) ? ai.args : [];
    const args = argsRaw.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0);
    return {
      provider,
      model,
      command,
      args,
      temperature: 0.2,
      max_output_tokens: 4096,
      timeout_ms,
    };
  }

  const section = lookupProviderSection(ai, provider);
  const cloudProvider = provider as Extract<AiProviderName, "openai" | "anthropic" | "gemini" | "ollama">;
  const model = asString(section.model) ?? asString(ai.model) ?? DEFAULT_MODELS[cloudProvider];
  const base_url = asString(section.base_url) ?? asString(ai.base_url) ?? DEFAULT_BASE_URL[cloudProvider];
  const temperature = asFinite(section.temperature) ?? asFinite(ai.temperature) ?? 0.2;
  const max_output_tokens =
    asFinite(section.max_output_tokens) ?? asFinite(ai.max_output_tokens) ?? 1024;
  const timeout_ms = asFinite(section.timeout_ms) ?? asFinite(ai.timeout_ms) ?? 60_000;

  let api_key: string | undefined;
  if (provider !== "ollama") {
    const keyedProvider = provider as Extract<AiProviderName, "openai" | "anthropic" | "gemini">;
    const envName =
      asString(section.api_key_env) ??
      asString(ai.api_key_env) ??
      DEFAULT_KEY_ENV[keyedProvider];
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
