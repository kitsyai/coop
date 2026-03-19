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

function setDependsOn(repoDir: string, taskId: string, dependsOn: string[]): void {
  const filePath = path.join(coopProjectDir(repoDir), "tasks", `${taskId}.md`);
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

function setHumanHours(repoDir: string, taskId: string, hours: number): void {
  const filePath = path.join(coopProjectDir(repoDir), "tasks", `${taskId}.md`);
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
    if (line.startsWith("resources:")) {
      while (i + 1 < frontmatterLines.length && /^\s{2,}/.test(frontmatterLines[i + 1])) {
        i += 1;
      }
      continue;
    }
    normalized.push(line);
  }

  const block = ["resources:", `  human_hours: ${hours}`];
  let insertIndex = normalized.length;
  for (let i = 0; i < normalized.length; i += 1) {
    if (!normalized[i]?.startsWith("depends_on:")) continue;
    let j = i + 1;
    while (j < normalized.length && /^\s+-\s+/.test(normalized[j] ?? "")) {
      j += 1;
    }
    insertIndex = j;
    break;
  }
  normalized.splice(insertIndex, 0, ...block);
  fs.writeFileSync(filePath, ["---", ...normalized, "---", ...bodyLines].join("\n"), "utf8");
}

function setDeliveryScope(repoDir: string, deliveryId: string, includeIds: string[]): void {
  const filePath = path.join(coopProjectDir(repoDir), "deliveries", `${deliveryId}.yml`);
  const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
  const scopeIndex = lines.findIndex((line) => line.trim() === "scope:");
  if (scopeIndex < 0) {
    throw new Error(`Missing scope block in ${filePath}`);
  }

  let endIndex = scopeIndex + 1;
  while (endIndex < lines.length && /^  /.test(lines[endIndex] ?? "")) {
    endIndex += 1;
  }

  const prefix = lines.slice(0, scopeIndex);
  const suffix = lines.slice(endIndex);
  const scope = [
    "scope:",
    "  include:",
    ...includeIds.map((id) => `    - ${id}`),
    "  exclude: []",
  ];
  fs.writeFileSync(filePath, [...prefix, ...scope, ...suffix].join("\n"), "utf8");
}

function writeBackendResourceProfile(repoDir: string): void {
  fs.writeFileSync(
    path.join(coopProjectDir(repoDir), "resources", "backend_team.yml"),
    [
      "id: backend_team",
      "type: human",
      "members:",
      "  - id: dev1",
      "    hours_per_week: 40",
      "  - id: dev2",
      "    hours_per_week: 40",
      "  - id: dev3",
      "    hours_per_week: 40",
      "overhead:",
      "  meetings_percent: 15",
      "  context_switch_percent: 10",
      "",
    ].join("\n"),
    "utf8",
  );
}

