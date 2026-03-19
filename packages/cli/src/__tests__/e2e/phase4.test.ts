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
const CORE_DIST_ENTRY = path.join(WORKSPACE_ROOT, "packages", "core", "dist", "index.js");
const AI_DIST_ENTRY = path.join(WORKSPACE_ROOT, "packages", "ai", "dist", "index.js");

function run(command: string, args: string[], cwd: string): CommandResult {
  const result = spawnSync(command, args, { cwd, encoding: "utf8" });
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";
  return {
    code: result.status ?? 1,
    stdout,
    stderr,
    output: `${stdout}\n${stderr}`.trim(),
  };
}

function runCoop(cwd: string, args: string[]): CommandResult {
  return run(process.execPath, [CLI_DIST_ENTRY, ...args], cwd);
}

function assertSuccess(result: CommandResult): void {
  expect(result.code, result.output).toBe(0);
}

function coopProjectDir(repoDir: string): string {
  const projectsDir = path.join(repoDir, ".coop", "projects");
  if (!fs.existsSync(projectsDir)) {
    return path.join(repoDir, ".coop");
  }
  const projectDirs = fs
    .readdirSync(projectsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(projectsDir, entry.name))
    .sort((a, b) => a.localeCompare(b));
  if (projectDirs.length !== 1) {
    throw new Error(`Expected exactly one COOP project in ${projectsDir}, found ${projectDirs.length}.`);
  }
  return projectDirs[0]!;
}

function writeTaskWithRunbook(repoDir: string): void {
  const content = [
    "---",
    "id: P4-101",
    "title: \"Execute sample runbook\"",
    "type: feature",
    "status: todo",
    "created: 2026-03-10",
    "updated: 2026-03-10",
    "track: unassigned",
    "execution:",
    "  executor: ai",
    "  context:",
    "    paths:",
    "      - .",
    "  runbook:",
    "    - step: generate",
    "      action: generate",
    "      description: \"Generate implementation draft\"",
    "  permissions:",
    "    read_paths: [.]",
    "    write_paths: [.]",
    "    forbidden_commands: [rm -rf]",
    "  constraints:",
    "    max_tokens: 1000",
    "    max_duration_minutes: 10",
    "    max_file_changes: 50",
    "---",
    "",
    "Phase 4 runbook fixture task.",
    "",
  ].join("\n");

  fs.writeFileSync(path.join(coopProjectDir(repoDir), "tasks", "P4-101.md"), content, "utf8");
}

describe("Phase 4 CLI E2E", () => {
  beforeAll(() => {
    const start = Date.now();
    while (
      !fs.existsSync(CLI_DIST_ENTRY) ||
      !fs.existsSync(CORE_DIST_ENTRY) ||
      !fs.existsSync(AI_DIST_ENTRY)
    ) {
      if (Date.now() - start > 120_000) {
        throw new Error(
          `Timed out waiting for build outputs at ${CLI_DIST_ENTRY}, ${CORE_DIST_ENTRY}, ${AI_DIST_ENTRY}`,
        );
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250);
    }
  }, 120_000);

  it("prints contract on dry-run and writes run logs on execution", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-phase4-e2e-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));
      writeTaskWithRunbook(tempRoot);

      const dryRun = runCoop(tempRoot, ["run", "task", "P4-101", "--dry-run"]);
      assertSuccess(dryRun);
      expect(dryRun.output).toContain("\"task_id\": \"P4-101\"");
      expect(dryRun.output).toContain("\"permissions\"");

      const executed = runCoop(tempRoot, ["run", "task", "P4-101"]);
      assertSuccess(executed);
      expect(executed.output).toContain("run completed");

      const runsDir = path.join(coopProjectDir(tempRoot), "runs");
      const runLogs = fs.readdirSync(runsDir).filter((entry) => entry.endsWith(".yml"));
      expect(runLogs.length).toBeGreaterThan(0);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
