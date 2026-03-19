export interface IdeaDecompositionInput {
  idea_id: string;
  title: string;
  body: string;
}

export interface DecomposedTaskDraft {
  title: string;
  body?: string;
  type?: "feature" | "bug" | "chore" | "spike";
  priority?: "p0" | "p1" | "p2" | "p3";
  track?: string;
  acceptance_criteria?: string[];
  tests_required?: string[];
}

export interface IdeaDecomposerClient {
  decompose(
    prompt: string,
    input: IdeaDecompositionInput,
  ): Promise<DecomposedTaskDraft[]>;
}

function nonEmptyLines(input: string): string[] {
  return input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function extractBulletIdeas(body: string): string[] {
  const lines = nonEmptyLines(body);
  return lines
    .filter((line) => /^[-*]\s+/.test(line))
    .map((line) => line.replace(/^[-*]\s+/, "").trim())
    .filter(Boolean)
    .slice(0, 5);
}

function sentenceCase(value: string): string {
  if (value.length === 0) return value;
  return `${value[0]?.toUpperCase() ?? ""}${value.slice(1)}`;
}

function defaultDecomposition(input: IdeaDecompositionInput): DecomposedTaskDraft[] {
  const bullets = extractBulletIdeas(input.body);
  if (bullets.length > 0) {
    return bullets.slice(0, 3).map((bullet, index) => ({
      title: sentenceCase(bullet),
      body: `Derived from idea ${input.idea_id}: ${input.title}`,
      type: index === 0 ? "spike" : "feature",
      priority: index === 0 ? "p1" : "p2",
      track: "unassigned",
    }));
  }

  return [
    {
      title: `Define scope and acceptance for ${input.title}`,
      body: `Derived from idea ${input.idea_id}. Capture constraints and success criteria.`,
      type: "spike",
      priority: "p1",
      track: "unassigned",
    },
    {
      title: `Implement ${input.title}`,
      body: `Derived from idea ${input.idea_id}. Build the primary functionality.`,
      type: "feature",
      priority: "p1",
      track: "unassigned",
    },
    {
      title: `Validate and rollout ${input.title}`,
      body: `Derived from idea ${input.idea_id}. Add tests and release checklist.`,
      type: "chore",
      priority: "p2",
      track: "unassigned",
    },
  ];
}

/**
 * Builds a decomposition prompt used for idea-to-task expansion.
 * [SPEC: Architecture v2.0 Â§Phase 4]
 */
export function build_decomposition_prompt(input: IdeaDecompositionInput): string {
  return [
    "You are a planning agent for COOP.",
    "Decompose the idea into 2-5 implementation tasks.",
    "Each task needs: title, type(feature|bug|chore|spike), priority(p0-p3), body, acceptance_criteria, and tests_required.",
    `Idea ID: ${input.idea_id}`,
    `Title: ${input.title}`,
    "Body:",
    input.body || "(empty)",
  ].join("\n");
}

/**
 * Decomposes an idea into task drafts using a provided AI client or a deterministic fallback.
 * [SPEC: Architecture v2.0 Â§Phase 4]
 */
export async function decompose_idea_to_tasks(
  input: IdeaDecompositionInput,
  client?: IdeaDecomposerClient,
): Promise<DecomposedTaskDraft[]> {
  const prompt = build_decomposition_prompt(input);
  if (!client) {
    return defaultDecomposition(input);
  }
  const drafts = await client.decompose(prompt, input);
  if (!Array.isArray(drafts) || drafts.length === 0) {
    return defaultDecomposition(input);
  }
  return drafts;
}
