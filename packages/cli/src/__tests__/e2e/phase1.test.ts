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
  return runWithOptions(command, args, cwd);
}

function runWithOptions(
  command: string,
  args: string[],
  cwd: string,
  options: { input?: string } = {},
): CommandResult {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    input: options.input,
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

function runCoopBin(cwd: string, args: string[]): CommandResult {
  return run(process.execPath, [path.join(WORKSPACE_ROOT, "packages", "cli", "bin", "coop.js"), ...args], cwd);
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

function normalizeProjectId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

function setDependsOn(repoDir: string, taskId: string, dependsOn: string[]): void {
  const filePath = path.join(coopProjectDir(repoDir), "tasks", `${taskId}.md`);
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
    if (fs.existsSync(CLI_DIST_ENTRY)) {
      return;
    }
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
          ".coop/projects",
          ".coop/.gitignore",
          ".coop/.ignore",
          ".coop/config.yml",
        ];
        for (const relativePath of requiredPaths) {
          expect(fs.existsSync(path.join(tempRoot, relativePath)), `Missing ${relativePath}`).toBe(true);
        }
        const projectRoot = coopProjectDir(tempRoot);
        const projectRelativePaths = [
          "ideas",
          "tasks",
          "tracks",
          "deliveries",
          "resources",
          "templates",
          "plugins",
          "hooks",
          "runs",
          "decisions",
          "history/tasks",
          "history/deliveries",
          ".index",
          "config.yml",
          "schema-version",
          "templates/task.md",
          "templates/idea.md",
        ];
        for (const relativePath of projectRelativePaths) {
          expect(fs.existsSync(path.join(projectRoot, relativePath)), `Missing ${relativePath}`).toBe(true);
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
        expect(fs.existsSync(path.join(coopProjectDir(tempRoot), "tasks", "T-6.md"))).toBe(true);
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

      const ideaDir = path.join(coopProjectDir(tempRoot), "ideas");
      const ideaFiles = fs.readdirSync(ideaDir).filter((entry) => entry.endsWith(".md"));
      expect(ideaFiles.length).toBe(1);

      const ideaFilePath = path.join(ideaDir, ideaFiles[0] ?? "");
      const ideaContent = fs.readFileSync(ideaFilePath, "utf8");
      expect(ideaContent).toMatch(/title:\s*["']?subscribe page["']?/);
      expect(ideaFiles[0]).toBe("IDEA-SUBS-PAGE-1.md");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("creates an idea from a YAML draft file", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-idea-from-file-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));

      const draftPath = path.join(tempRoot, "idea-draft.yml");
      fs.writeFileSync(
        draftPath,
        [
          'title: "Payments launch plan"',
          'author: "pkvsi"',
          'source: "planning"',
          'status: "exploring"',
          "tags:",
          '  - "payments"',
          '  - "mvp"',
          'body: |',
          '  ## Objective',
          '  Capture the payments rollout plan.',
        ].join("\n"),
        "utf8",
      );

      const created = runCoop(tempRoot, ["create", "idea", "--from-file", draftPath]);
      assertSuccess(created);
      expect(created.output).toContain("[COOP] created 1 idea file");

      const ideaFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "ideas")).filter((entry) => entry.endsWith(".md"));
      expect(ideaFiles.length).toBe(1);
      const ideaContent = fs.readFileSync(path.join(coopProjectDir(tempRoot), "ideas", ideaFiles[0] ?? ""), "utf8");
      expect(ideaContent).toContain("title: Payments launch plan");
      expect(ideaContent).toContain("author: pkvsi");
      expect(ideaContent).toContain("status: exploring");
      expect(ideaContent).toContain("source: planning");
      expect(ideaContent).toContain("  - payments");
      expect(ideaContent).toContain("## Objective");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("creates an idea from stdin markdown frontmatter", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-idea-stdin-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));

      const draftInput = [
        "---",
        'title: "Invite flow discovery"',
        'author: "pkvsi"',
        'source: "discovery"',
        'status: "captured"',
        "tags:",
        '  - "auth"',
        "---",
        "",
        "## Objective",
        "Capture invite flow questions.",
        "",
      ].join("\n");

      const created = runWithOptions(process.execPath, [CLI_DIST_ENTRY, "create", "idea", "--stdin"], tempRoot, {
        input: draftInput,
      });
      assertSuccess(created);
      expect(created.output).toContain("[COOP] created 1 idea file");

      const ideaFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "ideas")).filter((entry) => entry.endsWith(".md"));
      expect(ideaFiles.length).toBe(1);
      const ideaContent = fs.readFileSync(path.join(coopProjectDir(tempRoot), "ideas", ideaFiles[0] ?? ""), "utf8");
      expect(ideaContent).toContain("title: Invite flow discovery");
      expect(ideaContent).toContain("author: pkvsi");
      expect(ideaContent).toContain("source: discovery");
      expect(ideaContent).toContain("status: captured");
      expect(ideaContent).toContain("## Objective");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("runs through the packaged bin launcher", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-bin-launcher-"));
    try {
      const help = runCoopBin(tempRoot, ["--help"]);
      assertSuccess(help);
      expect(help.output).toContain("Usage: coop");

      const init = runCoopBin(tempRoot, ["init"]);
      assertSuccess(init);
      expect(fs.existsSync(path.join(tempRoot, ".coop", "config.yml"))).toBe(true);
      expect(fs.existsSync(path.join(coopProjectDir(tempRoot), "config.yml"))).toBe(true);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("uses repo folder defaults for init --yes", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-init-yes-"));
    try {
      const init = runCoop(tempRoot, ["init", "--yes"]);
      assertSuccess(init);

      const projectRoot = coopProjectDir(tempRoot);
      const config = fs.readFileSync(path.join(projectRoot, "config.yml"), "utf8");
      const repoName = path.basename(tempRoot);
      expect(config).toContain(`name: ${JSON.stringify(repoName)}`);
      expect(config).toContain(`id: "${normalizeProjectId(repoName)}"`);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("supports explicit init identity flags", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-init-flags-"));
    try {
      const init = runCoop(tempRoot, [
        "init",
        "--name",
        "Web App",
        "--id",
        "webapp",
        "--aliases",
        "heypkv,frontend",
      ]);
      assertSuccess(init);
      expect(init.output).toContain("Project: webapp");
      expect(init.output).toContain("ID naming: <TYPE>-<TITLE16>-<SEQ>");

      const projectRoot = coopProjectDir(tempRoot);
      const config = fs.readFileSync(path.join(projectRoot, "config.yml"), "utf8");
      expect(config).toContain('name: "Web App"');
      expect(config).toContain('id: "webapp"');
      expect(config).toContain('- "heypkv"');
      expect(config).toContain('- "frontend"');
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("uses semantic title-based task IDs by default", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-id-strategy-"));
    try {
      const init = runCoop(tempRoot, ["init"]);
      assertSuccess(init);

      assertSuccess(runCoop(tempRoot, ["create", "task", "first task"]));
      assertSuccess(runCoop(tempRoot, ["create", "task", "second task"]));

      const taskDir = path.join(coopProjectDir(tempRoot), "tasks");
      const taskFiles = fs.readdirSync(taskDir).filter((entry) => entry.endsWith(".md"));
      expect(taskFiles.length).toBe(2);

      const ids = taskFiles.map((entry) => entry.replace(/\.md$/i, ""));
      expect(new Set(ids).size).toBe(2);
      expect(ids).toContain("TASK-FIRS-TASK-1");
      expect(ids).toContain("TASK-SECO-TASK-1");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("explains naming templates and previews semantic IDs", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-naming-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init", "--yes"]));

      const naming = runCoop(tempRoot, ["naming"]);
      assertSuccess(naming);
      expect(naming.output).toContain("Current template: <TYPE>-<TITLE16>-<SEQ>");
      expect(naming.output).toContain("Preview (<TYPE>-<TITLE16>-<SEQ>): IDEA-NATU-LANG-COOP-1");

      const preview = runCoop(tempRoot, [
        "naming",
        "preview",
        "Natural-language COOP command recommender",
        "--entity",
        "idea",
      ]);
      assertSuccess(preview);
      expect(preview.output.trim()).toBe("IDEA-NATU-LANG-COOP-1");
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

  it("supports alias add/list/resolve and wildcard search", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-alias-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));
      assertSuccess(runCoop(tempRoot, ["create", "task", "payments api"]));

      const taskFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "tasks")).filter((entry) => entry.endsWith(".md"));
      expect(taskFiles.length).toBe(1);
      const taskId = taskFiles[0]?.replace(/\.md$/i, "") ?? "";
      expect(taskId.length).toBeGreaterThan(0);

      const aliasAdd = runCoop(tempRoot, ["alias", taskId, "PAY_UPI", "FOOD_RECEP-1"]);
      assertSuccess(aliasAdd);
      expect(aliasAdd.output).toContain("PAY.UPI");
      expect(aliasAdd.output).toContain("FOOD.RECEP-1");

      const listAlias = runCoop(tempRoot, ["list", "alias", "PAY*"]);
      assertSuccess(listAlias);
      expect(listAlias.output).toContain("PAY.UPI");
      expect(listAlias.output).toContain(taskId);

      const showByAlias = runCoop(tempRoot, ["show", "task", "PAY_UPI"]);
      assertSuccess(showByAlias);
      expect(showByAlias.output).toContain(`Task: ${taskId}`);

      const transitionByAlias = runCoop(tempRoot, ["transition", "task", "PAY_UPI", "in_progress"]);
      assertSuccess(transitionByAlias);
      expect(transitionByAlias.output).toContain(`${taskId}: todo -> in_progress`);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it(
    "supports config index.data yaml|json for alias index files",
    () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-alias-index-format-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));
      assertSuccess(runCoop(tempRoot, ["create", "task", "index format task"]));

      const taskFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "tasks")).filter((entry) => entry.endsWith(".md"));
      const taskId = taskFiles[0]?.replace(/\.md$/i, "") ?? "";
      assertSuccess(runCoop(tempRoot, ["alias", taskId, "PAY_UPI"]));

      const yamlPath = path.join(coopProjectDir(tempRoot), ".index", "aliases.yml");
      const jsonPath = path.join(coopProjectDir(tempRoot), ".index", "aliases.json");
      expect(fs.existsSync(yamlPath)).toBe(true);
      expect(fs.existsSync(jsonPath)).toBe(false);

      const setJson = runCoop(tempRoot, ["config", "index.data", "json"]);
      assertSuccess(setJson);
      expect(setJson.output).toContain("index.data=json");
      expect(fs.existsSync(jsonPath)).toBe(true);
      expect(fs.existsSync(yamlPath)).toBe(false);

      const setYaml = runCoop(tempRoot, ["config", "index.data", "yaml"]);
      assertSuccess(setYaml);
      expect(setYaml.output).toContain("index.data=yaml");
      expect(fs.existsSync(yamlPath)).toBe(true);
      expect(fs.existsSync(jsonPath)).toBe(false);
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
    },
    10_000,
  );

  it("supports configurable id.naming templates including <SEQ>", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-id-naming-config-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));
      assertSuccess(runCoop(tempRoot, ["config", "id.naming", "<TRACK>-<SEQ>"]));

      assertSuccess(runCoop(tempRoot, ["create", "task", "Food one", "--track", "food"]));
      assertSuccess(runCoop(tempRoot, ["create", "task", "Food two", "--track", "food"]));
      assertSuccess(runCoop(tempRoot, ["create", "task", "Pay one", "--track", "pay"]));

      const taskFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "tasks")).filter((entry) => entry.endsWith(".md"));
      expect(taskFiles).toContain("FOOD-1.md");
      expect(taskFiles).toContain("FOOD-2.md");
      expect(taskFiles).toContain("PAY-1.md");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("creates a task from a YAML draft file", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-create-from-file-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));

      const draftPath = path.join(tempRoot, "task-draft.yml");
      fs.writeFileSync(
        draftPath,
        [
          'title: "Billing contract alignment"',
          'type: "feature"',
          'status: "todo"',
          'track: "mvp"',
          'priority: "p1"',
          "depends_on:",
          '  - "DEP-2"',
          "acceptance:",
          '  - "Backend billing contract documented"',
          "tests_required:",
          '  - "Contract fixture coverage added"',
          "origin:",
          "  authority_refs:",
          '    - "docs/webapp-mvp-plan.md#billing"',
          'body: |',
          '  ## Objective',
          '  Align billing contract expectations.',
        ].join("\n"),
        "utf8",
      );

      const created = runCoop(tempRoot, ["create", "task", "--from-file", draftPath]);
      assertSuccess(created);
      expect(created.output).toContain("[COOP] created 1 task file(s)");

      const taskFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "tasks")).filter((entry) => entry.endsWith(".md"));
      expect(taskFiles.length).toBe(1);
      const taskContent = fs.readFileSync(path.join(coopProjectDir(tempRoot), "tasks", taskFiles[0] ?? ""), "utf8");
      expect(taskContent).toContain("title: Billing contract alignment");
      expect(taskContent).toContain("track: mvp");
      expect(taskContent).toContain("  - Backend billing contract documented");
      expect(taskContent).toContain("  - Contract fixture coverage added");
      expect(taskContent).toContain("    - docs/webapp-mvp-plan.md#billing");
      expect(taskContent).toContain("## Objective");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });

  it("creates a task from stdin markdown frontmatter", () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-create-stdin-"));
    try {
      assertSuccess(runCoop(tempRoot, ["init"]));

      const draftInput = [
        "---",
        'title: "Auth contract discovery"',
        'type: "spike"',
        'status: "todo"',
        'track: "mvp"',
        'priority: "p0"',
        "acceptance:",
        '  - "Open questions listed"',
        "tests_required:",
        '  - "No tests; discovery only"',
        "origin:",
        "  authority_refs:",
        '    - "docs/webapp-mvp-plan.md#auth"',
        "---",
        "",
        "## Objective",
        "Map the auth contract surface.",
        "",
      ].join("\n");

      const created = runWithOptions(process.execPath, [CLI_DIST_ENTRY, "create", "task", "--stdin"], tempRoot, {
        input: draftInput,
      });
      assertSuccess(created);
      expect(created.output).toContain("[COOP] created 1 task file(s)");

      const taskFiles = fs.readdirSync(path.join(coopProjectDir(tempRoot), "tasks")).filter((entry) => entry.endsWith(".md"));
      expect(taskFiles.length).toBe(1);
      const taskContent = fs.readFileSync(path.join(coopProjectDir(tempRoot), "tasks", taskFiles[0] ?? ""), "utf8");
      expect(taskContent).toContain("title: Auth contract discovery");
      expect(taskContent).toContain("type: spike");
      expect(taskContent).toContain("priority: p0");
      expect(taskContent).toContain("  - Open questions listed");
      expect(taskContent).toContain("    - docs/webapp-mvp-plan.md#auth");
      expect(taskContent).toContain("## Objective");
    } finally {
      fs.rmSync(tempRoot, { recursive: true, force: true });
    }
  });
});