describe("Phase 2 CLI E2E", () => {
  beforeAll(() => {
    const start = Date.now();
    while (!fs.existsSync(CLI_DIST_ENTRY) || !fs.existsSync(CORE_DIST_ENTRY)) {
      if (Date.now() - start > 120_000) {
        throw new Error(`Timed out waiting for build outputs at ${CLI_DIST_ENTRY} and ${CORE_DIST_ENTRY}`);
      }
      sleepMs(250);
    }
  }, 120_000);

  it(
    "hardens full Phase 2 workflow (planning, capacity risk, scoring, views)",
    () => {
      const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-phase2-e2e-"));
      try {
        assertSuccess(runCoop(tempRoot, ["init"]));
        writeBackendResourceProfile(tempRoot);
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
            "--max-wip", "6",
          ]),
        );

        const baselineTasks = [
          { id: "P2-201", priority: "p1", hours: 8, depends: [] as string[] },
          { id: "P2-202", priority: "p1", hours: 8, depends: ["P2-201"] },
          { id: "P2-203", priority: "p1", hours: 8, depends: ["P2-202"] },
          { id: "P2-204", priority: "p1", hours: 8, depends: ["P2-203"] },
          { id: "P2-205", priority: "p2", hours: 8, depends: ["P2-201"] },
          { id: "P2-206", priority: "p2", hours: 8, depends: ["P2-205"] },
          { id: "P2-207", priority: "p1", hours: 8, depends: [] as string[] },
          { id: "P2-208", priority: "p3", hours: 8, depends: [] as string[] },
        ];

        for (const task of baselineTasks) {
          assertSuccess(
            runCoop(tempRoot, [
              "create",
              "task",
              "--id",
              task.id,
              "--title",
              `Task ${task.id}`,
              "--type",
              "feature",
              "--status",
              "todo",
              "--track",
              "backend",
              "--priority",
              task.priority,
            ]),
          );
          setDependsOn(tempRoot, task.id, task.depends);
          setHumanHours(tempRoot, task.id, task.hours);
        }

        const initialScope = ["P2-201", "P2-202", "P2-203", "P2-204", "P2-207", "P2-208"];

        assertSuccess(
          runCoop(tempRoot, [
            "create",
            "delivery",
            "--id",
            "MVP",
            "--name",
            "MVP",
            "--target-date",
            "2026-05-05",
            "--budget-hours",
            "2000",
            "--profiles",
            "backend_team",
            "--scope",
            initialScope.join(","),
          ]),
        );

        const planDelivery = runCoop(tempRoot, ["plan", "delivery", "MVP", "--today", "2026-03-10"]);
        assertSuccess(planDelivery);
        expect(planDelivery.output).toContain("Delivery Feasibility");
        expect(planDelivery.output).toContain("Critical Path");
        expect(planDelivery.output).toMatch(/Status:\s+.*FEASIBLE/);

        const criticalPath = runCoop(tempRoot, ["graph", "critical-path", "MVP"]);
        assertSuccess(criticalPath);
        expect(criticalPath.output).toContain("Critical Path:");
        expect(criticalPath.output).toContain("P2-201 -> P2-202 -> P2-203 -> P2-204");

        const timelineFeasible = runCoop(tempRoot, ["view", "timeline", "--delivery", "MVP", "--today", "2026-03-10"]);
        assertSuccess(timelineFeasible);
        expect(timelineFeasible.output).toContain("Timeline:");
        expect(timelineFeasible.output).toContain("W00");

        const largeTaskIds = ["P2-209", "P2-210", "P2-211", "P2-212"];
        for (const id of largeTaskIds) {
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
              "p2",
            ]),
          );
          setDependsOn(tempRoot, id, []);
          setHumanHours(tempRoot, id, 300);
        }
        setDeliveryScope(tempRoot, "MVP", [...initialScope, ...largeTaskIds]);

        const planAfterExpansion = runCoop(tempRoot, ["plan", "delivery", "MVP", "--today", "2026-03-10"]);
        assertSuccess(planAfterExpansion);
        expect(planAfterExpansion.output).toMatch(/Status:\s+.*NOT_FEASIBLE/);
        expect(planAfterExpansion.output).toContain("exceeds capacity");

        const next = runCoop(tempRoot, ["graph", "next", "--delivery", "MVP", "--today", "2026-03-10"]);
        assertSuccess(next);
        expect(next.output).toContain("Score");
        const p201 = next.output.indexOf("P2-201");
        const p207 = next.output.indexOf("P2-207");
        const p208 = next.output.indexOf("P2-208");
        expect(p201).toBeGreaterThan(-1);
        expect(p207).toBeGreaterThan(-1);
        expect(p208).toBeGreaterThan(-1);
        expect(p201 < p208).toBe(true);
        expect(p201 < p207).toBe(true);

        const kanban = runCoop(tempRoot, ["view", "kanban"]);
        assertSuccess(kanban);
        expect(kanban.output).toContain("TODO");
        expect(kanban.output).toContain("P2-201");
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
      const projectRoot = coopProjectDir(tempRoot);
      fs.writeFileSync(path.join(projectRoot, "schema-version"), "1\n", "utf8");
      const taskFile = path.join(projectRoot, "tasks", "LEG-1.md");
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
      expect(fs.readFileSync(path.join(projectRoot, "schema-version"), "utf8").trim()).toBe("1");

      const apply = runCoop(tempRoot, ["migrate", "--to", "2"]);
      assertSuccess(apply);
      expect(apply.output).toContain("schema-version updated to v2");
      expect(fs.readFileSync(path.join(projectRoot, "schema-version"), "utf8").trim()).toBe("2");

      const migrated = fs.readFileSync(taskFile, "utf8");
      expect(migrated).toContain("type: spike");
      expect(migrated).toContain("status: canceled");
      expect(migrated).toContain("assignee: null");
      expect(migrated).toContain("expected_hours: 10");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("supports workspace-layout migration with explicit identity flags", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-workspace-layout-e2e-"));
    try {
      const workspaceDir = path.join(tempRoot, ".coop");
      fs.mkdirSync(path.join(workspaceDir, "tasks"), { recursive: true });
      fs.mkdirSync(path.join(workspaceDir, "templates"), { recursive: true });
      fs.writeFileSync(
        path.join(workspaceDir, "config.yml"),
        [
          "version: 1",
          "project:",
          '  name: "Legacy Demo"',
          '  id: "legacy-demo"',
          "  aliases:",
          "    - legacy",
          "",
          "hooks:",
          "  on_task_transition: .coop/hooks/on-task-transition.sh",
          "  on_delivery_complete: .coop/hooks/on-delivery-complete.sh",
          "",
        ].join("\n"),
        "utf8",
      );
      fs.writeFileSync(path.join(workspaceDir, "schema-version"), "2\n", "utf8");
      fs.writeFileSync(
        path.join(workspaceDir, "tasks", "LEG-1.md"),
        [
          "---",
          "id: LEG-1",
          'title: "Legacy task"',
          "type: feature",
          "status: todo",
          "created: 2026-01-01",
          "updated: 2026-01-01",
          "track: unassigned",
          "depends_on: []",
          "---",
          "",
          "body",
        ].join("\n"),
        "utf8",
      );

      const dryRun = runCoop(tempRoot, [
        "migrate",
        "workspace-layout",
        "--dry-run",
        "--to",
        "v2",
        "--name",
        "Web App",
        "--id",
        "webapp",
        "--aliases",
        "heypkv,frontend",
      ]);
      assertSuccess(dryRun);
      expect(dryRun.output).toContain("Workspace layout migration (DRY RUN)");
      expect(dryRun.output).toContain("project: webapp");
      expect(dryRun.output).toContain("name: Web App");

      const apply = runCoop(tempRoot, [
        "migrate",
        "workspace-layout",
        "--to",
        "v2",
        "--name",
        "Web App",
        "--id",
        "webapp",
        "--aliases",
        "heypkv,frontend",
      ]);
      assertSuccess(apply);

      const projectRoot = path.join(tempRoot, ".coop", "projects", "webapp");
      expect(fs.existsSync(projectRoot)).toBe(true);
      expect(fs.existsSync(path.join(projectRoot, "tasks", "LEG-1.md"))).toBe(true);
      const workspaceConfig = fs.readFileSync(path.join(tempRoot, ".coop", "config.yml"), "utf8");
      expect(workspaceConfig).toContain("current_project: webapp");
      expect(fs.readFileSync(path.join(tempRoot, ".coop", ".ignore"), "utf8")).toContain("logs/");
      expect(fs.readFileSync(path.join(tempRoot, ".coop", ".gitignore"), "utf8")).toContain("tmp/");
      const projectConfig = fs.readFileSync(path.join(projectRoot, "config.yml"), "utf8");
      expect(projectConfig).toContain("name: Web App");
      expect(projectConfig).toContain("id: webapp");
      expect(projectConfig).toContain("- heypkv");
      expect(projectConfig).toContain("- frontend");
      const repoGitignore = fs.readFileSync(path.join(tempRoot, ".gitignore"), "utf8");
      expect(repoGitignore).toContain(".coop/logs/");
      expect(repoGitignore).toContain(".coop/tmp/");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
