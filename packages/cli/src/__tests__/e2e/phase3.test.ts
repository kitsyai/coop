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

function sleepMs(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function isTransientModuleRace(result: CommandResult): boolean {
  if (result.code === 0) return false;
  return (
    (result.output.includes("ERR_MODULE_NOT_FOUND") || result.output.includes("Cannot find module")) &&
    result.output.includes("@kitsy\\coop-core\\dist\\index.js")
  );
}

function runCoop(cwd: string, args: string[]): CommandResult {
  let last = run(process.execPath, [CLI_DIST_ENTRY, ...args], cwd);
  if (last.code === 0) return last;

  for (let attempt = 0; attempt < 12; attempt += 1) {
    if (!isTransientModuleRace(last)) {
      return last;
    }
    sleepMs(250);
    last = run(process.execPath, [CLI_DIST_ENTRY, ...args], cwd);
    if (last.code === 0) return last;
  }
  return last;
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

function appendAuthorization(repoDir: string): void {
  const configPath = path.join(coopProjectDir(repoDir), "config.yml");
  fs.appendFileSync(
    configPath,
    [
      "",
      "authorization:",
      "  enabled: true",
      "  assignments:",
      "    admin-user: admin",
      "    lead-user: lead",
      "    contrib-user: contributor",
      "    viewer-user: viewer",
      "",
    ].join("\n"),
    "utf8",
  );
}

function writeBackendResourceProfile(repoDir: string): void {
  fs.writeFileSync(
    path.join(coopProjectDir(repoDir), "resources", "backend_team.yml"),
    [
      "id: backend_team",
      "type: human",
      "members:",
      "  - id: lead-user",
      "    hours_per_week: 40",
      "  - id: contrib-user",
      "    hours_per_week: 40",
      "  - id: viewer-user",
      "    hours_per_week: 40",
      "overhead:",
      "  meetings_percent: 15",
      "  context_switch_percent: 10",
      "",
    ].join("\n"),
    "utf8",
  );
}

function writeConsolePlugin(repoDir: string): void {
  fs.writeFileSync(
    path.join(coopProjectDir(repoDir), "plugins", "console-log.yml"),
    [
      "id: console-log",
      "name: Console Log",
      "version: \"1.0.0\"",
      "triggers:",
      "  - event: task.transitioned",
      "    action:",
      "      type: console",
      "      template: \"P3_PLUGIN {{ task.id }} -> {{ event.to }} by {{ event.actor }}\"",
      "",
    ].join("\n"),
    "utf8",
  );
}

function writeTaskDoc(filePath: string, frontmatter: string, body = ""): void {
  fs.writeFileSync(filePath, ["---", frontmatter.trim(), "---", "", body].join("\n"), "utf8");
}

describe("Phase 3 CLI E2E", () => {
  beforeAll(() => {
    const start = Date.now();
    while (!fs.existsSync(CLI_DIST_ENTRY) || !fs.existsSync(CORE_DIST_ENTRY)) {
      if (Date.now() - start > 120_000) {
        throw new Error(`Timed out waiting for build outputs at ${CLI_DIST_ENTRY} and ${CORE_DIST_ENTRY}`);
      }
      sleepMs(250);
    }
  }, 120_000);

  it("covers assign/status with auth, plugins, and merge-driver hardening", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-phase3-e2e-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));
      appendAuthorization(tempRoot);
      writeBackendResourceProfile(tempRoot);
      writeConsolePlugin(tempRoot);

      assertSuccess(
        runCoop(tempRoot, [
          "create",
          "track",
          "--id",
          "backend",
          "--name",
          "Backend",
          "--profiles",
          "backend_team",
          "--max-wip",
          "6",
        ]),
      );

      assertSuccess(
        runCoop(tempRoot, [
          "create",
          "task",
          "--id",
          "P3-101",
          "--title",
          "Auth and plugin task",
          "--type",
          "feature",
          "--status",
          "todo",
          "--track",
          "backend",
          "--priority",
          "p1",
        ]),
      );
      assertSuccess(
        runCoop(tempRoot, [
          "create",
          "task",
          "--id",
          "P3-102",
          "--title",
          "Second task",
          "--type",
          "feature",
          "--status",
          "todo",
          "--track",
          "backend",
          "--priority",
          "p2",
        ]),
      );

      assertSuccess(
        runCoop(tempRoot, [
          "create",
          "delivery",
          "--id",
          "P3DEL",
          "--name",
          "Phase 3 Delivery",
          "--target-date",
          "2026-12-31",
          "--profiles",
          "backend_team",
          "--scope",
          "P3-101,P3-102",
          "--user",
          "lead-user",
        ]),
      );

      const assigned = runCoop(tempRoot, [
        "assign",
        "task",
        "P3-101",
        "--to",
        "contrib-user",
        "--actor",
        "lead-user",
        "--user",
        "lead-user",
      ]);
      assertSuccess(assigned);
      expect(assigned.output).toContain("Assigned P3-101");

      const unauthorized = runCoop(tempRoot, [
        "transition",
        "task",
        "P3-101",
        "in_progress",
        "--user",
        "viewer-user",
      ]);
      expect(unauthorized.code).not.toBe(0);
      expect(unauthorized.output).toContain("not permitted to transition task");

      const progressed = runCoop(tempRoot, [
        "transition",
        "task",
        "P3-101",
        "in_progress",
        "--user",
        "contrib-user",
        "--actor",
        "contrib-user",
      ]);
      assertSuccess(progressed);
      expect(progressed.output).toContain("P3_PLUGIN P3-101 -> in_progress by contrib-user");

      assertSuccess(
        runCoop(tempRoot, [
          "transition",
          "task",
          "P3-101",
          "in_review",
          "--user",
          "contrib-user",
          "--actor",
          "contrib-user",
        ]),
      );
      assertSuccess(
        runCoop(tempRoot, [
          "transition",
          "task",
          "P3-101",
          "done",
          "--user",
          "contrib-user",
          "--actor",
          "contrib-user",
        ]),
      );

      const status = runCoop(tempRoot, ["status", "--today", "2026-03-10"]);
      assertSuccess(status);
      expect(status.output).toContain("Tasks By Status");
      expect(status.output).toContain("Tasks By Track");
      expect(status.output).toContain("Delivery Health");
      expect(status.output).toContain("Upcoming Risks");
      expect(status.output).toContain("P3DEL");

      const pluginLogPath = path.join(coopProjectDir(tempRoot), "runs", "plugin-events.log");
      expect(fs.existsSync(pluginLogPath)).toBe(true);
      const pluginLog = fs.readFileSync(pluginLogPath, "utf8");
      expect(pluginLog).toContain("\"plugin_id\":\"console-log\"");
      expect(pluginLog).toContain("\"trigger_event\":\"task.transitioned\"");

      const mergeDir = path.join(tempRoot, "merge-fixture");
      fs.mkdirSync(mergeDir, { recursive: true });
      const ancestor = path.join(mergeDir, "ancestor.md");
      const ours = path.join(mergeDir, "ours.md");
      const theirs = path.join(mergeDir, "theirs.md");
      writeTaskDoc(
        ancestor,
        [
          "id: P3-MERGE",
          "title: Merge task",
          "type: feature",
          "status: todo",
          "created: 2026-03-10",
          "updated: 2026-03-10",
          "priority: p2",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskDoc(
        ours,
        [
          "id: P3-MERGE",
          "title: Merge task",
          "type: feature",
          "status: in_progress",
          "created: 2026-03-10",
          "updated: 2026-03-11",
          "priority: p2",
          "depends_on: []",
        ].join("\n"),
        "body",
      );
      writeTaskDoc(
        theirs,
        [
          "id: P3-MERGE",
          "title: Merge task",
          "type: feature",
          "status: todo",
          "created: 2026-03-10",
          "updated: 2026-03-12",
          "priority: p0",
          "depends_on: []",
        ].join("\n"),
        "body",
      );

      const merge = runCoop(tempRoot, ["merge-driver", "task", ancestor, ours, theirs]);
      assertSuccess(merge);
      const mergedText = fs.readFileSync(ours, "utf8");
      expect(mergedText).toContain("status: in_progress");
      expect(mergedText).toContain("priority: p0");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  }, 120_000);
});
