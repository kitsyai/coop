import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";
import type { Task, TaskGraph } from "@kitsy/coop-core";

import { build_contract } from "../contracts/contract-builder";
import { execute_task } from "../executor/executor";
import { create_run } from "../logging/run-logger";
import { select_agent } from "../routing/router";
import {
  enforce_constraints,
  validate_command,
  validate_file_access,
} from "../sandbox/sandbox";

function baseTask(overrides: Partial<Task> = {}): Task {
  return {
    id: "PM-101",
    title: "Implement wishlist storage",
    type: "feature",
    status: "todo",
    created: "2026-03-06",
    updated: "2026-03-06",
    ...overrides,
  };
}

function emptyGraph(tasks: Task[]): TaskGraph {
  return {
    nodes: new Map(tasks.map((task) => [task.id, task])),
    forward: new Map(),
    reverse: new Map(),
    topological_order: tasks.map((task) => task.id),
    tracks: new Map(),
    resources: new Map(),
    deliveries: new Map(),
  };
}

describe("Phase 4.1 contract builder", () => {
  it("builds full contract from Layer D task", () => {
    const related = baseTask({
      id: "PM-100",
      title: "Existing dependency",
      artifacts: {
        produces: [{ type: "migration", path: "packages/db/migrations/" }],
      },
    });
    const task = {
      ...baseTask({
        execution: {
          executor: "ai",
          agent: "claude-sonnet",
          context: {
            paths: ["apps/travel/src/wishlist"],
            files: ["docs/api-spec.md"],
            tasks: ["PM-100"],
          },
          permissions: {
            read_paths: ["apps/travel", "packages/db"],
            write_paths: ["apps/travel/src/wishlist", "packages/db/migrations"],
            allowed_commands: ["pnpm test", "pnpm db:migrate"],
            forbidden_commands: ["rm -rf", "git push"],
          },
          constraints: {
            max_tokens: 50000,
            max_duration_minutes: 30,
            max_file_changes: 20,
            require_tests: true,
          },
        },
      }),
      acceptance: [
        "Wishlist items can be added",
        "Wishlist persists across sessions",
      ],
      tests_required: ["Repository tests", "Migration smoke test"],
      origin: {
        authority_refs: ["docs/webapp-mvp-plan.md#phase-a"],
        derived_refs: ["docs/refinements/wishlist.md#storage"],
      },
    } as Task;

    const contract = build_contract(task, emptyGraph([task, related]), {
      ai: {
        default_executor: "claude-sonnet",
      },
    });

    expect(contract.task_id).toBe(task.id);
    expect(contract.goal).toContain(task.title);
    expect(contract.goal).toContain("Wishlist items can be added");
    expect(contract.permissions.read_paths).toEqual(["apps/travel", "packages/db"]);
    expect(contract.constraints.max_tokens).toBe(50000);
    expect(contract.context.tests_required).toEqual(["Repository tests", "Migration smoke test"]);
    expect(contract.context.authority_refs).toEqual(["docs/webapp-mvp-plan.md#phase-a"]);
    expect(contract.context.derived_refs).toEqual(["docs/refinements/wishlist.md#storage"]);
    expect(contract.output_requirements).toContain("Required test: Repository tests");
    expect(contract.context.related_task_artifacts).toEqual([
      {
        task_id: "PM-100",
        artifacts: [{ type: "migration", path: "packages/db/migrations/", target: undefined }],
      },
    ]);
  });

  it("uses config defaults when execution block is missing", () => {
    const task = baseTask();
    const contract = build_contract(task, emptyGraph([task]), {
      ai: {
        default_executor: "claude-sonnet",
        token_budget_per_task: 12345,
        permissions: {
          read_paths: ["src"],
          write_paths: ["src/generated"],
          allowed_commands: ["pnpm test"],
          forbidden_commands: ["rm -rf"],
        },
        constraints: {
          max_duration_minutes: 40,
          max_file_changes: 10,
          require_tests: false,
        },
      },
    });

    expect(contract.executor).toBe("claude-sonnet");
    expect(contract.permissions.read_paths).toEqual(["src"]);
    expect(contract.permissions.write_paths).toEqual(["src/generated"]);
    expect(contract.constraints.max_tokens).toBe(12345);
    expect(contract.constraints.max_duration_minutes).toBe(40);
    expect(contract.constraints.max_file_changes).toBe(10);
    expect(contract.constraints.require_tests).toBe(false);
  });

  it("forbidden commands override allowed commands", () => {
    const task = baseTask({
      execution: {
        executor: "ai",
        permissions: {
          read_paths: ["."],
          write_paths: ["."],
          allowed_commands: ["pnpm test", "rm -rf ./tmp"],
          forbidden_commands: ["rm -rf"],
        },
      },
    });

    const contract = build_contract(task, emptyGraph([task]), {});
    expect(contract.permissions.allowed_commands).toEqual(["pnpm test"]);
  });

  it("rejects write paths outside read paths", () => {
    const task = baseTask({
      execution: {
        executor: "ai",
        permissions: {
          read_paths: ["apps/api"],
          write_paths: ["packages/db"],
        },
      },
    });

    expect(() => build_contract(task, emptyGraph([task]), {})).toThrow(
      /outside declared read paths/i,
    );
  });
});

