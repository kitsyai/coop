import { describe, expect, it } from "vitest";

import type { Task } from "../../models/task";
import { parseTaskContent } from "../../parser/task-parser";
import { validate, validateReferential, validateSemantic, validateStructural } from "../index";
import { VALID_TRANSITIONS, validate_transition, validateTransition } from "../transition";

function baseTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-101",
    title: "Implement task validator",
    type: "feature",
    status: "todo",
    created: "2026-03-06",
    updated: "2026-03-06",
    ...overrides,
  };
}

describe("12.1 structural validation", () => {
  it("accepts valid frontmatter delimiters and rejects malformed ones", () => {
    const valid = `---
id: PM-101
title: "Test"
type: feature
status: todo
created: 2026-03-06
updated: 2026-03-06
---
`;
    expect(() => parseTaskContent(valid, "ok.md")).not.toThrow();
    expect(() => parseTaskContent("id: PM-101\n", "bad.md")).toThrow(/missing frontmatter opening delimiter/i);
  });

  it("checks required Layer A fields positive and negative", () => {
    expect(validateStructural(baseTask())).toHaveLength(0);
    const missing = baseTask({ title: "" });
    expect(validateStructural(missing).some((issue) => issue.rule === "struct.required_layer_a")).toBe(true);
  });

  it("checks id matches filename positive and negative", () => {
    expect(validateStructural(baseTask(), { filePath: "PM-101.md" })).toHaveLength(0);
    const issues = validateStructural(baseTask(), { filePath: "PM-999.md" });
    expect(issues.some((issue) => issue.rule === "struct.id_matches_filename")).toBe(true);
  });

  it("checks id pattern positive and negative", () => {
    expect(validateStructural(baseTask({ id: "PM-101" })).find((issue) => issue.rule === "struct.id_pattern")).toBeUndefined();
    const invalid = baseTask({ id: "pm_101" });
    expect(validateStructural(invalid).some((issue) => issue.rule === "struct.id_pattern")).toBe(true);
  });

  it("checks type enum positive and negative", () => {
    expect(validateStructural(baseTask({ type: "bug" })).find((issue) => issue.rule === "struct.type_enum")).toBeUndefined();
    const invalid = baseTask({ type: "invalid-type" as unknown as Task["type"] });
    expect(validateStructural(invalid).some((issue) => issue.rule === "struct.type_enum")).toBe(true);
  });

  it("checks status enum positive and negative", () => {
    expect(validateStructural(baseTask({ status: "blocked" })).find((issue) => issue.rule === "struct.status_enum")).toBeUndefined();
    const invalid = baseTask({ status: "invalid-status" as unknown as Task["status"] });
    expect(validateStructural(invalid).some((issue) => issue.rule === "struct.status_enum")).toBe(true);
  });

  it("checks created/updated ISO date positive and negative", () => {
    expect(validateStructural(baseTask({ created: "2026-03-06", updated: "2026-03-06" })).length).toBe(0);
    const invalid = baseTask({ created: "2026/03/06", updated: "not-a-date" });
    const issues = validateStructural(invalid);
    expect(issues.some((issue) => issue.rule === "struct.created_iso_date")).toBe(true);
    expect(issues.some((issue) => issue.rule === "struct.updated_iso_date")).toBe(true);
  });

  it("checks aliases are valid and unique", () => {
    expect(validateStructural(baseTask({ aliases: ["PAY.UPI", "FOOD-RECEP.1"] })).length).toBe(0);
    expect(validateStructural(baseTask({ aliases: ["pay upi"] as unknown as string[] })).some((issue) => issue.rule === "struct.aliases_pattern")).toBe(true);
    expect(validateStructural(baseTask({ aliases: ["PAY.UPI", "PAY_UPI"] })).some((issue) => issue.rule === "struct.aliases_unique")).toBe(true);
  });

  it("does not error on unknown fields", () => {
    const withUnknown = {
      ...baseTask(),
      x_unknown: "preserve-me",
    } as Task;
    const issues = validateStructural(withUnknown);
    expect(issues.some((issue) => issue.field === "x_unknown")).toBe(false);
  });

  it("validates planning-grade acceptance/tests/origin fields", () => {
    const valid = baseTask({
      acceptance: ["Contract captured"],
      tests_required: ["Unit tests"],
      origin: {
        authority_refs: ["docs/webapp-mvp-plan.md#auth"],
        derived_refs: ["docs/refinements/auth.md#contract"],
        promoted_from: ["IDEA-101"],
        promoted_to: ["AUTH-102"],
        snapshot_sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      },
    });
    expect(validateStructural(valid)).toHaveLength(0);

    const invalid = baseTask({
      acceptance: ["", "Contract captured"],
      tests_required: "unit" as unknown as string[],
      origin: {
        authority_refs: ["docs/webapp-mvp-plan.md#auth"],
        snapshot_sha256: "not-a-sha",
      },
    });
    const issues = validateStructural(invalid);
    expect(issues.some((issue) => issue.rule === "struct.acceptance_string")).toBe(true);
    expect(issues.some((issue) => issue.rule === "struct.tests_required_array")).toBe(true);
    expect(issues.some((issue) => issue.rule === "struct.origin_snapshot_sha256")).toBe(true);
  });
});

