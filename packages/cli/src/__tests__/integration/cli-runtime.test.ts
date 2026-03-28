import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import util from "node:util";

import { afterEach, describe, expect, it } from "vitest";

import { runCli } from "../../index";
import { resolveCliLogFile } from "../../utils/logger";
import { parseTaskFile, parseYamlFile } from "@kitsy/coop-core";

type CliResult = {
  code: number;
  stdout: string;
  stderr: string;
  output: string;
};

const tempRoots: string[] = [];

function makeRepo(prefix: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  fs.mkdirSync(path.join(root, ".git", "hooks"), { recursive: true });
  return root;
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
  if (open !== 0 || close < 0) {
    throw new Error(`Invalid frontmatter in ${filePath}`);
  }

  const frontmatterLines = lines.slice(open + 1, close);
  const bodyLines = lines.slice(close + 1);
  const normalized: string[] = [];

  for (let i = 0; i < frontmatterLines.length; i += 1) {
    const line = frontmatterLines[i] ?? "";
    if (line.startsWith("depends_on:")) {
      while (i + 1 < frontmatterLines.length && /^\s+-\s+/.test(frontmatterLines[i + 1] ?? "")) {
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

  fs.writeFileSync(filePath, ["---", ...normalized, "---", ...bodyLines].join("\n"), "utf8");
}

function setTaskAssignee(repoDir: string, taskId: string, assignee: string): void {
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
    const line = frontmatterLines[i] ?? "";
    if (line.startsWith("assignee:")) {
      continue;
    }
    normalized.push(line);
  }

  const trackIndex = normalized.findIndex((line) => line.startsWith("track:"));
  if (trackIndex >= 0) {
    normalized.splice(trackIndex + 1, 0, `assignee: ${assignee}`);
  } else {
    normalized.push(`assignee: ${assignee}`);
  }
  fs.writeFileSync(filePath, ["---", ...normalized, "---", ...bodyLines].join("\n"), "utf8");
}

function enableAuthorization(repoDir: string): void {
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
      "  - id: dev1",
      "    hours_per_week: 40",
      "  - id: dev2",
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
      "      template: \"PLUGIN {{ task.id }} -> {{ event.to }} by {{ event.actor }}\"",
      "",
    ].join("\n"),
    "utf8",
  );
}

function setDefaultTrack(repoDir: string, track: string): void {
  const configPath = path.join(coopProjectDir(repoDir), "config.yml");
  const current = fs.readFileSync(configPath, "utf8");
  const updated = current.includes("\ndefaults:\n")
    ? current.replace(/\ndefaults:\n([\s\S]*?)(\n[a-z_][^:\n]*:|\s*$)/, (match, body: string, tail: string) => {
        if (/\n  track:/.test(`\n${body}`)) {
          return `\ndefaults:\n${body.replace(/\n  track:[^\n]*/g, `\n  track: ${track}`)}${tail}`;
        }
        return `\ndefaults:\n${body}  track: ${track}${tail}`;
      })
    : `${current.trimEnd()}\n\ndefaults:\n  track: ${track}\n`;
  fs.writeFileSync(configPath, updated, "utf8");
}

function writeRunLog(
  repoDir: string,
  runId: string,
  taskId: string,
  started: string,
  completed: string,
  durationSeconds: number,
): void {
  fs.writeFileSync(
    path.join(coopProjectDir(repoDir), "runs", `${runId}.yml`),
    [
      `id: ${runId}`,
      `task: ${taskId}`,
      "executor: mock",
      "status: completed",
      `started: ${started}`,
      `completed: ${completed}`,
      "steps:",
      "  - step: generate",
      "    action: generate",
      "    status: completed",
      `    started: ${started}`,
      `    completed: ${completed}`,
      `    duration_seconds: ${durationSeconds}`,
      "resources_consumed:",
      "  ai_tokens: 0",
      "  compute_minutes: 0",
      "  file_changes: 0",
      "",
    ].join("\n"),
    "utf8",
  );
}

async function runInRepo(repoRoot: string, args: string[]): Promise<CliResult> {
  const previousCwd = process.cwd();
  const previousArgv = [...process.argv];
  const previousExitCode = process.exitCode;
  const previousNamespace = process.env.COOP_ID_NAMESPACE;
  const stdout: string[] = [];
  const stderr: string[] = [];
  const originalLog = console.log;
  const originalError = console.error;
  const originalWarn = console.warn;

  console.log = (...values: unknown[]) => {
    stdout.push(util.format(...values));
  };
  console.error = (...values: unknown[]) => {
    stderr.push(util.format(...values));
  };
  console.warn = (...values: unknown[]) => {
    stderr.push(util.format(...values));
  };

  process.env.COOP_ID_NAMESPACE = "cli-tester";
  process.exitCode = 0;
  process.argv = ["node", "coop", ...args];
  process.chdir(repoRoot);

  try {
    await runCli(process.argv);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    console.warn = originalWarn;
    process.chdir(previousCwd);
    process.argv = previousArgv;
    process.env.COOP_ID_NAMESPACE = previousNamespace;
  }

  const code = process.exitCode ?? 0;
  process.exitCode = previousExitCode;

  const out = stdout.join("\n");
  const err = stderr.join("\n");
  return {
    code,
    stdout: out,
    stderr: err,
    output: [out, err].filter(Boolean).join("\n"),
  };
}

function assertSuccess(result: CliResult): void {
  expect(result.code, result.output).toBe(0);
}

afterEach(() => {
  while (tempRoots.length > 0) {
    const next = tempRoots.pop();
    if (!next) continue;
    fs.rmSync(next, { recursive: true, force: true });
  }
});

