import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import { beforeAll, describe, expect, it } from "vitest";

type CommandResult = {
  code: number;
  stdout: string;
  stderr: string;
  output: string;
};

const THIS_FILE = fileURLToPath(import.meta.url);
const E2E_DIR = path.dirname(THIS_FILE);
const WORKSPACE_ROOT = path.resolve(E2E_DIR, "../../../../../");
const CLI_DIST_ENTRY = path.join(WORKSPACE_ROOT, "packages", "cli", "dist", "index.js");

function run(command: string, args: string[], cwd: string): CommandResult {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  const spawnError = result.error ? `\n${String(result.error)}` : "";
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return {
    code: result.status ?? 1,
    stdout,
    stderr,
    output: `${stdout}\n${stderr}${spawnError}`.trim(),
  };
}

function runCoop(cwd: string, args: string[]): CommandResult {
  return run(process.execPath, [CLI_DIST_ENTRY, ...args], cwd);
}

function assertSuccess(result: CommandResult): void {
  expect(result.code, result.output).toBe(0);
}

function setDependsOn(repoDir: string, taskId: string, dependsOn: string[]): void {
  const filePath = path.join(repoDir, ".coop", "tasks", `${taskId}.md`);
  const content = fs.readFileSync(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  const open = lines.indexOf("---");
  const close = lines.indexOf("---", open + 1);
  if (open !== 0 || close < 0) throw new Error(`Invalid frontmatter in ${filePath}`);

  const frontmatterLines = lines.slice(open + 1, close);
  const bodyLines = lines.slice(close + 1);
  const normalized: string[] = [];
  for (let i = 0; i < frontmatterLines.length; i += 1) {
    const line = frontmatterLines[i];
    if (line.startsWith("depends_on:")) {
      while (i + 1 < frontmatterLines.length && /^\s+-\s+/.test(frontmatterLines[i + 1])) {
        i += 1;
      }
      continue;
    }
    normalized.push(line);
  }
  const dependsLines =
    dependsOn.length === 0 ? ["depends_on: []"] : ["depends_on:", ...dependsOn.map((dep) => `  - ${dep}`)];
  const trackIndex = normalized.findIndex((line) => line.startsWith("track:"));
  if (trackIndex >= 0) normalized.splice(trackIndex + 1, 0, ...dependsLines);
  else normalized.push(...dependsLines);
  fs.writeFileSync(filePath, ["---", ...normalized, "---", ...bodyLines].join("\n"), "utf8");
}

describe("Phase 2 CLI E2E", () => {
  beforeAll(() => {
    const start = Date.now();
    while (!fs.existsSync(CLI_DIST_ENTRY)) {
      if (Date.now() - start > 120_000) {
        throw new Error(`Timed out waiting for CLI build output at ${CLI_DIST_ENTRY}`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }, 120_000);

  it(
    "supports planning and view command workflow",
    () => {
      const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-phase2-e2e-"));
      try {
        assertSuccess(runCoop(tempRoot, ["init"]));
        fs.writeFileSync(
          path.join(tempRoot, ".coop", "resources", "backend_team.yml"),
          [
            "id: backend_team",
            "type: human",
            "members:",
            "  - id: dev1",
            "    hours_per_week: 40",
            "overhead:",
            "  meetings_percent: 15",
            "  context_switch_percent: 10",
            "",
          ].join("\n"),
          "utf8",
        );
        assertSuccess(
          runCoop(tempRoot, [
            "create",
            "track",
            "--id",
            "BACKEND",
            "--name",
            "Backend",
            "--profiles",
            "backend_team",
            "--max-wip",
            "2",
          ]),
        );

        const ids = ["P2-1", "P2-2", "P2-3", "P2-4"];
        for (const id of ids) {
          assertSuccess(
            runCoop(tempRoot, [
              "create",
              "task",
              "--id",
              id,
              "--title",
              `Task ${id}`,
              "--type",
              "feature",
              "--status",
              "todo",
              "--track",
              "backend",
              "--priority",
              id === "P2-1" ? "p0" : "p2",
            ]),
          );
        }

        setDependsOn(tempRoot, "P2-1", []);
        setDependsOn(tempRoot, "P2-2", ["P2-1"]);
        setDependsOn(tempRoot, "P2-3", ["P2-2"]);
        setDependsOn(tempRoot, "P2-4", ["P2-3"]);

        assertSuccess(
          runCoop(tempRoot, [
            "create",
            "delivery",
            "--id",
            "MVP",
            "--name",
            "MVP",
            "--target-date",
            "2026-06-01",
            "--budget-hours",
            "200",
            "--profiles",
            "backend_team",
            "--scope",
            ids.join(","),
          ]),
        );

        const planDelivery = runCoop(tempRoot, ["plan", "delivery", "MVP", "--today", "2026-03-10"]);
        assertSuccess(planDelivery);
        expect(planDelivery.output).toContain("Delivery Feasibility");
        expect(planDelivery.output).toContain("Critical Path");
        expect(planDelivery.output).toContain("Status:");

        const criticalPath = runCoop(tempRoot, ["graph", "critical-path", "MVP"]);
        assertSuccess(criticalPath);
        expect(criticalPath.output).toContain("Critical Path:");
        expect(criticalPath.output).toContain("P2-1");

        const next = runCoop(tempRoot, ["graph", "next", "--today", "2026-03-10"]);
        assertSuccess(next);
        expect(next.output).toContain("Score");

        const kanban = runCoop(tempRoot, ["view", "kanban"]);
        assertSuccess(kanban);
        expect(kanban.output).toContain("TODO");

        const timeline = runCoop(tempRoot, ["view", "timeline", "--delivery", "MVP", "--today", "2026-03-10"]);
        assertSuccess(timeline);
        expect(timeline.output).toContain("Timeline:");
        expect(timeline.output).toContain("W00");
      } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("supports schema migration dry-run and apply", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-migrate-e2e-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));
      fs.writeFileSync(path.join(tempRoot, ".coop", "schema-version"), "1\n", "utf8");
      const taskFile = path.join(tempRoot, ".coop", "tasks", "LEG-1.md");
      fs.writeFileSync(
        taskFile,
        [
          "---",
          "id: LEG-1",
          "title: Legacy item",
          "type: research",
          "status: dropped",
          "created: 2026-01-01",
          "estimate: 10",
          "---",
          "",
          "legacy body",
        ].join("\n"),
        "utf8",
      );

      const before = fs.readFileSync(taskFile, "utf8");
      const dryRun = runCoop(tempRoot, ["migrate", "--dry-run", "--to", "2"]);
      assertSuccess(dryRun);
      expect(dryRun.output).toContain("Schema migration (DRY RUN)");
      expect(fs.readFileSync(taskFile, "utf8")).toBe(before);
      expect(fs.readFileSync(path.join(tempRoot, ".coop", "schema-version"), "utf8").trim()).toBe("1");

      const apply = runCoop(tempRoot, ["migrate", "--to", "2"]);
      assertSuccess(apply);
      expect(apply.output).toContain("schema-version updated to v2");
      expect(fs.readFileSync(path.join(tempRoot, ".coop", "schema-version"), "utf8").trim()).toBe("2");

      const migrated = fs.readFileSync(taskFile, "utf8");
      expect(migrated).toContain("type: spike");
      expect(migrated).toContain("status: canceled");
      expect(migrated).toContain("assignee: null");
      expect(migrated).toContain("expected_hours: 10");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