describe("12.2 referential validation", () => {
  it("checks unique id positive and negative", () => {
    const task = baseTask();
    expect(
      validateReferential(task, { existingIds: new Set(["PM-101"]), currentTaskId: "PM-101" }).find(
        (issue) => issue.rule === "ref.id_unique",
      ),
    ).toBeUndefined();
    expect(
      validateReferential(task, { existingIds: new Set(["PM-101"]) }).some((issue) => issue.rule === "ref.id_unique"),
    ).toBe(true);
  });

  it("checks depends_on targets positive and negative", () => {
    const task = baseTask({ depends_on: ["PM-100"] });
    expect(
      validateReferential(task, { existingIds: new Set(["PM-101", "PM-100"]) }).find(
        (issue) => issue.rule === "ref.depends_on_exists",
      ),
    ).toBeUndefined();
    expect(
      validateReferential(task, { existingIds: new Set(["PM-101"]) }).some(
        (issue) => issue.rule === "ref.depends_on_exists",
      ),
    ).toBe(true);
  });

  it("checks no cycles positive and negative", () => {
    const task = baseTask({ depends_on: ["PM-100"] });
    expect(
      validateReferential(task, {
        existingIds: new Set(["PM-101", "PM-100"]),
        dependencyMap: new Map([
          ["PM-100", []],
          ["PM-101", ["PM-100"]],
        ]),
      }).find((issue) => issue.rule === "ref.no_cycles"),
    ).toBeUndefined();

    expect(
      validateReferential(task, {
        existingIds: new Set(["PM-101", "PM-100"]),
        dependencyMap: new Map([
          ["PM-100", ["PM-101"]],
          ["PM-101", ["PM-100"]],
        ]),
      }).some((issue) => issue.rule === "ref.no_cycles"),
    ).toBe(true);
  });

  it("checks track reference warning positive and negative", () => {
    const task = baseTask({ track: "backend" });
    expect(
      validateReferential(task, { tracks: new Set(["backend"]) }).find((issue) => issue.rule === "ref.track_exists"),
    ).toBeUndefined();
    expect(
      validateReferential(task, { tracks: new Set(["frontend"]) }).some((issue) => issue.rule === "ref.track_exists"),
    ).toBe(true);
  });

  it("checks delivery reference warning positive and negative", () => {
    const task = baseTask({ delivery: "DEL-01" });
    expect(
      validateReferential(task, { deliveries: new Set(["DEL-01"]) }).find(
        (issue) => issue.rule === "ref.delivery_exists",
      ),
    ).toBeUndefined();
    expect(
      validateReferential(task, { deliveries: new Set(["DEL-99"]) }).some(
        (issue) => issue.rule === "ref.delivery_exists",
      ),
    ).toBe(true);
  });

  it("checks assignee warning positive and negative", () => {
    const task = baseTask({ assignee: "prashant" });
    expect(
      validateReferential(task, { assignees: new Set(["prashant"]) }).find(
        (issue) => issue.rule === "ref.assignee_known",
      ),
    ).toBeUndefined();
    expect(
      validateReferential(task, { assignees: new Set(["neha"]) }).some(
        (issue) => issue.rule === "ref.assignee_known",
      ),
    ).toBe(true);
  });

  it("checks execution.agent warning positive and negative", () => {
    const task = baseTask({
      execution: {
        executor: "ai",
        agent: "claude-sonnet",
      },
    });
    expect(
      validateReferential(task, { agents: new Set(["claude-sonnet"]) }).find(
        (issue) => issue.rule === "ref.execution_agent_known",
      ),
    ).toBeUndefined();
    expect(
      validateReferential(task, { agents: new Set(["claude-opus"]) }).some(
        (issue) => issue.rule === "ref.execution_agent_known",
      ),
    ).toBe(true);
  });
});

