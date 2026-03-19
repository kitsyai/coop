import { describe, expect, expectTypeOf, it } from "vitest";

import {
  ArtifactType,
  DeliveryStatus,
  ExecutorType,
  IdeaStatus,
  RiskLevel,
  RunbookAction,
  TaskComplexity,
  TaskDeterminism,
  TaskPriority,
  TaskStatus,
  TaskType,
} from "../enums";
import type { Task, TaskCore } from "../task";

describe("task models", () => {
  it("accepts a minimal Layer A task as TaskCore", () => {
    const task: TaskCore = {
      id: "PM-101",
      title: "Implement wishlist storage",
      type: TaskType.feature,
      status: TaskStatus.todo,
      created: "2026-03-06",
      updated: "2026-03-06",
    };

    expect(task.id).toBe("PM-101");
    expect(task.status).toBe(TaskStatus.todo);
    expectTypeOf(task).toMatchTypeOf<TaskCore>();
  });

  it("accepts a full five-layer task as Task", () => {
    const task: Task = {
      id: "PM-101",
      title: "Implement wishlist storage",
      type: TaskType.feature,
      status: TaskStatus.todo,
      created: "2026-03-06",
      updated: "2026-03-06",
      priority: TaskPriority.p1,
      track: "backend",
      assignee: null,
      depends_on: ["PM-100"],
      tags: ["storage", "api", "v1"],
      delivery: "MVP",
      acceptance: ["Wishlist items persist per user", "Storage supports item ordering"],
      tests_required: ["Repository tests for storage operations", "Migration smoke test"],
      origin: {
        authority_refs: ["docs/webapp-mvp-plan.md#phase-a"],
        derived_refs: ["docs/derived/wishlist-planning.md#storage"],
        promoted_from: ["IDEA-101"],
        promoted_to: ["PM-102"],
        snapshot_sha256: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
      },
      complexity: TaskComplexity.small,
      determinism: TaskDeterminism.high,
      estimate: {
        optimistic_hours: 4,
        expected_hours: 6,
        pessimistic_hours: 12,
      },
      resources: {
        human_hours: 6,
        ai_tokens: 20000,
        compute_gpu_hours: 0,
        cost_usd: 50,
      },
      execution: {
        executor: ExecutorType.ai,
        agent: "claude-sonnet",
        context: {
          paths: ["apps/travel/src/wishlist"],
          files: ["docs/api-spec.md"],
          tasks: ["PM-100"],
        },
        runbook: [
          {
            step: "scaffold",
            action: RunbookAction.generate,
            description: "Create wishlist storage module",
            output: "apps/travel/src/wishlist",
          },
        ],
        permissions: {
          read_paths: ["apps/travel/"],
          write_paths: ["apps/travel/src/wishlist/"],
          allowed_commands: ["pnpm test"],
          forbidden_commands: ["rm -rf"],
        },
        constraints: {
          max_tokens: 50000,
          max_duration_minutes: 30,
          max_file_changes: 20,
          require_tests: true,
        },
      },
      artifacts: {
        produces: [
          {
            type: ArtifactType.pr,
            target: "main",
          },
        ],
      },
      governance: {
        owner: "prashant",
        reviewer: "neha",
        approval_required: false,
        compliance_tags: ["soc2"],
      },
      risk: {
        level: RiskLevel.medium,
        probability: 0.35,
        impact_hours: 8,
        mitigation: "Implement retry strategy",
      },
      metrics: {
        target_cycle_time_days: 3,
      },
      enterprise: {
        ticket: "SEC-1002",
      },
    };

    expect(task.execution?.executor).toBe(ExecutorType.ai);
    expect(task.artifacts?.produces?.[0]?.type).toBe(ArtifactType.pr);
    expect(task.risk?.level).toBe(RiskLevel.medium);
    expect(task.acceptance?.[0]).toBe("Wishlist items persist per user");
    expect(task.origin?.authority_refs?.[0]).toBe("docs/webapp-mvp-plan.md#phase-a");
    expectTypeOf(task).toMatchTypeOf<Task>();
  });
});

describe("enum constants", () => {
  it("contains expected task-level enums", () => {
    expect(Object.values(TaskType)).toEqual(["feature", "bug", "chore", "spike", "epic"]);
    expect(Object.values(TaskStatus)).toEqual(["todo", "blocked", "in_progress", "in_review", "done", "canceled"]);
    expect(Object.values(TaskPriority)).toEqual(["p0", "p1", "p2", "p3"]);
    expect(Object.values(TaskComplexity)).toEqual(["trivial", "small", "medium", "large", "unknown"]);
    expect(Object.values(TaskDeterminism)).toEqual(["high", "medium", "low", "experimental"]);
  });

  it("contains expected cross-model enums", () => {
    expect(Object.values(IdeaStatus)).toEqual(["captured", "exploring", "promoted", "parked", "rejected"]);
    expect(Object.values(DeliveryStatus)).toEqual(["planning", "committed", "in_progress", "delivered", "canceled"]);
    expect(Object.values(ExecutorType)).toEqual(["human", "ai", "ci", "hybrid"]);
    expect(Object.values(RunbookAction)).toEqual(["generate", "run", "review", "test", "deploy"]);
    expect(Object.values(ArtifactType)).toEqual(["pr", "migration", "deployment", "document", "config"]);
    expect(Object.values(RiskLevel)).toEqual(["low", "medium", "high", "critical"]);
  });
});
