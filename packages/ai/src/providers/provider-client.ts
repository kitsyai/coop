import type { AgentClient, AgentResponse } from "../executor/executor";
import type { DecomposedTaskDraft, IdeaDecomposerClient } from "../decomposition/decompose";
import type { IdeaRefinementInput, RefinementClient, TaskRefinementInput } from "../refinement/refine";
import { parseRefinementDraftResponse } from "../refinement/refine";
import { resolve_provider_config } from "./config";
import { CliAgentClient, type CliRuntimeOptions } from "./cli";
import { create_provider } from "./factory";

function parseJsonArray(text: string): unknown[] | null {
  const trimmed = text.trim();
  try {
    const direct = JSON.parse(trimmed);
    if (Array.isArray(direct)) return direct;
  } catch {
    // noop
  }

  const fence = trimmed.match(/```json\s*([\s\S]*?)```/i);
  if (fence?.[1]) {
    try {
      const parsed = JSON.parse(fence[1]);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // noop
    }
  }

  const start = trimmed.indexOf("[");
  const end = trimmed.lastIndexOf("]");
  if (start >= 0 && end > start) {
    const candidate = trimmed.slice(start, end + 1);
    try {
      const parsed = JSON.parse(candidate);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      // noop
    }
  }

  return null;
}

function toTaskDrafts(value: unknown[]): DecomposedTaskDraft[] {
  const out: DecomposedTaskDraft[] = [];
  for (const entry of value) {
    if (typeof entry !== "object" || entry === null || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const title = typeof record.title === "string" ? record.title.trim() : "";
    if (!title) continue;
    out.push({
      title,
      body: typeof record.body === "string" ? record.body : undefined,
      type:
        record.type === "feature" ||
        record.type === "bug" ||
        record.type === "chore" ||
        record.type === "spike"
          ? record.type
          : undefined,
      priority:
        record.priority === "p0" ||
        record.priority === "p1" ||
        record.priority === "p2" ||
        record.priority === "p3"
          ? record.priority
          : undefined,
      track: typeof record.track === "string" ? record.track : undefined,
    });
  }
  return out;
}

function refinementSystemPrompt(mode: "idea" | "task"): string {
  if (mode === "idea") {
    return "Return ONLY JSON object with keys summary and proposals. proposals must be an array of task proposals with action(create), title, type, priority, track, acceptance, tests_required, body.";
  }
  return "Return ONLY JSON object with keys summary and proposals. proposals must be an array with one update proposal containing action(update), target_id, title, type, status, track, priority, depends_on, acceptance, tests_required, authority_refs, derived_refs, body.";
}

function asAgentResponse(text: string, tokens?: number): AgentResponse {
  return {
    summary: text.trim(),
    tokens_used: tokens,
  };
}

/**
 * Creates an executor client backed by configured LLM provider(s).
 * [SPEC: Architecture v2.0 Â§13]
 */
export function create_provider_agent_client(config: unknown, runtime: CliRuntimeOptions = {}): AgentClient {
  const resolved = resolve_provider_config(config);
  if (resolved.provider === "codex_cli" || resolved.provider === "claude_cli" || resolved.provider === "gemini_cli") {
    return new CliAgentClient(resolved, runtime);
  }
  const provider = create_provider(config);
  return {
    async generate(input) {
      const result = await provider.complete({
        system:
          "You are an implementation agent. Return a concise execution summary for the requested step.",
        prompt: input.prompt,
      });
      return asAgentResponse(result.text, result.total_tokens);
    },
    async review(input) {
      const result = await provider.complete({
        system:
          "You are a code-review agent. Return concise review findings, risks, and verdict.",
        prompt: input.prompt,
      });
      return asAgentResponse(result.text, result.total_tokens);
    },
  };
}

/**
 * Creates an idea decomposition client backed by configured LLM provider(s).
 * [SPEC: Architecture v2.0 Â§Phase 4]
 */
export function create_provider_idea_decomposer(config: unknown): IdeaDecomposerClient {
  const provider = create_provider(config);
  return {
    async decompose(prompt) {
      const result = await provider.complete({
        system:
          "Return ONLY JSON array. Each item must include title, type, priority, body, track.",
        prompt,
      });
      const parsed = parseJsonArray(result.text);
      if (!parsed) {
        return [];
      }
      return toTaskDrafts(parsed);
    },
  };
}

export function create_provider_refinement_client(config: unknown): RefinementClient {
  const provider = create_provider(config);
  return {
    async refineIdea(prompt: string, input: IdeaRefinementInput) {
      const result = await provider.complete({
        system: refinementSystemPrompt("idea"),
        prompt,
      });
      return parseRefinementDraftResponse(result.text, "idea", input.idea_id, input.title);
    },
    async refineTask(prompt: string, input: TaskRefinementInput) {
      const result = await provider.complete({
        system: refinementSystemPrompt("task"),
        prompt,
      });
      return parseRefinementDraftResponse(result.text, "task", input.task.id, input.task.title);
    },
  };
}
