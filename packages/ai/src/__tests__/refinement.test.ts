import { describe, expect, it } from "vitest";
import type { Task } from "@kitsy/coop-core";

import {
  buildIdeaRefinementPrompt,
  buildTaskRefinementPrompt,
  parseRefinementDraftResponse,
  refine_idea_to_draft,
  refine_task_to_draft,
} from "../refinement";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-101",
    title: "Implement auth contract",
    type: "feature",
    status: "todo",
    created: "2026-03-19",
    updated: "2026-03-19",
    ...overrides,
  };
}

describe("refinement prompts", () => {
  it("builds idea refinement prompt with supplemental context", () => {
    const prompt = buildIdeaRefinementPrompt({
      idea_id: "IDEA-1",
      title: "Subscription page",
      body: "- Add landing\n- Add submit flow",
      supplemental_context: "MVP only",
    });
    expect(prompt).toContain("Idea ID: IDEA-1");
    expect(prompt).toContain("Supplemental Context:");
  });

  it("builds task refinement prompt with authority context", () => {
    const prompt = buildTaskRefinementPrompt({
      task: task(),
      body: "## Objective\nDo it",
      authority_context: [{ ref: "docs/mvp.md#auth", content: "Auth contract details" }],
    });
    expect(prompt).toContain("Task ID: PM-101");
    expect(prompt).toContain("Authority Context:");
    expect(prompt).toContain("docs/mvp.md#auth");
  });
});

describe("refinement fallback and parsing", () => {
  it("creates deterministic idea fallback proposals", async () => {
    const draft = await refine_idea_to_draft({
      idea_id: "IDEA-1",
      title: "Subscription page",
      body: "- Add landing\n- Add submit flow",
    });
    expect(draft.mode).toBe("idea");
    expect(draft.proposals.length).toBeGreaterThan(0);
    expect(draft.proposals[0]?.action).toBe("create");
  });

  it("creates deterministic task fallback proposal", async () => {
    const draft = await refine_task_to_draft({
      task: task({
        acceptance: ["Auth contract is documented"],
        origin: { authority_refs: ["docs/mvp.md#auth"] },
      }),
      body: "## Objective\nRefine this task",
    });
    expect(draft.mode).toBe("task");
    expect(draft.proposals).toHaveLength(1);
    expect(draft.proposals[0]?.action).toBe("update");
    expect(draft.proposals[0]?.acceptance).toEqual(["Auth contract is documented"]);
  });

  it("parses provider JSON into a normalized draft", () => {
    const draft = parseRefinementDraftResponse(
      JSON.stringify({
        summary: "Refined idea",
        proposals: [
          {
            action: "create",
            title: "Define auth contract",
            type: "spike",
            priority: "p1",
            track: "mvp",
            acceptance: ["Contract documented"],
            tests_required: ["Planning review"],
            body: "## Objective\nDefine it",
          },
        ],
      }),
      "idea",
      "IDEA-1",
      "Subscription page",
    );
    expect(draft?.summary).toBe("Refined idea");
    expect(draft?.proposals[0]?.tests_required).toEqual(["Planning review"]);
  });
});
