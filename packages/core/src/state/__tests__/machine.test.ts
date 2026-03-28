import { describe, expect, it } from "vitest";

import { CoopEventEmitter } from "../../events";
import type { Task } from "../../models/task";
import { check_blocked, check_unblocked } from "../auto-transitions";
import { transition, VALID_TASK_TRANSITIONS, resolveTaskTransitions, validateResolvedTaskTransitions } from "../machine";

function task(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-101",
    title: "State machine test task",
    type: "feature",
    status: "todo",
    created: "2026-03-06",
    updated: "2026-03-06",
    ...overrides,
  };
}

describe("state transition()", () => {
  it("allows every valid transition", () => {
    for (const [from, targets] of VALID_TASK_TRANSITIONS.entries()) {
      for (const to of targets) {
        const result = transition(task({ status: from }), to, { now: "2026-03-10" });
        expect(result.success).toBe(true);
        expect(result.task.status).toBe(to);
        expect(result.task.updated).toBe("2026-03-10");
      }
    }
  });

  it("rejects every invalid transition with allowed states in message", () => {
    const statuses = Array.from(VALID_TASK_TRANSITIONS.keys());
    for (const from of statuses) {
      const allowed = VALID_TASK_TRANSITIONS.get(from) ?? new Set();
      for (const to of statuses) {
        if (allowed.has(to)) continue;
        const result = transition(task({ status: from }), to);
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/Invalid transition/);
        expect(result.error).toContain(`Allowed: ${Array.from(allowed).join(", ") || "none"}`);
      }
    }
  });

  it("enforces governance gate for in_review -> done", () => {
    const reviewTask = task({
      status: "in_review",
      governance: {
        approval_required: true,
        reviewer: "neha",
      },
    });

    const denied = transition(reviewTask, "done", { actor: "prashant" });
    expect(denied.success).toBe(false);
    expect(denied.error).toMatch(/Approval-required transition/);

    const allowed = transition(reviewTask, "done", { actor: "neha", now: "2026-03-11" });
    expect(allowed.success).toBe(true);
    expect(allowed.task.status).toBe("done");
    expect(allowed.task.updated).toBe("2026-03-11");
  });

  it("enforces blocked -> todo dependency resolution", () => {
    const blockedTask = task({
      status: "blocked",
      depends_on: ["PM-100", "PM-200"],
    });

    const denied = transition(blockedTask, "todo", {
      dependencyStatuses: {
        "PM-100": "done",
        "PM-200": "in_progress",
      },
    });
    expect(denied.success).toBe(false);
    expect(denied.error).toMatch(/requires all dependencies resolved/);

    const allowed = transition(blockedTask, "todo", {
      dependencyStatuses: {
        "PM-100": "done",
        "PM-200": "canceled",
      },
    });
    expect(allowed.success).toBe(true);
    expect(allowed.task.status).toBe("todo");
  });

  it("supports canceled -> todo reopen edge case", () => {
    const result = transition(task({ status: "canceled" }), "todo");
    expect(result.success).toBe(true);
    expect(result.task.status).toBe("todo");
  });

  it("allows in_review -> blocked by default", () => {
    const result = transition(task({ status: "in_review" }), "blocked");
    expect(result.success).toBe(true);
    expect(result.task.status).toBe("blocked");
  });

  it("allows blocked -> in_progress by default", () => {
    const result = transition(task({ status: "blocked" }), "in_progress");
    expect(result.success).toBe(true);
    expect(result.task.status).toBe("in_progress");
  });

  it("allows done -> blocked and done -> canceled by default", () => {
    const blocked = transition(task({ status: "done" }), "blocked");
    expect(blocked.success).toBe(true);
    expect(blocked.task.status).toBe("blocked");

    const canceled = transition(task({ status: "done" }), "canceled");
    expect(canceled.success).toBe(true);
    expect(canceled.task.status).toBe("canceled");
  });

  it("allows canceled -> blocked by default", () => {
    const result = transition(task({ status: "canceled" }), "blocked");
    expect(result.success).toBe(true);
    expect(result.task.status).toBe("blocked");
  });

  it("supports config-defined transition overrides", () => {
    const result = transition(task({ status: "todo" }), "done", {
      config: {
        version: 2,
        project: { name: "COOP", id: "coop" },
        workflow: {
          task_transitions: {
            todo: ["done"],
          },
        },
      },
    });
    expect(result.success).toBe(true);
    expect(result.task.status).toBe("done");
  });

  it("emits task.transitioned event on successful transition when emitter is provided", () => {
    const emitter = new CoopEventEmitter();
    const events: Array<{ from: string; to: string; taskId: string }> = [];
    emitter.on("task.transitioned", (event) => {
      events.push({
        from: event.payload.from,
        to: event.payload.to,
        taskId: event.payload.task_id,
      });
    });

    const result = transition(task({ id: "PM-201", status: "todo" }), "in_progress", {
      actor: "pkv",
      now: "2026-03-12",
      eventEmitter: emitter,
    });

    expect(result.success).toBe(true);
    expect(events).toEqual([
      {
        from: "todo",
        to: "in_progress",
        taskId: "PM-201",
      },
    ]);
  });

  it("flags dead-end workflow transition maps", () => {
    const transitions = resolveTaskTransitions({
      version: 2,
      project: { name: "COOP", id: "coop" },
      workflow: {
        task_transitions: {
          blocked: [],
        },
      },
    });
    expect(validateResolvedTaskTransitions(transitions)).toContain("Task status 'blocked' cannot have zero outbound transitions.");
  });
});