describe("12.3 semantic validation", () => {
  it("checks estimate all-three-or-none positive and negative", () => {
    const valid = baseTask({
      estimate: { optimistic_hours: 2, expected_hours: 3, pessimistic_hours: 5 },
    });
    expect(validateSemantic(valid).find((issue) => issue.rule === "sem.estimate_all_three_or_none")).toBeUndefined();

    const invalid = baseTask({
      estimate: { expected_hours: 3 } as unknown as Task["estimate"],
    });
    expect(
      validateSemantic(invalid).some((issue) => issue.rule === "sem.estimate_all_three_or_none"),
    ).toBe(true);
  });

  it("checks estimate ordering positive and negative", () => {
    const valid = baseTask({
      estimate: { optimistic_hours: 1, expected_hours: 2, pessimistic_hours: 3 },
    });
    expect(validateSemantic(valid).find((issue) => issue.rule === "sem.estimate_order")).toBeUndefined();

    const invalid = baseTask({
      estimate: { optimistic_hours: 5, expected_hours: 3, pessimistic_hours: 4 },
    });
    expect(validateSemantic(invalid).some((issue) => issue.rule === "sem.estimate_order")).toBe(true);
  });

  it("checks non-negative resources positive and negative", () => {
    const valid = baseTask({ resources: { human_hours: 1, ai_tokens: 10, compute_gpu_hours: 0, cost_usd: 0 } });
    expect(validateSemantic(valid).find((issue) => issue.rule === "sem.resources_non_negative")).toBeUndefined();

    const invalid = baseTask({ resources: { human_hours: -1 } });
    expect(validateSemantic(invalid).some((issue) => issue.rule === "sem.resources_non_negative")).toBe(true);
  });

  it("checks done task with pending dependencies warning positive and negative", () => {
    const task = baseTask({ status: "done", depends_on: ["PM-100"] });
    expect(
      validateSemantic(task, { taskStatuses: new Map([["PM-100", "done"]]) }).find(
        (issue) => issue.rule === "sem.done_with_pending_dependencies",
      ),
    ).toBeUndefined();
    expect(
      validateSemantic(task, { taskStatuses: new Map([["PM-100", "in_progress"]]) }).some(
        (issue) => issue.rule === "sem.done_with_pending_dependencies",
      ),
    ).toBe(true);
  });

  it("checks in_progress WIP limit warning positive and negative", () => {
    const task = baseTask({ status: "in_progress", track: "backend" });
    expect(
      validateSemantic(task, { trackWip: { backend: { inProgress: 3, limit: 5 } } }).find(
        (issue) => issue.rule === "sem.track_wip_exceeded",
      ),
    ).toBeUndefined();
    expect(
      validateSemantic(task, { trackWip: { backend: { inProgress: 6, limit: 5 } } }).some(
        (issue) => issue.rule === "sem.track_wip_exceeded",
      ),
    ).toBe(true);
  });

  it("checks delivery scope mismatch warning positive and negative", () => {
    const task = baseTask({ delivery: "DEL-01" });
    expect(
      validateSemantic(task, { deliveryByTaskId: { "PM-101": "DEL-01" } }).find(
        (issue) => issue.rule === "sem.delivery_scope_mismatch",
      ),
    ).toBeUndefined();
    expect(
      validateSemantic(task, { deliveryByTaskId: { "PM-101": "DEL-02" } }).some(
        (issue) => issue.rule === "sem.delivery_scope_mismatch",
      ),
    ).toBe(true);
  });

  it("checks complexity unknown without linked spike warning positive and negative", () => {
    const task = baseTask({ complexity: "unknown" });
    expect(
      validateSemantic(task, { linkedSpikeTaskIds: new Set(["PM-101"]) }).find(
        (issue) => issue.rule === "sem.complexity_unknown_without_spike",
      ),
    ).toBeUndefined();
    expect(
      validateSemantic(task, { linkedSpikeTaskIds: new Set(["PM-999"]) }).some(
        (issue) => issue.rule === "sem.complexity_unknown_without_spike",
      ),
    ).toBe(true);
  });
});

