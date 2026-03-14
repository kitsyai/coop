import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { load_graph } from "../../graph";
import type { Task } from "../../models/task";
import { parseTaskFile } from "../../parser/task-parser";
import { writeTask } from "../../parser/task-writer";
import { writeYamlFile } from "../../parser/yaml-parser";
import { IndexManager } from "../index-manager";

const tempRoots: string[] = [];

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function makeTask(id: string, dependsOn: string[] = []): Task {
  return {
    id,
    title: `Task ${id}`,
    type: "feature",
    status: "todo",
    created: "2026-03-10",
    updated: "2026-03-10",
    track: "backend",
    depends_on: dependsOn,
    priority: "p2",
  };
}

function createFixture(taskCount = 3): { root: string; coopDir: string; taskIds: string[] } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-index-manager-"));
  const coopDir = path.join(root, ".coop");
  tempRoots.push(root);

  fs.mkdirSync(path.join(coopDir, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(coopDir, "tracks"), { recursive: true });
  fs.mkdirSync(path.join(coopDir, "resources"), { recursive: true });
  fs.mkdirSync(path.join(coopDir, "deliveries"), { recursive: true });

  writeYamlFile(path.join(coopDir, "tracks", "backend.yml"), {
    id: "backend",
    name: "Backend",
    capacity_profiles: ["backend_team"],
    constraints: {
      max_concurrent_tasks: 6,
      allowed_types: ["feature", "bug", "chore", "spike", "epic"],
    },
  });
  writeYamlFile(path.join(coopDir, "resources", "backend_team.yml"), {
    id: "backend_team",
    type: "human",
    members: [
      { id: "dev1", hours_per_week: 40 },
      { id: "dev2", hours_per_week: 40 },
    ],
    overhead: {
      meetings_percent: 15,
      context_switch_percent: 10,
    },
  });

  const taskIds: string[] = [];
  for (let i = 1; i <= taskCount; i += 1) {
    const id = `IDX-${i}`;
    taskIds.push(id);
    writeTask(makeTask(id, i > 1 ? [`IDX-${i - 1}`] : []), {
      filePath: path.join(coopDir, "tasks", `${id}.md`),
      body: `Task body ${i}.`,
    });
  }

  writeYamlFile(path.join(coopDir, "deliveries", "MVP.yml"), {
    id: "MVP",
    name: "MVP",
    status: "planning",
    target_date: "2026-12-31",
    started_date: null,
    delivered_date: null,
    budget: {
      engineering_hours: 120,
      cost_usd: null,
    },
    capacity_profiles: ["backend_team"],
    scope: {
      include: taskIds,
      exclude: [],
    },
  });

  return { root, coopDir, taskIds };
}

function updateTaskStatus(coopDir: string, taskId: string, status: Task["status"]): void {
  const filePath = path.join(coopDir, "tasks", `${taskId}.md`);
  const parsed = parseTaskFile(filePath);
  const nextTask: Task = {
    ...parsed.task,
    status,
    updated: "2026-03-11",
  };
  writeTask(nextTask, {
    filePath,
    body: parsed.body,
    raw: parsed.raw,
  });
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("IndexManager", () => {
  it("builds graph/tasks/capacity index files and loads indexed graph", () => {
    const { coopDir } = createFixture(4);
    const manager = new IndexManager(coopDir);

    const graph = manager.build_full_index();
    expect(graph.nodes.size).toBe(4);
    expect(fs.existsSync(manager.graphPath)).toBe(true);
    expect(fs.existsSync(manager.tasksPath)).toBe(true);
    expect(fs.existsSync(manager.capacityPath)).toBe(true);

    const status = manager.status();
    expect(status.stale).toBe(false);
    expect(status.changed_files).toEqual([]);

    const cached = manager.load_indexed_graph();
    expect(cached?.nodes.size).toBe(4);
    expect(cached?.topological_order.length).toBe(4);
  });

  it("detects staleness and refreshes graph incrementally after task updates", () => {
    const { coopDir } = createFixture(3);
    const manager = new IndexManager(coopDir);
    manager.build_full_index();
    const beforeMtime = fs.statSync(manager.graphPath).mtimeMs;

    const first = load_graph(coopDir);
    expect(first.nodes.get("IDX-2")?.status).toBe("todo");
    const unchangedMtime = fs.statSync(manager.graphPath).mtimeMs;
    expect(unchangedMtime).toBe(beforeMtime);

    sleepMs(10);
    updateTaskStatus(coopDir, "IDX-2", "in_progress");
    const stale = manager.status();
    expect(stale.stale).toBe(true);
    expect(stale.changed_files.some((entry) => entry.endsWith("/IDX-2.md") || entry.endsWith("IDX-2.md"))).toBe(true);

    const refreshed = load_graph(coopDir);
    expect(refreshed.nodes.get("IDX-2")?.status).toBe("in_progress");
    const afterMtime = fs.statSync(manager.graphPath).mtimeMs;
    expect(afterMtime).toBeGreaterThan(unchangedMtime);
    expect(manager.status().stale).toBe(false);
  });

  it("handles deleted task file via incremental update", () => {
    const { coopDir } = createFixture(4);
    const manager = new IndexManager(coopDir);
    manager.build_full_index();

    const removedRel = "tasks/IDX-4.md";
    fs.rmSync(path.join(coopDir, "tasks", "IDX-4.md"), { force: true });
    const graph = manager.update_incremental([removedRel]);

    expect(graph.nodes.has("IDX-4")).toBe(false);
    expect(graph.nodes.size).toBe(3);
    expect(manager.status().stale).toBe(false);
  });
});