describe("Phase 4.2 routing and sandbox", () => {
  it("routes complex tasks to opus and simple tasks to sonnet", () => {
    const complex = baseTask({ complexity: "large" });
    const simple = baseTask({ complexity: "small" });
    const config = {
      ai: {
        default_executor: "claude-sonnet",
        routing: {
          complex_agent: "claude-opus",
        },
      },
    };

    expect(select_agent(complex, config)).toBe("claude-opus");
    expect(select_agent(simple, config)).toBe("claude-sonnet");
  });

  it("rejects forbidden commands and out-of-sandbox file access", () => {
    const task = baseTask({
      execution: {
        executor: "ai",
        permissions: {
          read_paths: ["apps/travel"],
          write_paths: ["apps/travel/src"],
          allowed_commands: ["pnpm test"],
          forbidden_commands: ["rm -rf"],
        },
      },
    });
    const contract = build_contract(task, emptyGraph([task]), {});

    expect(validate_command("rm -rf .", contract)).toBe(false);
    expect(validate_command("pnpm test", contract)).toBe(true);
    expect(validate_file_access("apps/travel/src/main.ts", "write", contract)).toBe(true);
    expect(validate_file_access("packages/db/schema.sql", "write", contract)).toBe(false);
  });

  it("pauses when token budget constraints are exceeded", () => {
    const task = baseTask({
      execution: {
        executor: "ai",
        constraints: {
          max_tokens: 10,
        },
      },
    });
    const contract = build_contract(task, emptyGraph([task]), {});
    expect(
      enforce_constraints(
        {
          tokens_used: 11,
          duration_minutes: 1,
          file_changes: 0,
        },
        contract,
      ),
    ).toBe(false);
  });
});

describe("Phase 4.2 execution", () => {
  it("writes run logs after execution", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-ai-run-"));
    try {
      fs.mkdirSync(path.join(tempRoot, ".coop", "runs"), { recursive: true });
      const task = baseTask({
        id: "P4-LOG",
        execution: {
          executor: "ai",
          context: {
            paths: ["."],
          },
          runbook: [
            {
              step: "generate",
              action: "generate",
              description: "Generate skeleton",
            },
          ],
          permissions: {
            read_paths: ["."],
            write_paths: ["."],
          },
        },
      });
      const graph = emptyGraph([task]);
      const contract = build_contract(task, graph, {});
      const result = await execute_task(task, contract, graph, {
        repo_root: tempRoot,
        coop_dir: path.join(tempRoot, ".coop"),
      });

      expect(result.status).toBe("completed");
      expect(fs.existsSync(result.log_path)).toBe(true);
      const log = fs.readFileSync(result.log_path, "utf8");
      expect(log).toContain("task: P4-LOG");
      expect(log).toContain("status: completed");
      expect(result.run.steps.length).toBe(1);
      expect(result.run.steps[0]?.duration_seconds).toBeGreaterThanOrEqual(0);
      expect(result.run.steps[0]?.started).toMatch(/T/);
      expect(result.run.steps[0]?.completed).toMatch(/T/);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("pauses execution when generated token usage breaches contract budget", async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-ai-pause-"));
    try {
      fs.mkdirSync(path.join(tempRoot, ".coop", "runs"), { recursive: true });
      const task = baseTask({
        id: "P4-PAUSE",
        execution: {
          executor: "ai",
          runbook: [
            {
              step: "generate",
              action: "generate",
              description: "Generate implementation",
            },
          ],
          permissions: {
            read_paths: ["."],
            write_paths: ["."],
          },
          constraints: {
            max_tokens: 5,
          },
        },
      });
      const graph = emptyGraph([task]);
      const contract = build_contract(task, graph, {});
      const result = await execute_task(task, contract, graph, {
        repo_root: tempRoot,
        coop_dir: path.join(tempRoot, ".coop"),
        agent_client: {
          async generate() {
            return {
              summary: "Generated output",
              tokens_used: 100,
            };
          },
          async review() {
            return {
              summary: "Reviewed",
              tokens_used: 1,
            };
          },
        },
      });

      expect(result.status).toBe("paused");
      expect(result.run.steps.some((step) => step.status === "paused")).toBe(true);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("generates unique run ids", () => {
    const task = baseTask();
    const first = create_run(task, "claude-sonnet", new Date("2026-03-10T00:00:00.000Z"));
    const second = create_run(task, "claude-sonnet", new Date("2026-03-10T00:00:00.000Z"));

    expect(first.id).not.toBe(second.id);
    expect(first.id.startsWith("RUN-")).toBe(true);
    expect(second.id.startsWith("RUN-")).toBe(true);
  });
});