describe("auto-transitions", () => {
  it("check_blocked triggers for unresolved dependencies", () => {
    const result = check_blocked(
      task({ status: "todo", depends_on: ["PM-100"] }),
      { "PM-100": "in_progress" },
    );
    expect(result.should_transition).toBe(true);
    expect(result.target_status).toBe("blocked");
    expect(result.event?.type).toBe("task.transitioned");
    expect(result.event?.from).toBe("todo");
    expect(result.event?.to).toBe("blocked");
  });

  it("check_blocked does not trigger when deps are resolved", () => {
    const result = check_blocked(
      task({ status: "todo", depends_on: ["PM-100", "PM-200"] }),
      {
        "PM-100": "done",
        "PM-200": "canceled",
      },
    );
    expect(result.should_transition).toBe(false);
  });

  it("check_blocked ignores terminal/already blocked statuses", () => {
    expect(check_blocked(task({ status: "done", depends_on: ["PM-100"] }), { "PM-100": "todo" }).should_transition).toBe(
      false,
    );
    expect(
      check_blocked(task({ status: "canceled", depends_on: ["PM-100"] }), { "PM-100": "todo" }).should_transition,
    ).toBe(false);
    expect(
      check_blocked(task({ status: "blocked", depends_on: ["PM-100"] }), { "PM-100": "todo" }).should_transition,
    ).toBe(false);
  });

  it("check_unblocked triggers for blocked task when dependencies resolve", () => {
    const result = check_unblocked(
      task({ status: "blocked", depends_on: ["PM-100"] }),
      { "PM-100": "done" },
    );
    expect(result.should_transition).toBe(true);
    expect(result.target_status).toBe("todo");
    expect(result.event?.from).toBe("blocked");
    expect(result.event?.to).toBe("todo");
  });

  it("check_unblocked does not trigger when still unresolved or not blocked", () => {
    const unresolved = check_unblocked(
      task({ status: "blocked", depends_on: ["PM-100"] }),
      { "PM-100": "todo" },
    );
    expect(unresolved.should_transition).toBe(false);

    const notBlocked = check_unblocked(
      task({ status: "todo", depends_on: ["PM-100"] }),
      { "PM-100": "done" },
    );
    expect(notBlocked.should_transition).toBe(false);
  });

  it("handles blocked auto-detection for in_progress when dependency becomes unresolved", () => {
    const result = check_blocked(
      task({ status: "in_progress", depends_on: ["PM-100"] }),
      { "PM-100": "blocked" },
    );
    expect(result.should_transition).toBe(true);
    expect(result.target_status).toBe("blocked");
    expect(result.event?.from).toBe("in_progress");
  });
});
