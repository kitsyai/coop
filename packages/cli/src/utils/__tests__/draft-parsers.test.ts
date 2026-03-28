import { describe, expect, it } from "vitest";

import { parseIdeaDraftInputWithWarnings } from "../idea-drafts";
import {
  parseRefinementDraftInputWithWarnings,
  parseTaskDraftOrRefinementWithWarnings,
} from "../refinement-drafts";

describe("draft parser warnings", () => {
  it("keeps recognized idea draft fields and warns on unknown fields", () => {
    const parsed = parseIdeaDraftInputWithWarnings(
      [
        "title: Idea Alpha",
        "status: captured",
        "body: hello",
        "extra_field: ignored",
      ].join("\n"),
      "idea.yml",
    );

    expect(parsed.value.title).toBe("Idea Alpha");
    expect(parsed.value.status).toBe("captured");
    expect(parsed.warnings).toContain("idea.yml: ignored unknown idea draft field(s): extra_field");
  });

  it("keeps recognized task draft fields and warns on unknown fields", () => {
    const parsed = parseTaskDraftOrRefinementWithWarnings(
      [
        "title: Task Alpha",
        "track: mvp",
        "acceptance:",
        "  - keep this",
        "extra_field: ignored",
        "origin:",
        "  authority_refs:",
        "    - docs/spec.md",
        "  note: ignored",
      ].join("\n"),
      "task.yml",
    );

    expect(parsed.value.proposals[0]?.title).toBe("Task Alpha");
    expect(parsed.value.proposals[0]?.track).toBe("mvp");
    expect(parsed.warnings).toContain("task.yml: ignored unknown task draft field(s): extra_field");
    expect(parsed.warnings).toContain("task.yml: ignored unknown task draft origin field(s): note");
  });

  it("keeps recognized refinement draft fields and warns on unknown fields", () => {
    const parsed = parseRefinementDraftInputWithWarnings(
      [
        "kind: refinement_draft",
        "version: 1",
        "mode: task",
        "summary: hello",
        "generated_at: 2026-03-28T00:00:00.000Z",
        "unexpected_top: ignored",
        "source:",
        "  id: TASK-1",
        "  title: Task One",
        "  extra_source: ignored",
        "proposals:",
        "  - action: create",
        "    title: Child Task",
        "    priority: p1",
        "    extra_proposal: ignored",
      ].join("\n"),
      "draft.yml",
    );

    expect(parsed.value.proposals).toHaveLength(1);
    expect(parsed.warnings).toContain("draft.yml: ignored unknown refinement draft field(s): unexpected_top");
    expect(parsed.warnings).toContain("draft.yml: ignored unknown refinement draft source field(s): extra_source");
    expect(parsed.warnings).toContain("draft.yml: ignored unknown refinement draft proposal 1 field(s): extra_proposal");
  });
});