describe.sequential("CLI runtime", () => {
  it("runs implemented commands in-process for source-level coverage", async () => {
    const repoRoot = makeRepo("coop-cli-runtime-");
    tempRoots.push(repoRoot);

    const initialized = await runInRepo(repoRoot, ["init"]);
    assertSuccess(initialized);
    expect(initialized.output).toContain("coop help-ai --initial-prompt --strict");
    writeBackendResourceProfile(repoRoot);

    assertSuccess(
      await runInRepo(repoRoot, [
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
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "T-101",
        "--title",
        "Foundational API",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
        "--priority",
        "p1",
        "--acceptance",
        "Task is shown in readiness list,Task carries planning refs",
        "--tests-required",
        "CLI integration test",
        "--authority-ref",
        "docs/webapp-mvp-plan.md#backend",
        "--derived-ref",
        "docs/refinements/backend.md#task",
      ]),
    );
    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "T-102",
        "--title",
        "Webhook processing",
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
    setDependsOn(repoRoot, "T-102", ["T-101"]);

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "idea",
        "--id",
        "IDEA-101",
        "--body",
        "- Define signup form\n- Implement submission endpoint\n- Validate subscription flow",
        "Subscription page",
      ]),
    );
    const tasksBeforeFromIdea = fs.readdirSync(path.join(coopProjectDir(repoRoot), "tasks")).length;
    const fromIdea = await runInRepo(repoRoot, ["create", "task", "--from", "IDEA-101", "--ai"]);
    assertSuccess(fromIdea);
    expect(fromIdea.output).toContain("Linked");
    const tasksAfterFromIdea = fs.readdirSync(path.join(coopProjectDir(repoRoot), "tasks")).length;
    expect(tasksAfterFromIdea).toBeGreaterThan(tasksBeforeFromIdea);
    assertSuccess(await runInRepo(repoRoot, ["alias", "T-101", "PAY_UPI"]));
    assertSuccess(await runInRepo(repoRoot, ["list", "tasks"]));
    assertSuccess(await runInRepo(repoRoot, ["list", "ideas"]));
    assertSuccess(await runInRepo(repoRoot, ["list", "alias", "PAY*"]));
    assertSuccess(await runInRepo(repoRoot, ["show", "task", "PAY_UPI"]));
    const shownTask = await runInRepo(repoRoot, ["show", "task", "PAY_UPI"]);
    assertSuccess(shownTask);
    expect(shownTask.output).toContain("Acceptance:");
    expect(shownTask.output).toContain("Task is shown in readiness list");
    expect(shownTask.output).toContain("Tests Required:");
    expect(shownTask.output).toContain("docs/webapp-mvp-plan.md#backend");
    assertSuccess(await runInRepo(repoRoot, ["show", "idea", "IDEA-101"]));
    const ideaDraftFile = path.join(repoRoot, "idea-refine.yml");
    const refinedIdea = await runInRepo(repoRoot, [
      "refine",
      "idea",
      "IDEA-101",
      "--output-file",
      ideaDraftFile,
    ]);
    assertSuccess(refinedIdea);
    expect(refinedIdea.output).toContain("refinement draft created");
    expect(fs.existsSync(ideaDraftFile)).toBe(true);
    const applyIdeaDraft = await runInRepo(repoRoot, ["apply", "draft", "--from-file", ideaDraftFile]);
    assertSuccess(applyIdeaDraft);
    expect(applyIdeaDraft.output).toContain("applied draft");

    const taskRefineFile = path.join(repoRoot, "task-refine.yml");
    const refinedTask = await runInRepo(repoRoot, [
      "refine",
      "task",
      "PAY_UPI",
      "--output-file",
      taskRefineFile,
    ]);
    assertSuccess(refinedTask);
    expect(fs.existsSync(taskRefineFile)).toBe(true);
    const applyTaskDraft = await runInRepo(repoRoot, ["apply", "draft", "--from-file", taskRefineFile]);
    assertSuccess(applyTaskDraft);
    const shownRefinedTask = await runInRepo(repoRoot, ["show", "task", "PAY_UPI"]);
    assertSuccess(shownRefinedTask);
    expect(shownRefinedTask.output).toContain("Acceptance:");
    const runDry = await runInRepo(repoRoot, ["run", "task", "T-101", "--dry-run"]);
    assertSuccess(runDry);
    expect(runDry.output).toContain("\"task_id\": \"T-101\"");

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "delivery",
        "--id",
        "MVP",
        "--name",
        "MVP",
        "--target-date",
        "2026-12-31",
        "--profiles",
        "backend_team",
        "--scope",
        "T-101,T-102",
      ]),
    );
    assertSuccess(await runInRepo(repoRoot, ["graph", "validate"]));
    assertSuccess(await runInRepo(repoRoot, ["graph", "show"]));
    assertSuccess(await runInRepo(repoRoot, ["graph", "next", "--delivery", "MVP", "--today", "2026-03-10"]));
    assertSuccess(await runInRepo(repoRoot, ["graph", "critical-path", "MVP"]));
    assertSuccess(await runInRepo(repoRoot, ["plan", "delivery", "MVP", "--today", "2026-03-10"]));
    const whatIf = await runInRepo(repoRoot, ["plan", "delivery", "MVP", "--today", "2026-03-10", "--target", "2026-11-30"]);
    assertSuccess(whatIf);
    expect(whatIf.output).toContain("What-If Analysis");
    expect(whatIf.output).toContain("Metric");
    const monteCarlo = await runInRepo(repoRoot, [
      "plan",
      "delivery",
      "MVP",
      "--today",
      "2026-03-10",
      "--monte-carlo",
      "--iterations",
      "200",
    ]);
    assertSuccess(monteCarlo);
    expect(monteCarlo.output).toContain("Monte Carlo Forecast");
    assertSuccess(await runInRepo(repoRoot, ["plan", "capacity", "backend", "--today", "2026-03-10"]));
    assertSuccess(await runInRepo(repoRoot, ["view", "kanban"]));
    assertSuccess(await runInRepo(repoRoot, ["view", "timeline", "--delivery", "MVP", "--today", "2026-03-10"]));
    writeRunLog(repoRoot, "RUN-001", "T-101", "2026-03-10T09:00:00.000Z", "2026-03-10T11:00:00.000Z", 7200);
    writeRunLog(repoRoot, "RUN-002", "T-102", "2026-03-17T09:00:00.000Z", "2026-03-17T10:00:00.000Z", 3600);
    const velocity = await runInRepo(repoRoot, ["view", "velocity", "--today", "2026-03-18"]);
    assertSuccess(velocity);
    expect(velocity.output).toContain("Velocity:");
    const burndown = await runInRepo(repoRoot, ["view", "burndown", "--delivery", "MVP", "--today", "2026-03-18"]);
    assertSuccess(burndown);
    expect(burndown.output).toContain("Burndown:");
    const capacity = await runInRepo(repoRoot, ["view", "capacity", "--today", "2026-03-18"]);
    assertSuccess(capacity);
    expect(capacity.output).toContain("Capacity Heatmap");

    assertSuccess(await runInRepo(repoRoot, ["transition", "task", "PAY_UPI", "in_progress"]));
    assertSuccess(await runInRepo(repoRoot, ["transition", "task", "PAY_UPI", "in_review"]));
    assertSuccess(await runInRepo(repoRoot, ["transition", "task", "PAY_UPI", "done"]));

    assertSuccess(await runInRepo(repoRoot, ["config", "index.data", "json"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "index.data", "yaml"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "id.naming", "<TRACK>-<SEQ>"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "project.name", "Payments Platform"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "project.id", "payments-platform"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "project.aliases", "pay,ledger.master"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "ai.provider", "mock"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "ai.model", "mock-local"]));
    const configFile = fs.readFileSync(path.join(coopProjectDir(repoRoot), "config.yml"), "utf8");
    expect(configFile).toContain("name: Payments Platform");
    expect(configFile).toContain("id: payments-platform");
    expect(configFile).toContain("- pay");
    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "track",
        "--id",
        "billing",
        "--name",
        "Billing",
        "--profiles",
        "backend_team",
        "--max-wip",
        "6",
      ]),
    );
    assertSuccess(await runInRepo(repoRoot, ["create", "task", "Billing one", "--track", "billing"]));
    assertSuccess(await runInRepo(repoRoot, ["create", "task", "Billing two", "--track", "billing"]));
    assertSuccess(await runInRepo(repoRoot, ["migrate", "--dry-run", "--to", "2"]));

    assertSuccess(await runInRepo(repoRoot, ["list", "deliveries"]));
    assertSuccess(await runInRepo(repoRoot, ["show", "delivery", "MVP"]));
    const indexStatusBefore = await runInRepo(repoRoot, ["index", "status"]);
    assertSuccess(indexStatusBefore);
    expect(indexStatusBefore.output).toContain("index");
    assertSuccess(await runInRepo(repoRoot, ["index", "rebuild"]));
    const indexStatusVerbose = await runInRepo(repoRoot, ["index", "status", "--verbose"]);
    assertSuccess(indexStatusVerbose);
    expect(indexStatusVerbose.output).toContain("fresh");
    assertSuccess(await runInRepo(repoRoot, ["run"]));
    assertSuccess(await runInRepo(repoRoot, ["assign", "task", "T-101", "--to", "dev1", "--actor", "lead-user"]));
    assertSuccess(await runInRepo(repoRoot, ["index"]));
    assertSuccess(await runInRepo(repoRoot, ["status", "--today", "2026-03-10"]));
    assertSuccess(await runInRepo(repoRoot, ["ext"]));
  }, 30000);

  it("prints concise errors and supports log command output", async () => {
    const repoRoot = makeRepo("coop-cli-logs-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));
    const failed = await runInRepo(repoRoot, ["transition", "task", "TASK-MISSING", "done"]);
    expect(failed.code).toBe(1);
    expect(failed.output).toContain("[COOP] Task 'TASK-MISSING' not found.");
    expect(failed.output).toContain("stack trace saved:");

    const last = await runInRepo(repoRoot, ["log", "--last"]);
    assertSuccess(last);
    expect(last.output).toContain("Task 'TASK-MISSING' not found.");

    const verbose = await runInRepo(repoRoot, ["log", "--last", "--verbose"]);
    assertSuccess(verbose);
    expect(verbose.output).toMatch(/\n\s*at\s+/);
  });

  it("initializes a local workspace from a plain folder instead of writing into global COOP home", async () => {
    const fakeHomeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-home-root-"));
    const configuredCoopHome = path.join(fakeHomeRoot, ".coop");
    const plainRoot = path.join(fakeHomeRoot, "sandbox", "plain-folder");
    tempRoots.push(fakeHomeRoot);
    fs.mkdirSync(path.join(configuredCoopHome), { recursive: true });
    fs.writeFileSync(path.join(configuredCoopHome, "config.yml"), "version: 2\n", "utf8");
    fs.mkdirSync(plainRoot, { recursive: true });

    const previousHome = process.env.COOP_HOME;
    process.env.COOP_HOME = configuredCoopHome;

    try {
      const initialized = await runInRepo(plainRoot, ["init", "--yes"]);
      assertSuccess(initialized);
      expect(initialized.output).toContain(`- Root: ${plainRoot}`);
      expect(fs.existsSync(path.join(plainRoot, ".coop", "config.yml"))).toBe(true);
      expect(fs.existsSync(path.join(plainRoot, ".coop", "projects"))).toBe(true);

      const createdTask = await runInRepo(plainRoot, ["create", "task", "hello"]);
      assertSuccess(createdTask);
      expect(createdTask.output).toContain("TASK-HELLO-1.md");
      expect(createdTask.output).not.toContain("UNASSIGNED");
    } finally {
      if (previousHome === undefined) {
        delete process.env.COOP_HOME;
      } else {
        process.env.COOP_HOME = previousHome;
      }
    }
  });

  it("writes fallback logs into the global COOP home when outside a workspace", async () => {
    const outsideRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-cli-home-"));
    const homeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-home-"));
    tempRoots.push(outsideRoot, homeRoot);
    const previousHome = process.env.COOP_HOME;
    process.env.COOP_HOME = homeRoot;

    try {
      const failed = await runInRepo(outsideRoot, ["transition", "task", "TASK-MISSING", "done"]);
      expect(failed.code).toBe(1);

      const logFile = resolveCliLogFile(outsideRoot);
      expect(logFile).toBe(path.join(homeRoot, "logs", "cli.log"));
      expect(fs.existsSync(logFile)).toBe(true);
      expect(fs.readFileSync(logFile, "utf8")).toContain("TASK-MISSING");
    } finally {
      if (previousHome === undefined) {
        delete process.env.COOP_HOME;
      } else {
        process.env.COOP_HOME = previousHome;
      }
    }
  });

  it("fires plugin triggers on task transition events", async () => {
    const repoRoot = makeRepo("coop-cli-plugins-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));
    writeConsolePlugin(repoRoot);
    assertSuccess(
      await runInRepo(repoRoot, [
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
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "PLUG-101",
        "--title",
        "Plugin transition",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
      ]),
    );

    const transitioned = await runInRepo(repoRoot, ["transition", "task", "PLUG-101", "in_progress", "--actor", "alice"]);
    assertSuccess(transitioned);
    expect(transitioned.output).toContain("[COOP][plugin:console-log] PLUGIN PLUG-101 -> in_progress by alice");

    const logPath = path.join(coopProjectDir(repoRoot), "runs", "plugin-events.log");
    expect(fs.existsSync(logPath)).toBe(true);
    const log = fs.readFileSync(logPath, "utf8");
    expect(log).toContain("\"plugin_id\":\"console-log\"");
    expect(log).toContain("\"success\":true");
  });

  it("supports next, pick, and start task workflows", async () => {
    const repoRoot = makeRepo("coop-cli-taskflow-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));
    writeBackendResourceProfile(repoRoot);
    setDefaultTrack(repoRoot, "backend");

    assertSuccess(
      await runInRepo(repoRoot, [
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
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "FLOW-101",
        "--title",
        "Top ready task",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
        "--priority",
        "p0",
        "--acceptance",
        "Top task selected first",
      ]),
    );
    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "FLOW-102",
        "--title",
        "Blocked follow-up task",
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
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "FLOW-103",
        "--title",
        "Explicit start task",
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
    setDependsOn(repoRoot, "FLOW-102", ["FLOW-101"]);

    const nextTask = await runInRepo(repoRoot, ["next"]);
    assertSuccess(nextTask);
    expect(nextTask.output).toContain("Selected task: FLOW-101");
    expect(nextTask.output).toContain("Track: backend");
    expect(nextTask.output).toContain("Top task selected first");

    const picked = await runInRepo(repoRoot, ["pick", "--claim", "--actor", "dev1", "--user", "lead-user"]);
    assertSuccess(picked);
    expect(picked.output).toContain("Selected task: FLOW-101");
    expect(picked.output).toContain("Assigned FLOW-101: - -> dev1");
    expect(picked.output).toContain("Updated FLOW-101: todo -> in_progress");

    const pickedTask = await runInRepo(repoRoot, ["show", "task", "FLOW-101"]);
    assertSuccess(pickedTask);
    expect(pickedTask.output).toContain("Status: in_progress");
    expect(pickedTask.output).toContain("Assignee: dev1");

    const pickedTaskBare = await runInRepo(repoRoot, ["show", "FLOW-101"]);
    assertSuccess(pickedTaskBare);
    expect(pickedTaskBare.output).toContain("Status: in_progress");
    expect(pickedTaskBare.output).toContain("Assignee: dev1");

    const started = await runInRepo(repoRoot, ["start", "FLOW-103", "--claim", "--actor", "dev2", "--user", "lead-user"]);
    assertSuccess(started);
    expect(started.output).toContain("Selected task: FLOW-103");
    expect(started.output).toContain("Assigned FLOW-103: - -> dev2");
    expect(started.output).toContain("Updated FLOW-103: todo -> in_progress");
  });

  it("prints AI-oriented help in text and json formats", async () => {
    const repoRoot = makeRepo("coop-cli-help-ai-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));
    assertSuccess(await runInRepo(repoRoot, ["config", "artifacts.dir", "docs/agent-artifacts"]));

    const text = await runInRepo(repoRoot, ["help-ai"]);
    assertSuccess(text);
    expect(text.output).toContain("COOP AI Help");
    expect(text.output).toContain("Fast agent handoff:");
    expect(text.output).toContain("coop refine task PM-101");
    expect(text.output).toContain("coop-mcp --repo C:/path/to/repo");
    expect(text.output).toContain("coop create task --title \"Lock auth contract\" --track MVP --delivery MVP");
    expect(text.output).toContain("coop create track MVP");
    expect(text.output).toContain("coop update PM-101 --track MVP --delivery MVP");
    expect(text.output).toContain("coop list tracks");
    expect(text.output).toContain("coop list deliveries");
    expect(text.output).toContain("Allowed Lifecycle Commands");
    expect(text.output).toContain("Artifact Policy");

    const json = await runInRepo(repoRoot, ["help-ai", "--format", "json"]);
    assertSuccess(json);
    const parsed = JSON.parse(json.stdout) as {
      command_groups: Array<{ name: string }>;
      allowed_lifecycle_commands: string[];
      lifecycle_requirements: string[];
      artifact_policy: { config_key: string; default_dir: string };
      post_execution_rules: string[];
    };
    expect(parsed.command_groups.some((group) => group.name === "Execute And Integrate")).toBe(true);
    expect(parsed.allowed_lifecycle_commands).toContain("coop complete task <id>");
    expect(parsed.lifecycle_requirements.some((entry) => entry.includes("requires the task to already be `in_review`"))).toBe(true);
    expect(parsed.artifact_policy.config_key).toBe("artifacts.dir");
    expect(parsed.post_execution_rules.some((entry) => entry.includes("stop and wait"))).toBe(true);

    const transitions = await runInRepo(repoRoot, ["help-ai", "--state-transitions", "--format", "json"]);
    assertSuccess(transitions);
    const parsedTransitions = JSON.parse(transitions.stdout) as {
      topic: string;
      allowed_lifecycle_commands: string[];
      lifecycle_requirements: string[];
      warnings: string[];
    };
    expect(parsedTransitions.topic).toBe("state-transitions");
    expect(parsedTransitions.allowed_lifecycle_commands).toContain("coop complete task <id>");
    expect(parsedTransitions.lifecycle_requirements.some((entry) => entry.includes("in_review"))).toBe(true);
    expect(parsedTransitions.warnings.some((entry) => entry.includes("Quote exact COOP command names"))).toBe(true);

    const artifacts = await runInRepo(repoRoot, ["help-ai", "--artifacts", "--format", "markdown"]);
    assertSuccess(artifacts);
    expect(artifacts.output).toContain("COOP AI Help: Artifacts");
    expect(artifacts.output).toContain("Config key: `artifacts.dir`");
    expect(artifacts.output).toContain("Do not invent ad hoc artifact paths");

    const postExecution = await runInRepo(repoRoot, ["help-ai", "--post-execution"]);
    assertSuccess(postExecution);
    expect(postExecution.output).toContain("COOP AI Help: Post Execution");
    expect(postExecution.output).toContain("Do not auto-start a second task");

    const prompt = await runInRepo(repoRoot, [
      "help-ai",
      "--initial-prompt",
      "--strict",
      "--repo",
      repoRoot,
      "--delivery",
      "MVP",
      "--command",
      "coop.cmd",
    ]);
    assertSuccess(prompt);
    expect(prompt.output).toContain("C:\\");
    expect(prompt.output).toContain("coop.cmd help-ai --format markdown");
    expect(prompt.output).toContain("coop.cmd graph next --delivery MVP");
    expect(prompt.output).toContain("Artifact directory: docs/agent-artifacts");
    expect(prompt.output).toContain("Write any contract-review, audit, or planning artifact under `docs/agent-artifacts`");
    expect(prompt.output).toContain("coop.cmd help-ai --selection --format markdown");
    expect(prompt.output).toContain("coop.cmd help-ai --state-transitions --format markdown");
    expect(prompt.output).toContain("coop.cmd help-ai --artifacts --format markdown");
    expect(prompt.output).toContain("coop.cmd help-ai --post-execution --format markdown");
    expect(prompt.output).toContain("Do not create, edit, move, or normalize files directly inside `.coop/`");
    expect(prompt.output).toContain("Do not switch to another task unless COOP state changes");
    expect(prompt.output).toContain("use `coop review task <id>` before `coop complete task <id>`");
    expect(prompt.output).toContain("stop and wait for user confirmation before picking another task");
  });

  it("supports lifecycle shortcut commands for task transitions", async () => {
    const repoRoot = makeRepo("coop-cli-lifecycle-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));
    assertSuccess(
      await runInRepo(repoRoot, [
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
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-101",
        "--title",
        "Lifecycle shortcut task",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
      ]),
    );

    const start = await runInRepo(repoRoot, ["start", "task", "LIFE-101"]);
    assertSuccess(start);
    expect(start.output).toContain("Updated LIFE-101: todo -> in_progress");

    const review = await runInRepo(repoRoot, ["review", "task", "LIFE-101"]);
    assertSuccess(review);
    expect(review.output).toContain("Updated LIFE-101: in_progress -> in_review");

    const blockFromReview = await runInRepo(repoRoot, ["block", "LIFE-101"]);
    assertSuccess(blockFromReview);
    expect(blockFromReview.output).toContain("Updated LIFE-101: in_review -> blocked");

    const unblockFromReview = await runInRepo(repoRoot, ["unblock", "LIFE-101"]);
    assertSuccess(unblockFromReview);
    expect(unblockFromReview.output).toContain("Updated LIFE-101: blocked -> todo");

    const customTransition = await runInRepo(
      repoRoot,
      ["config", "workflow.task-transitions.todo", "in_progress,blocked,canceled,done"],
    );
    assertSuccess(customTransition);
    expect(customTransition.output).toContain("workflow.task-transitions.todo=in_progress,blocked,canceled,done");

    const directDone = await runInRepo(repoRoot, ["transition", "task", "LIFE-101", "done"]);
    assertSuccess(directDone);
    expect(directDone.output).toContain("Updated LIFE-101: todo -> done");

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-103",
        "--title",
        "Lifecycle complete task",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
      ]),
    );
    const startComplete = await runInRepo(repoRoot, ["start", "task", "LIFE-103"]);
    assertSuccess(startComplete);
    const reviewComplete = await runInRepo(repoRoot, ["review", "task", "LIFE-103"]);
    assertSuccess(reviewComplete);
    const complete = await runInRepo(repoRoot, ["complete", "task", "LIFE-103"]);
    assertSuccess(complete);
    expect(complete.output).toContain("Updated LIFE-103: in_review -> done");

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-102",
        "--title",
        "Blocked task",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
      ]),
    );

    const block = await runInRepo(repoRoot, ["block", "task", "LIFE-102"]);
    assertSuccess(block);
    expect(block.output).toContain("Updated LIFE-102: todo -> blocked");

    const resume = await runInRepo(repoRoot, ["start", "task", "LIFE-102"]);
    assertSuccess(resume);
    expect(resume.output).toContain("Updated LIFE-102: blocked -> in_progress");
    expect(resume.output).not.toContain("Auto-hop path:");

    const blockAgain = await runInRepo(repoRoot, ["block", "task", "LIFE-102"]);
    assertSuccess(blockAgain);
    expect(blockAgain.output).toContain("Updated LIFE-102: in_progress -> blocked");

    const unblock = await runInRepo(repoRoot, ["unblock", "task", "LIFE-102"]);
    assertSuccess(unblock);
    expect(unblock.output).toContain("Updated LIFE-102: blocked -> todo");

    const cancel = await runInRepo(repoRoot, ["cancel", "LIFE-102"]);
    assertSuccess(cancel);
    expect(cancel.output).toContain("Updated LIFE-102: todo -> canceled");

    const reopen = await runInRepo(repoRoot, ["reopen", "LIFE-102"]);
    assertSuccess(reopen);
    expect(reopen.output).toContain("Updated LIFE-102: canceled -> todo");

    const blockTaskNoun = await runInRepo(repoRoot, ["block", "task", "LIFE-102"]);
    assertSuccess(blockTaskNoun);
    expect(blockTaskNoun.output).toContain("Updated LIFE-102: todo -> blocked");

    const unblockTaskNoun = await runInRepo(repoRoot, ["unblock", "task", "LIFE-102"]);
    assertSuccess(unblockTaskNoun);
    expect(unblockTaskNoun.output).toContain("Updated LIFE-102: blocked -> todo");

    const workflowShow = await runInRepo(repoRoot, ["workflow", "transitions", "show", "blocked"]);
    assertSuccess(workflowShow);
    expect(workflowShow.output).toContain("blocked: todo, in_progress, canceled");

    const workflowRemove = await runInRepo(repoRoot, ["workflow", "transitions", "remove", "done", "blocked"]);
    assertSuccess(workflowRemove);
    expect(workflowRemove.output).toContain("done: todo, canceled");

    const workflowAdd = await runInRepo(repoRoot, ["workflow", "transitions", "add", "done", "blocked"]);
    assertSuccess(workflowAdd);
    expect(workflowAdd.output).toContain("done: todo, canceled, blocked");

    const deadEnd = await runInRepo(repoRoot, ["workflow", "transitions", "set", "blocked", ""]);
    expect(deadEnd.code).toBe(1);
    expect(deadEnd.output).toContain("Task status 'blocked' cannot have zero outbound transitions.");

    const workflowResetDoneDefault = await runInRepo(repoRoot, ["workflow", "transitions", "reset", "done"]);
    assertSuccess(workflowResetDoneDefault);
    const workflowResetCanceledDefault = await runInRepo(repoRoot, ["workflow", "transitions", "reset", "canceled"]);
    assertSuccess(workflowResetCanceledDefault);

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-105",
        "--title",
        "Direct done to blocked",
        "--type",
        "feature",
        "--status",
        "done",
        "--track",
        "backend",
      ]),
    );
    const directDoneBlock = await runInRepo(repoRoot, ["transition", "task", "LIFE-105", "blocked"]);
    assertSuccess(directDoneBlock);
    expect(directDoneBlock.output).toContain("Updated LIFE-105: done -> blocked");

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-107",
        "--title",
        "Direct lifecycle block without audit",
        "--type",
        "feature",
        "--status",
        "done",
        "--track",
        "backend",
      ]),
    );
    const directLifecycleBlock = await runInRepo(repoRoot, ["block", "task", "LIFE-107"]);
    assertSuccess(directLifecycleBlock);
    expect(directLifecycleBlock.output).toContain("Updated LIFE-107: done -> blocked");
    expect(directLifecycleBlock.output).not.toContain("Auto-hop path:");
    expect(directLifecycleBlock.output).not.toContain("Transition audit:");
    const noDirectAuditDir = path.join(coopProjectDir(repoRoot), "audits", "transitions", "LIFE-107");
    expect(fs.existsSync(noDirectAuditDir)).toBe(false);

    const workflowSetDone = await runInRepo(repoRoot, ["workflow", "transitions", "set", "done", "todo,canceled"]);
    assertSuccess(workflowSetDone);
    expect(workflowSetDone.output).toContain("done: todo, canceled");
    const workflowSetCanceled = await runInRepo(repoRoot, ["workflow", "transitions", "set", "canceled", "todo"]);
    assertSuccess(workflowSetCanceled);
    expect(workflowSetCanceled.output).toContain("canceled: todo");

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-104",
        "--title",
        "Done task with recovery block",
        "--type",
        "feature",
        "--status",
        "done",
        "--track",
        "backend",
      ]),
    );
    const autoHopBlock = await runInRepo(repoRoot, ["block", "task", "LIFE-104"]);
    assertSuccess(autoHopBlock);
    expect(autoHopBlock.output).toContain("Updated LIFE-104: done -> blocked");
    expect(autoHopBlock.output).toContain("Auto-hop path: done -> todo -> blocked");
    expect(autoHopBlock.output).toContain("Transition audit:");
    const auditDir = path.join(coopProjectDir(repoRoot), "audits", "transitions", "LIFE-104");
    const auditFiles = fs.readdirSync(auditDir).filter((entry) => entry.endsWith(".yml"));
    expect(auditFiles.length).toBe(1);
    const auditRaw = fs.readFileSync(path.join(auditDir, auditFiles[0]!), "utf8");
    expect(auditRaw).toContain("requested_command: block");
    expect(auditRaw).toContain("- done");
    expect(auditRaw).toContain("- todo");
    expect(auditRaw).toContain("- blocked");

    assertSuccess(
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "LIFE-106",
        "--title",
        "Ambiguous recovery block",
        "--type",
        "feature",
        "--status",
        "done",
        "--track",
        "backend",
      ]),
    );
    const workflowSetDoneAmbiguous = await runInRepo(repoRoot, ["workflow", "transitions", "set", "done", "todo,canceled"]);
    assertSuccess(workflowSetDoneAmbiguous);
    const workflowSetCanceledAmbiguous = await runInRepo(repoRoot, ["workflow", "transitions", "set", "canceled", "blocked"]);
    assertSuccess(workflowSetCanceledAmbiguous);
    const ambiguousBlock = await runInRepo(repoRoot, ["block", "task", "LIFE-106"]);
    expect(ambiguousBlock.code).toBe(1);
    expect(ambiguousBlock.output).toContain("No unique safe recovery path for done -> blocked.");
    expect(ambiguousBlock.output).toContain("done -> todo -> blocked");
    expect(ambiguousBlock.output).toContain("done -> canceled -> blocked");

    const badWorkflowConfig = await runInRepo(repoRoot, ["config", "workflow.task-transitions.blocked", ""]);
    expect(badWorkflowConfig.code).toBe(1);
    expect(badWorkflowConfig.output).toContain("Task status 'blocked' cannot have zero outbound transitions.");

    const workflowResetDone = await runInRepo(repoRoot, ["workflow", "transitions", "reset", "done"]);
    assertSuccess(workflowResetDone);
    expect(workflowResetDone.output).toContain("Reset workflow transition override for done.");

    const workflowResetAll = await runInRepo(repoRoot, ["workflow", "transitions", "reset", "--all"]);
    assertSuccess(workflowResetAll);
    expect(workflowResetAll.output).toContain("Reset all workflow transition overrides.");
  });

  it("supports user-local context, bare show, task updates, promote, search, and prompt generation", async () => {
    const repoRoot = makeRepo("coop-cli-v2-dx-");
    const homeRoot = fs.mkdtempSync(path.join(os.tmpdir(), "coop-home-v2-dx-"));
    tempRoots.push(repoRoot, homeRoot);
    const previousHome = process.env.COOP_HOME;
    process.env.COOP_HOME = homeRoot;

    try {
      assertSuccess(await runInRepo(repoRoot, ["init"]));
      writeBackendResourceProfile(repoRoot);

      assertSuccess(
        await runInRepo(repoRoot, [
          "create",
          "track",
          "--id",
          "planned-infra",
          "--name",
          "Planned Infra",
          "--profiles",
          "backend_team",
          "--max-wip",
          "6",
        ]),
      );
      assertSuccess(
        await runInRepo(repoRoot, [
          "create",
          "task",
          "--id",
          "UX-101",
          "--title",
          "Auth forms",
          "--type",
          "feature",
          "--status",
          "todo",
          "--track",
          "planned-infra",
          "--priority",
          "p2",
          "--acceptance",
          "Login works",
        ]),
      );
      assertSuccess(
        await runInRepo(repoRoot, [
          "create",
          "task",
          "--id",
          "UX-103",
          "--title",
          "Acceptance commas preserved",
          "--type",
          "feature",
          "--status",
          "todo",
          "--track",
          "planned-infra",
          "--acceptance",
          "Route list includes /login, /signup, and /forgot-password",
          "--acceptance",
          "Auth shell handles redirect fallback",
          "--tests-required",
          "integration, smoke wording stays intact",
          "--authority-ref",
          "docs/webapp-mvp-plan.md#auth,flows",
        ]),
      );
      assertSuccess(
        await runInRepo(repoRoot, [
          "create",
          "task",
          "--id",
          "UX-102",
          "--title",
          "Very long task title for truncation coverage in task listings",
          "--type",
          "feature",
          "--status",
          "todo",
          "--track",
          "planned-infra",
          "--priority",
          "p3",
        ]),
      );
      assertSuccess(
        await runInRepo(repoRoot, [
          "create",
          "delivery",
          "--id",
          "MVP",
          "--name",
          "MVP",
          "--target-date",
          "2026-12-31",
          "--profiles",
          "backend_team",
          "--scope",
          "UX-101,UX-102",
        ]),
      );
      assertSuccess(
        await runInRepo(repoRoot, [
          "create",
          "track",
          "--id",
          "mvp",
          "--name",
          "MVP",
          "--profiles",
          "backend_team",
          "--max-wip",
          "6",
        ]),
      );

      assertSuccess(await runInRepo(repoRoot, ["use", "track", "mvp"]));
      assertSuccess(await runInRepo(repoRoot, ["use", "delivery", "MVP"]));
      assertSuccess(await runInRepo(repoRoot, ["use", "version", "v2"]));

      const contextShown = await runInRepo(repoRoot, ["use", "show"]);
      assertSuccess(contextShown);
      expect(contextShown.output).toContain("Working Context:");
      expect(contextShown.output).toContain("- Track: mvp");
      expect(contextShown.output).toContain("- Delivery: mvp");
      expect(contextShown.output).toContain("- Version: v2");

      assertSuccess(
        await runInRepo(repoRoot, [
          "update",
          "task",
          "UX-101",
          "--add-delivery-track",
          "mvp",
          "--priority-in",
          "mvp:p0",
          "--add-fix-version",
          "v2",
          "--story-points",
          "3",
          "--planned-hours",
          "5",
          "--add-tag",
          "auth",
          "--tests-add",
          "Auth smoke test",
        ]),
      );
      assertSuccess(await runInRepo(repoRoot, ["comment", "UX-101", "--message", "Needs security pass"]));
      assertSuccess(await runInRepo(repoRoot, ["log-time", "UX-101", "--hours", "2", "--kind", "worked", "--note", "pairing"]));

      const shownTask = await runInRepo(repoRoot, ["show", "UX-101"]);
      assertSuccess(shownTask);
      expect(shownTask.output).toContain("Effective Priority: p0");
      expect(shownTask.output).toContain("Delivery Tracks: mvp");
      expect(shownTask.output).toContain("Fix Versions: v2");
      expect(shownTask.output).toContain("Story Points: 3");
      expect(shownTask.output).toContain("Needs security pass");
      expect(shownTask.output).toContain("pairing");

      const shownLiteralListTask = await runInRepo(repoRoot, ["show", "UX-103"]);
      assertSuccess(shownLiteralListTask);
      expect(shownLiteralListTask.output).toContain("Route list includes /login, /signup, and /forgot-password");
      expect(shownLiteralListTask.output).toContain("Auth shell handles redirect fallback");
      expect(shownLiteralListTask.output).toContain("integration, smoke wording stays intact");
      expect(shownLiteralListTask.output).toContain("docs/webapp-mvp-plan.md#auth,flows");

      const shownDelivery = await runInRepo(repoRoot, ["show", "MVP"]);
      assertSuccess(shownDelivery);
      expect(shownDelivery.output).toContain("Delivery: mvp");

      const nextTask = await runInRepo(repoRoot, ["next", "task"]);
      assertSuccess(nextTask);
      expect(nextTask.output).toContain("Selected task: UX-101");

      const prompt = await runInRepo(repoRoot, ["prompt", "task", "UX-101", "--format", "json"]);
      assertSuccess(prompt);
      const promptPayload = JSON.parse(prompt.stdout) as {
        task: { effective_priority: string; fix_versions: string[] };
        working_context: { version?: string };
      };
      expect(promptPayload.task.effective_priority).toBe("p0");
      expect(promptPayload.task.fix_versions).toContain("v2");
      expect(promptPayload.working_context.version).toBe("v2");

      const search = await runInRepo(repoRoot, ["search", "auth"]);
      assertSuccess(search);
      expect(search.output).toContain("UX-101");
      const searchOpen = await runInRepo(repoRoot, ["search", "truncation coverage", "--open"]);
      assertSuccess(searchOpen);
      expect(searchOpen.output).toContain("UX-102");

      const rename = await runInRepo(repoRoot, ["rename", "UX-101", "APPS-TRUTH-TABLE"]);
      assertSuccess(rename);
      expect(rename.output).toContain("Canonical id unchanged");
      const showByAlias = await runInRepo(repoRoot, ["show", "APPS-TRUTH-TABLE"]);
      assertSuccess(showByAlias);
      expect(showByAlias.output).toContain("Task: UX-101");

      const dryRun = await runInRepo(repoRoot, ["update", "UX-101", "--priority", "p1", "--dry-run"]);
      assertSuccess(dryRun);
      expect(dryRun.output).toContain("priority: p1");
      const afterDryRun = await runInRepo(repoRoot, ["show", "UX-101"]);
      assertSuccess(afterDryRun);
      expect(afterDryRun.output).toContain("Priority: p2");

      const acceptanceSet = await runInRepo(repoRoot, [
        "update",
        "UX-101",
        "--acceptance-set",
        "Route list includes /a, /b, and /c",
        "--acceptance-set",
        "Rollback path documented",
        "--tests-set",
        "Contract fixture test",
        "--tests-set",
        "Integration smoke",
      ]);
      assertSuccess(acceptanceSet);
      const afterAcceptanceSet = await runInRepo(repoRoot, ["show", "UX-101"]);
      assertSuccess(afterAcceptanceSet);
      expect(afterAcceptanceSet.output).toContain("Route list includes /a, /b, and /c");
      expect(afterAcceptanceSet.output).toContain("Rollback path documented");
      expect(afterAcceptanceSet.output).toContain("Contract fixture test");
      expect(afterAcceptanceSet.output).toContain("Integration smoke");
      expect(afterAcceptanceSet.output).not.toContain("Login works");
      expect(afterAcceptanceSet.output).not.toContain("Auth smoke test");

      const listSet = await runInRepo(repoRoot, [
        "update",
        "UX-101",
        "--authority-ref-set",
        "docs/spec.md#auth",
        "--authority-ref-set",
        "docs/plan.md#scope",
        "--deps-set",
        "UX-102",
        "--delivery-tracks-set",
        "mvp",
      ]);
      assertSuccess(listSet);
      const afterListSet = await runInRepo(repoRoot, ["show", "UX-101"]);
      assertSuccess(afterListSet);
      expect(afterListSet.output).toContain("docs/spec.md#auth");
      expect(afterListSet.output).toContain("docs/plan.md#scope");
      expect(afterListSet.output).toContain("Depends On: UX-102");

      const invalidTrack = await runInRepo(repoRoot, ["create", "task", "--id", "UX-199", "--title", "Bad track", "--track", "missing-track"]);
      expect(invalidTrack.code).toBe(1);
      expect(invalidTrack.output).toContain("Unknown track 'missing-track'");

      const invalidUseTrack = await runInRepo(repoRoot, ["use", "track", "missing-track"]);
      expect(invalidUseTrack.code).toBe(1);
      expect(invalidUseTrack.output).toContain("Unknown track 'missing-track'");

      assertSuccess(await runInRepo(repoRoot, ["promote", "task", "UX-102"]));
      const promotedRaw = fs.readFileSync(path.join(coopProjectDir(repoRoot), "tasks", "UX-102.md"), "utf8");
      expect(promotedRaw).toContain("promoted_at:");
      expect(promotedRaw).toContain("promoted_track: mvp");
      const promoted = await runInRepo(repoRoot, ["show", "task", "UX-102"]);
      assertSuccess(promoted);
      expect(promoted.output).toContain("Delivery Tracks: mvp");
      expect(promoted.output).toContain("\"mvp\": \"p0\"");
      expect(promoted.output).toContain("Fix Versions: v2");
      const nextAfterPromote = await runInRepo(repoRoot, ["next", "task", "--track", "mvp"]);
      assertSuccess(nextAfterPromote);
      expect(nextAfterPromote.output).toContain("Selected task: UX-102");

      const listScoped = await runInRepo(repoRoot, ["list", "tasks", "--track", "mvp", "--delivery", "MVP"]);
      assertSuccess(listScoped);
      expect(listScoped.output).toContain("UX-101");
      expect(listScoped.output).toContain("UX-102");
      expect(listScoped.output).toContain("Very long task title for tr...");
      expect(listScoped.output).not.toContain("Very long task title for truncation coverage in task listings");
      expect(listScoped.output).toContain("Track");
      expect(listScoped.output).toContain("Delivery");

      const completedOnly = await runInRepo(repoRoot, ["list", "tasks", "--completed"]);
      assertSuccess(completedOnly);
      expect(completedOnly.output).not.toContain("UX-101");

      const listWithUseContext = await runInRepo(repoRoot, ["list", "tasks"]);
      assertSuccess(listWithUseContext);
      expect(listWithUseContext.output).toContain("UX-101");
      expect(listWithUseContext.output).not.toContain("UX-103");

      const listAll = await runInRepo(repoRoot, ["list", "tasks", "--all"]);
      assertSuccess(listAll);
      expect(listAll.output).toContain("UX-101");
      expect(listAll.output).toContain("UX-103");

      const listByDelivery = await runInRepo(repoRoot, ["list", "tasks", "--delivery", "MVP"]);
      assertSuccess(listByDelivery);
      expect(listByDelivery.output).toContain("UX-101");
      expect(listByDelivery.output).toContain("UX-102");

      const listBySingularTask = await runInRepo(repoRoot, ["list", "task", "--delivery", "MVP"]);
      assertSuccess(listBySingularTask);
      expect(listBySingularTask.output).toContain("UX-101");

      const listIdeasSingular = await runInRepo(repoRoot, ["list", "idea"]);
      assertSuccess(listIdeasSingular);
      expect(listIdeasSingular.output).toContain("No ideas found.");

      const listTracks = await runInRepo(repoRoot, ["list", "tracks"]);
      assertSuccess(listTracks);
      expect(listTracks.output).toContain("planned-infra");
      expect(listTracks.output).toContain("mvp");

      const listDeliveriesSingular = await runInRepo(repoRoot, ["list", "delivery"]);
      assertSuccess(listDeliveriesSingular);
      expect(listDeliveriesSingular.output).toContain("mvp");

      const listByPriority = await runInRepo(repoRoot, ["list", "tasks", "--track", "mvp", "--sort", "priority"]);
      assertSuccess(listByPriority);
      expect(listByPriority.output.indexOf("UX-101")).toBeLessThan(listByPriority.output.indexOf("UX-102"));

      const listWithFiles = await runInRepo(repoRoot, ["list", "tasks", "--columns", "id,file"]);
      assertSuccess(listWithFiles);
      expect(listWithFiles.output).toContain("...");
      expect(listWithFiles.output).toContain("UX-101.md");
      expect(listWithFiles.output).toContain("UX-102.md");

      const listReady = await runInRepo(repoRoot, ["list", "tasks", "--ready"]);
      assertSuccess(listReady);
      expect(listReady.output).toContain("Score");
      expect(listReady.output).toContain("UX-102");
      expect(listReady.output).not.toContain("UX-101");

      const deps = await runInRepo(repoRoot, ["deps", "UX-101"]);
      assertSuccess(deps);
      expect(deps.output).toContain("Task: UX-101 [todo] Auth forms");
      expect(deps.output).toContain("Depends On:");
      expect(deps.output).toContain("- none");

      const compactShow = await runInRepo(repoRoot, ["show", "UX-101", "--compact"]);
      assertSuccess(compactShow);
      expect(compactShow.output).toContain("Task: UX-101");
      expect(compactShow.output).not.toContain("Comments:");

      const current = await runInRepo(repoRoot, ["current"]);
      assertSuccess(current);
      expect(current.output).toContain("Project:");
      expect(current.output).toContain("Working Context:");
      expect(current.output).toContain("- Track: mvp");
      expect(current.output).toContain("Next Ready:");
      expect(current.output).toContain("Selection scope: delivery 'mvp'");
      expect(current.output).toContain("Why selected:");

      const savedPromptPath = path.join(repoRoot, "ux-101-prompt.md");
      const savedPrompt = await runInRepo(repoRoot, ["prompt", "UX-101", "--save", savedPromptPath]);
      assertSuccess(savedPrompt);
      expect(fs.existsSync(savedPromptPath)).toBe(true);
      expect(fs.readFileSync(savedPromptPath, "utf8")).toContain("Task Prompt: UX-101");

      const basics = await runInRepo(repoRoot, ["basics"]);
      assertSuccess(basics);
      expect(basics.output).toContain("COOP Basics");
      expect(basics.output).toContain("coop current");

      const verboseList = await runInRepo(repoRoot, ["--verbose", "list", "tasks", "--ready"]);
      assertSuccess(verboseList);
      expect(verboseList.output).toContain("[COOP][context] track=mvp");
      expect(verboseList.output).toContain("[COOP][context] delivery=mvp");

      const planDefaultDelivery = await runInRepo(repoRoot, ["plan", "delivery"]);
      assertSuccess(planDefaultDelivery);
      expect(planDefaultDelivery.output).toContain("Delivery Feasibility: MVP (mvp)");

      const timelineDefaultDelivery = await runInRepo(repoRoot, ["view", "timeline"]);
      assertSuccess(timelineDefaultDelivery);
      expect(timelineDefaultDelivery.output).toContain("Timeline: MVP (mvp)");

      const resetContext = await runInRepo(repoRoot, ["use", "reset"]);
      assertSuccess(resetContext);
      expect(resetContext.output).toContain("- Track: unset");
      expect(resetContext.output).toContain("- Delivery: unset");
      expect(resetContext.output).toContain("- Version: unset");
    } finally {
      if (previousHome === undefined) {
        delete process.env.COOP_HOME;
      } else {
        process.env.COOP_HOME = previousHome;
      }
    }
  });

  it("supports per-entity naming, custom tokens, and short-id resolution", async () => {
    const repoRoot = makeRepo("coop-cli-naming-v2-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));

    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "create", "proj"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "value", "add", "proj", "UX"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "create", "feat"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "value", "add", "feat", "AUTH"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "value", "add", "feat", "UNS"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "create", "area"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "remove", "area"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "default", "set", "proj", "UX"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "token", "default", "set", "feat", "UNS"]));
    assertSuccess(await runInRepo(repoRoot, ["naming", "set", "task", "<PROJ>-<FEAT>-<SEQ>"]));

    const namingOverview = await runInRepo(repoRoot, ["naming"]);
    assertSuccess(namingOverview);
    expect(namingOverview.output).toContain("- task: <PROJ>-<FEAT>-<SEQ>");
    expect(namingOverview.output).toContain("- track: <NAME_SLUG>");
    expect(namingOverview.output).toContain("- delivery: <NAME_SLUG>");
    expect(namingOverview.output).toContain("<PROJ>: UX");
    expect(namingOverview.output).toContain("<FEAT>: AUTH");
    expect(namingOverview.output).toContain("default=UX");
    expect(namingOverview.output).toContain("default=UNS");

    const resetTaskTemplate = await runInRepo(repoRoot, ["naming", "reset", "task"]);
    assertSuccess(resetTaskTemplate);
    expect(resetTaskTemplate.output).toContain("task=<TYPE>-<TITLE16>-<SEQ>");
    assertSuccess(await runInRepo(repoRoot, ["naming", "set", "task", "<PROJ>-<FEAT>-<SEQ>"]));

    const customWidthPreview = await runInRepo(repoRoot, ["naming", "preview", "Authentication user journey flow", "--entity", "task", "--template", "<TITLE8>-<SEQ>"]);
    assertSuccess(customWidthPreview);
    expect(customWidthPreview.output.trim()).toBe("AUTH-USER-1");

    const zeroPaddedWidthPreview = await runInRepo(repoRoot, ["naming", "preview", "Authentication user journey flow", "--entity", "task", "--template", "<TITLE08>-<SEQ>"]);
    assertSuccess(zeroPaddedWidthPreview);
    expect(zeroPaddedWidthPreview.output.trim()).toBe("AUTH-USER-1");

    const preview = await runInRepo(repoRoot, ["naming", "preview", "UX Auth journey", "--entity", "task", "--proj", "UX", "--feat", "AUTH"]);
    assertSuccess(preview);
    expect(preview.output).toContain("UX-AUTH-1");

    const defaultedPreview = await runInRepo(repoRoot, ["naming", "preview", "UX Auth journey", "--entity", "task"]);
    assertSuccess(defaultedPreview);
    expect(defaultedPreview.output).toContain("UX-UNS-1");

    assertSuccess(await runInRepo(repoRoot, ["create", "track", "MVP"]));
    assertSuccess(await runInRepo(repoRoot, ["create", "task", "Defaulted token task", "--track", "MVP"]));
    assertSuccess(await runInRepo(repoRoot, ["create", "task", "Auth journey", "--proj", "UX", "--feat", "AUTH", "--track", "MVP"]));
    assertSuccess(await runInRepo(repoRoot, ["create", "task", "Explicit ID wins", "--id", "UX-AUTH-EXPLICIT", "--track", "mvp"]));
    assertSuccess(await runInRepo(repoRoot, ["create", "delivery", "MVP", "--scope", "UX-AUTH-1,UX-AUTH-EXPLICIT"]));

    const mvpTrackPath = path.join(coopProjectDir(repoRoot), "tracks", "mvp.yml");
    expect(fs.existsSync(mvpTrackPath)).toBe(true);
    const mvpTrack = parseYamlFile<Record<string, unknown>>(mvpTrackPath);
    expect(mvpTrack.id).toBe("mvp");
    expect(typeof mvpTrack.short_id).toBe("string");

    const firstTaskPath = path.join(coopProjectDir(repoRoot), "tasks", "UX-AUTH-1.md");
    expect(fs.existsSync(firstTaskPath)).toBe(true);
    const firstTask = parseTaskFile(firstTaskPath).task;
    expect(firstTask.id).toBe("UX-AUTH-1");
    expect(firstTask.track).toBe("mvp");
    expect(typeof firstTask.short_id).toBe("string");
    expect(firstTask.short_id?.length).toBeGreaterThanOrEqual(12);

    const defaultedTaskPath = path.join(coopProjectDir(repoRoot), "tasks", "UX-UNS-1.md");
    expect(fs.existsSync(defaultedTaskPath)).toBe(true);

    const explicitTaskPath = path.join(coopProjectDir(repoRoot), "tasks", "UX-AUTH-EXPLICIT.md");
    expect(fs.existsSync(explicitTaskPath)).toBe(true);
    const explicitTask = parseTaskFile(explicitTaskPath).task;
    expect(explicitTask.id).toBe("UX-AUTH-EXPLICIT");
    expect(typeof explicitTask.short_id).toBe("string");

    const showByShort = await runInRepo(repoRoot, ["show", firstTask.short_id!]);
    assertSuccess(showByShort);
    expect(showByShort.output).toContain("Task: UX-AUTH-1");
    expect(showByShort.output).toContain(`Short ID: ${firstTask.short_id}`);

    const showTrackByName = await runInRepo(repoRoot, ["show", "track", "MVP"]);
    assertSuccess(showTrackByName);
    expect(showTrackByName.output).toContain("Track: mvp");
    expect(showTrackByName.output).toContain("Name: MVP");

    const showDeliveryByName = await runInRepo(repoRoot, ["show", "delivery", "MVP"]);
    assertSuccess(showDeliveryByName);
    expect(showDeliveryByName.output).toContain("Delivery: mvp");
    expect(showDeliveryByName.output).toContain("Name: MVP");

    const duplicateTrackName = await runInRepo(repoRoot, ["create", "track", "--id", "mvp-2", "--name", "mVp"]);
    expect(duplicateTrackName.code).toBe(1);
    expect(duplicateTrackName.output).toContain("Track name 'mVp' conflicts with existing track 'mvp' (MVP)");

    const duplicateDeliveryName = await runInRepo(repoRoot, ["create", "delivery", "--id", "mvp-2", "--name", "mVp"]);
    expect(duplicateDeliveryName.code).toBe(1);
    expect(duplicateDeliveryName.output).toContain("Delivery name 'mVp' conflicts with existing delivery 'mvp' (MVP)");

    const listTasks = await runInRepo(repoRoot, ["list", "tasks", "--columns", "short,id,title,track"]);
    assertSuccess(listTasks);
    expect(listTasks.output).toContain("Short");
    expect(listTasks.output).toContain(firstTask.short_id!);
    expect(listTasks.output).toContain("mvp");

    const badToken = await runInRepo(repoRoot, ["create", "task", "Bad token task", "--proj", "BAD", "--feat", "AUTH"]);
    expect(badToken.code).toBe(1);
    expect(badToken.output).toContain("Invalid value 'BAD' for naming token 'proj'");

    const unknownToken = await runInRepo(repoRoot, ["create", "task", "Unknown token task", "--area", "WEB"]);
    expect(unknownToken.code).toBe(1);
    expect(unknownToken.output).toContain("Unknown naming token 'area'");

    const clearFeatDefault = await runInRepo(repoRoot, ["naming", "token", "default", "clear", "feat"]);
    assertSuccess(clearFeatDefault);
    const featDefaultShown = await runInRepo(repoRoot, ["naming", "token", "default", "show", "feat"]);
    assertSuccess(featDefaultShown);
    expect(featDefaultShown.output.trim()).toBe("(unset)");
  });

  it("enforces advisory authorization on transitions and delivery commit", async () => {
    const repoRoot = makeRepo("coop-cli-auth-");
    tempRoots.push(repoRoot);

    assertSuccess(await runInRepo(repoRoot, ["init"]));
    enableAuthorization(repoRoot);
    assertSuccess(
      await runInRepo(repoRoot, [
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
      await runInRepo(repoRoot, [
        "create",
        "task",
        "--id",
        "AUTH-101",
        "--title",
        "Secure transition",
        "--type",
        "feature",
        "--status",
        "todo",
        "--track",
        "backend",
      ]),
    );
    setTaskAssignee(repoRoot, "AUTH-101", "contrib-user");

    const contributorOwn = await runInRepo(repoRoot, ["transition", "task", "AUTH-101", "in_progress", "--user", "contrib-user"]);
    assertSuccess(contributorOwn);

    setTaskAssignee(repoRoot, "AUTH-101", "lead-user");
    const contributorOther = await runInRepo(repoRoot, ["transition", "task", "AUTH-101", "in_review", "--user", "contrib-user"]);
    expect(contributorOther.code).toBe(1);
    expect(contributorOther.output).toContain("is not permitted to transition task");

    const viewerTransition = await runInRepo(repoRoot, ["transition", "task", "AUTH-101", "in_review", "--user", "viewer-user"]);
    expect(viewerTransition.code).toBe(1);
    expect(viewerTransition.output).toContain("is not permitted to transition task");

    const forcedTransition = await runInRepo(repoRoot, [
      "transition",
      "task",
      "AUTH-101",
      "in_review",
      "--user",
      "viewer-user",
      "--force",
    ]);
    assertSuccess(forcedTransition);
    expect(forcedTransition.output).toContain("[COOP][auth] override: user 'viewer-user' forced transition_task");

    const viewerCreateDelivery = await runInRepo(repoRoot, [
      "create",
      "delivery",
      "--id",
      "AUTH-DEL-1",
      "--name",
      "Restricted delivery",
      "--user",
      "viewer-user",
    ]);
    expect(viewerCreateDelivery.code).toBe(1);
    expect(viewerCreateDelivery.output).toContain("is not permitted to create deliveries");

    const adminCommitDelivery = await runInRepo(repoRoot, [
      "create",
      "delivery",
      "--id",
      "AUTH-DEL-2",
      "--name",
      "Admin committed delivery",
      "--commit",
      "--user",
      "admin-user",
    ]);
    assertSuccess(adminCommitDelivery);

    const viewerCommitDenied = await runInRepo(repoRoot, [
      "create",
      "delivery",
      "--id",
      "AUTH-DEL-3",
      "--name",
      "Viewer committed delivery",
      "--commit",
      "--user",
      "viewer-user",
    ]);
    expect(viewerCommitDenied.code).toBe(1);
    expect(viewerCommitDenied.output).toContain("is not permitted to create deliveries");

    const forcedViewerCommit = await runInRepo(repoRoot, [
      "create",
      "delivery",
      "--id",
      "AUTH-DEL-4",
      "--name",
      "Viewer forced delivery",
      "--commit",
      "--user",
      "viewer-user",
      "--force",
    ]);
    assertSuccess(forcedViewerCommit);
    expect(forcedViewerCommit.output).toContain("[COOP][auth] override: user 'viewer-user' forced create_delivery");
    expect(forcedViewerCommit.output).toContain("[COOP][auth] override: user 'viewer-user' forced commit_delivery");
  });
});
