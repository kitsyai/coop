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
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
  });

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

function runShell(commandLine: string, cwd: string): CommandResult {
  const result = spawnSync(commandLine, {
    cwd,
    encoding: "utf8",
    shell: true,
  });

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
  if (open !== 0 || close < 0) {
    throw new Error(`Invalid frontmatter in ${filePath}`);
  }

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
  if (trackIndex >= 0) {
    normalized.splice(trackIndex + 1, 0, ...dependsLines);
  } else {
    normalized.push(...dependsLines);
  }

  const next = ["---", ...normalized, "---", ...bodyLines].join("\n");
  fs.writeFileSync(filePath, next, "utf8");
}

describe("Phase 1 E2E", () => {
  beforeAll(() => {
    const buildResult = runShell("pnpm build", WORKSPACE_ROOT);
    assertSuccess(buildResult);
  }, 120_000);

  it(
    "exercises the full Phase 1 workflow",
    () => {
      const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-phase1-e2e-"));
      try {
        const init = runCoop(tempRoot, ["init"]);
        assertSuccess(init);

        const requiredPaths = [
          ".coop",
          ".coop/ideas",
          ".coop/tasks",
          ".coop/tracks",
          ".coop/deliveries",
          ".coop/resources",
          ".coop/templates",
          ".coop/plugins",
          ".coop/hooks",
          ".coop/runs",
          ".coop/decisions",
          ".coop/history/tasks",
          ".coop/history/deliveries",
          ".coop/.index",
          ".coop/config.yml",
          ".coop/schema-version",
          ".coop/templates/task.md",
          ".coop/templates/idea.md",
        ];
        for (const relativePath of requiredPaths) {
          expect(fs.existsSync(path.join(tempRoot, relativePath)), `Missing ${relativePath}`).toBe(true);
        }

        const ids = ["T-1", "T-2", "T-3", "T-4", "T-5"];
        for (const id of ids) {
          const created = runCoop(tempRoot, [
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
            "--body",
            `Body for ${id}`,
          ]);
          assertSuccess(created);
        }

        setDependsOn(tempRoot, "T-1", []);
        setDependsOn(tempRoot, "T-2", ["T-1"]);
        setDependsOn(tempRoot, "T-3", ["T-1"]);
        setDependsOn(tempRoot, "T-4", ["T-2", "T-3"]);
        setDependsOn(tempRoot, "T-5", ["T-4"]);

        const list = runCoop(tempRoot, ["list", "tasks"]);
        assertSuccess(list);
        for (const id of ids) {
          expect(list.output).toContain(id);
        }

        const validateHealthy = runCoop(tempRoot, ["graph", "validate"]);
        assertSuccess(validateHealthy);
        expect(validateHealthy.output).toContain("Graph is healthy");

        const nextInitial = runCoop(tempRoot, ["graph", "next"]);
        assertSuccess(nextInitial);
        expect(nextInitial.output).toMatch(/\nT-1\s+Task T-1\s+/);
        expect(nextInitial.output).not.toMatch(/\nT-2\s+Task T-2\s+/);
        expect(nextInitial.output).not.toMatch(/\nT-3\s+Task T-3\s+/);
        expect(nextInitial.output).not.toMatch(/\nT-4\s+Task T-4\s+/);
        expect(nextInitial.output).not.toMatch(/\nT-5\s+Task T-5\s+/);

        const t1InProgress = runCoop(tempRoot, ["transition", "task", "T-1", "in_progress"]);
        assertSuccess(t1InProgress);
        expect(t1InProgress.output).toContain("todo -> in_progress");

        const t1DoneInvalid = runCoop(tempRoot, ["transition", "task", "T-1", "done"]);
        expect(t1DoneInvalid.code).not.toBe(0);
        expect(t1DoneInvalid.output).toContain("Invalid transition in_progress -> done");

        const t1InReview = runCoop(tempRoot, ["transition", "task", "T-1", "in_review"]);
        assertSuccess(t1InReview);
        expect(t1InReview.output).toContain("in_progress -> in_review");

        const t1Done = runCoop(tempRoot, ["transition", "task", "T-1", "done"]);
        assertSuccess(t1Done);
        expect(t1Done.output).toContain("in_review -> done");

        const nextAfterDone = runCoop(tempRoot, ["graph", "next"]);
        assertSuccess(nextAfterDone);
        expect(nextAfterDone.output).toMatch(/\nT-2\s+Task T-2\s+/);
        expect(nextAfterDone.output).toMatch(/\nT-3\s+Task T-3\s+/);
        expect(nextAfterDone.output).not.toMatch(/\nT-4\s+Task T-4\s+/);
        expect(nextAfterDone.output).not.toMatch(/\nT-5\s+Task T-5\s+/);

        const createCycleTask = runCoop(tempRoot, [
          "create",
          "task",
          "--id",
          "T-6",
          "--title",
          "Task T-6",
          "--type",
          "feature",
          "--status",
          "todo",
          "--track",
          "backend",
          "--priority",
          "p2",
          "--body",
          "Body for T-6",
        ]);
        assertSuccess(createCycleTask);
        expect(fs.existsSync(path.join(tempRoot, ".coop", "tasks", "T-6.md"))).toBe(true);
        setDependsOn(tempRoot, "T-6", ["T-6"]);

        const validateCycle = runCoop(tempRoot, ["graph", "validate"]);
        expect(validateCycle.code).not.toBe(0);
        expect(validateCycle.output).toContain("Dependency cycle detected");
      } finally {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      }
    },
    120_000,
  );

  it("supports short create commands with positional title and defaults", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-create-short-"));
    try {
      const init = runCoop(tempRoot, ["init"]);
      assertSuccess(init);

      const createIdea = runCoop(tempRoot, ["create", "idea", "subscribe page"]);
      assertSuccess(createIdea);

      const ideaDir = path.join(tempRoot, ".coop", "ideas");
      const ideaFiles = fs.readdirSync(ideaDir).filter((entry) => entry.endsWith(".md"));
      expect(ideaFiles.length).toBe(1);

      const ideaFilePath = path.join(ideaDir, ideaFiles[0] ?? "");
      const ideaContent = fs.readFileSync(ideaFilePath, "utf8");
      expect(ideaContent).toMatch(/title:\s*["']?subscribe page["']?/);
      expect(ideaFiles[0]).toMatch(/^IDEA-[A-Z0-9]+-\d{6}-[A-Z0-9]+\.md$/);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("uses distributed non-sequential task IDs by default", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-id-strategy-"));
    try {
      const init = runCoop(tempRoot, ["init"]);
      assertSuccess(init);

      assertSuccess(runCoop(tempRoot, ["create", "task", "first task"]));
      assertSuccess(runCoop(tempRoot, ["create", "task", "second task"]));

      const taskDir = path.join(tempRoot, ".coop", "tasks");
      const taskFiles = fs.readdirSync(taskDir).filter((entry) => entry.endsWith(".md"));
      expect(taskFiles.length).toBe(2);

      const ids = taskFiles.map((entry) => entry.replace(/\.md$/i, ""));
      expect(new Set(ids).size).toBe(2);
      for (const id of ids) {
        expect(id).toMatch(/^PM-[A-Z0-9]+-\d{6}-[A-Z0-9]+$/);
        expect(id).not.toMatch(/^PM-\d+$/);
      }
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("prints concise errors and stores stack traces in log", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-error-log-"));
    try {
      const init = runCoop(tempRoot, ["init"]);
      assertSuccess(init);

      const failed = runCoop(tempRoot, ["transition", "task", "PM-MISSING", "done"]);
      expect(failed.code).not.toBe(0);
      expect(failed.output).toContain("[COOP] Task 'PM-MISSING' not found.");
      expect(failed.output).toContain("stack trace saved:");
      expect(failed.output).not.toMatch(/\n\s*at\s+/);

      const last = runCoop(tempRoot, ["log", "--last"]);
      assertSuccess(last);
      expect(last.output).toContain("Task 'PM-MISSING' not found.");

      const verbose = runCoop(tempRoot, ["log", "--last", "--verbose"]);
      assertSuccess(verbose);
      expect(verbose.output).toMatch(/\n\s*at\s+/);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
