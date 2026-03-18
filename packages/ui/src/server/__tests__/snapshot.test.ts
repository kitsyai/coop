import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { readCoopSnapshot } from "../snapshot";

const tempRoots: string[] = [];

function makeRepo(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "coop-ui-"));
  tempRoots.push(root);
  fs.mkdirSync(path.join(root, ".coop", "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "deliveries"), { recursive: true });
  fs.mkdirSync(path.join(root, ".coop", "resources"), { recursive: true });
  fs.writeFileSync(path.join(root, ".coop", "config.yml"), "project:\n  name: Demo\n", "utf8");
  return root;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe("readCoopSnapshot", () => {
  it("builds a dashboard snapshot from .coop index and source files", () => {
    const root = makeRepo();
    fs.writeFileSync(
      path.join(root, ".coop", "tasks", "PM-1.md"),
      [
        "---",
        "id: PM-1",
        "title: API foundation",
        "status: done",
        "type: feature",
        "priority: p1",
        "track: backend",
        "created: 2026-03-01",
        "updated: 2026-03-02",
        "depends_on: []",
        "---",
        "Body"
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(root, ".coop", "tasks", "PM-2.md"),
      [
        "---",
        "id: PM-2",
        "title: UI dashboard",
        "status: in_progress",
        "type: feature",
        "priority: p0",
        "track: frontend",
        "created: 2026-03-03",
        "updated: 2026-03-04",
        "depends_on:",
        "  - PM-1",
        "estimate:",
        "  optimistic_hours: 8",
        "  expected_hours: 12",
        "  pessimistic_hours: 16",
        "---",
        "Body"
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(root, ".coop", "resources", "team.yml"),
      [
        "id: team",
        "type: human",
        "members:",
        "  - id: dev1",
        "    hours_per_week: 40",
        "  - id: dev2",
        "    hours_per_week: 40",
        "overhead:",
        "  meetings_percent: 10",
        "  context_switch_percent: 10"
      ].join("\n"),
      "utf8"
    );
    fs.writeFileSync(
      path.join(root, ".coop", "deliveries", "mvp.yml"),
      [
        "id: MVP",
        "name: MVP",
        "status: committed",
        "target_date: 2026-04-15",
        "capacity_profiles:",
        "  - team",
        "scope:",
        "  include:",
        "    - PM-1",
        "    - PM-2",
        "  exclude: []"
      ].join("\n"),
      "utf8"
    );
    fs.mkdirSync(path.join(root, ".coop", "runs"), { recursive: true });
    fs.writeFileSync(
      path.join(root, ".coop", "runs", "run-1.yml"),
      [
        "id: run-1",
        "task: PM-1",
        "executor: mock",
        "status: completed",
        "started: 2026-03-01T10:00:00.000Z",
        "completed: 2026-03-01T11:00:00.000Z",
        "steps: []",
        "resources_consumed:",
        "  ai_tokens: 0",
        "  compute_minutes: 0",
        "  file_changes: 0"
      ].join("\n"),
      "utf8"
    );

    const snapshot = readCoopSnapshot(root, "2026-03-18");

    expect(snapshot.tasks).toHaveLength(2);
    expect(snapshot.deliveries).toHaveLength(1);
    expect(snapshot.graph.edges).toEqual([{ from: "PM-1", to: "PM-2" }]);
    expect(snapshot.statusCounts.some((entry) => entry.status === "done" && entry.count === 1)).toBe(true);
    expect(snapshot.deliveries[0]?.criticalPath).toContain("PM-2");
  });
});