describe("12.4 transition validation", () => {
  it("covers every valid and invalid status pair for transition table", () => {
    const statuses = Array.from(VALID_TRANSITIONS.keys());
    for (const from of statuses) {
      for (const to of statuses) {
        const expected = VALID_TRANSITIONS.get(from)?.has(to) ?? false;
        expect(validate_transition(from, to)).toBe(expected);
      }
    }
  });

  it("rejects invalid transitions and allows valid transitions", () => {
    const task = baseTask({ status: "todo" });
    expect(validateTransition(task, "in_progress")).toHaveLength(0);
    expect(validateTransition(task, "done").some((issue) => issue.rule === "transition.valid_path")).toBe(true);
  });

  it("enforces reviewer for approval-required in_review -> done", () => {
    const task = baseTask({
      status: "in_review",
      governance: {
        approval_required: true,
        reviewer: "neha",
      },
    });
    expect(validateTransition(task, "done", { actor: "neha" })).toHaveLength(0);
    expect(
      validateTransition(task, "done", { actor: "prashant" }).some(
        (issue) => issue.rule === "transition.approval_required_reviewer",
      ),
    ).toBe(true);
  });

  it("enforces dependencies done for blocked -> todo", () => {
    const task = baseTask({ status: "blocked", depends_on: ["PM-100"] });
    expect(validateTransition(task, "todo", { dependencyStatuses: { "PM-100": "done" } })).toHaveLength(0);
    expect(
      validateTransition(task, "todo", { dependencyStatuses: { "PM-100": "in_progress" } }).some(
        (issue) => issue.rule === "transition.blocked_to_todo_dependencies_done",
      ),
    ).toBe(true);
  });

  it("allows in_review -> blocked by default", () => {
    const task = baseTask({ status: "in_review" });
    expect(validateTransition(task, "blocked")).toHaveLength(0);
  });

  it("allows blocked -> in_progress by default", () => {
    const task = baseTask({ status: "blocked" });
    expect(validateTransition(task, "in_progress")).toHaveLength(0);
  });

  it("still rejects done -> in_progress by default", () => {
    const task = baseTask({ status: "done" });
    expect(
      validateTransition(task, "in_progress").some((issue) => issue.rule === "transition.valid_path"),
    ).toBe(true);
  });

  it("supports config-defined transition overrides", () => {
    const task = baseTask({ status: "todo" });
    expect(
      validateTransition(task, "done", {
        config: {
          version: 2,
          project: { name: "COOP", id: "coop" },
          workflow: {
            task_transitions: {
              todo: ["done"],
            },
          },
        },
      }),
    ).toHaveLength(0);
  });
});

describe("validator index", () => {
  it("combines structural, referential, and semantic validation", () => {
    const task = baseTask({
      id: "bad",
      status: "done",
      depends_on: ["PM-404"],
      resources: { human_hours: -2 },
    });
    const result = validate(task, {
      filePath: "PM-101.md",
      existingIds: new Set(["PM-101"]),
      taskStatuses: { "PM-404": "todo" },
    });
    expect(result.valid).toBe(false);
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.warnings.length).toBeGreaterThan(0);
  });
});
