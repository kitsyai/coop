import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { detect_cycle, parseTaskContent, parseTaskFile, validateStructural, type Task, type TaskGraph } from "@kitsy/coop-core";

const HOOK_BLOCK_START = "# COOP_PRE_COMMIT_START";
const HOOK_BLOCK_END = "# COOP_PRE_COMMIT_END";

type GitResult = {
  status: number;
  stdout: string;
  stderr: string;
};

type PreCommitCheckResult = {
  ok: boolean;
  errors: string[];
};

type StagedTask = {
  relativePath: string;
  absolutePath: string;
  projectRoot: string;
  task: Task;
};

function runGit(repoRoot: string, args: string[], allowFailure = false): GitResult {
  const result = spawnSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
  });

  const status = result.status ?? 1;
  const stdout = result.stdout ?? "";
  const stderr = result.stderr ?? "";

  if (status !== 0 && !allowFailure) {
    throw new Error(`git ${args.join(" ")} failed: ${stderr.trim() || stdout.trim() || "unknown git error"}`);
  }

  return { status, stdout, stderr };
}

function toPosixPath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function stagedTaskFiles(repoRoot: string): string[] {
  const { stdout } = runGit(repoRoot, ["diff", "--cached", "--name-only", "--diff-filter=ACMR"]);
  return stdout
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map(toPosixPath)
    .filter(
      (entry) =>
        (entry.startsWith(".coop/tasks/") || /^\.coop\/projects\/[^/]+\/tasks\//.test(entry)) && entry.endsWith(".md"),
    );
}

function projectRootFromRelativePath(repoRoot: string, relativePath: string): string {
  const normalized = toPosixPath(relativePath);
  const projectMatch = /^\.coop\/projects\/([^/]+)\/tasks\/.+\.md$/i.exec(normalized);
  if (projectMatch?.[1]) {
    return path.join(repoRoot, ".coop", "projects", projectMatch[1]);
  }
  if (normalized.startsWith(".coop/tasks/")) {
    return path.join(repoRoot, ".coop");
  }
  throw new Error(`Unsupported staged COOP task path '${relativePath}'.`);
}

function listTaskFilesForProject(projectRoot: string): string[] {
  const tasksDir = path.join(projectRoot, "tasks");
  if (!fs.existsSync(tasksDir)) return [];

  const out: string[] = [];
  const stack = [tasksDir];
  while (stack.length > 0) {
    const current = stack.pop()!;
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(fullPath);
        continue;
      }
      if (entry.isFile() && path.extname(entry.name).toLowerCase() === ".md") {
        out.push(fullPath);
      }
    }
  }

  return out.sort((a, b) => a.localeCompare(b));
}

function readGitBlob(repoRoot: string, spec: string): string | null {
  const result = runGit(repoRoot, ["show", spec], true);
  if (result.status !== 0) return null;
  return result.stdout;
}

function parseTaskFromBlob(content: string, source: string): Task {
  return parseTaskContent(content, source).task;
}

function parseStagedTasks(repoRoot: string, relativePaths: string[]): {
  staged: StagedTask[];
  errors: string[];
} {
  const errors: string[] = [];
  const staged: StagedTask[] = [];

  for (const relativePath of relativePaths) {
    const absolutePath = path.join(repoRoot, ...relativePath.split("/"));
    const projectRoot = projectRootFromRelativePath(repoRoot, relativePath);
    const stagedBlob = readGitBlob(repoRoot, `:${relativePath}`);
    if (!stagedBlob) {
      errors.push(`[COOP] Unable to read staged task '${relativePath}' from git index.`);
      continue;
    }

    let task: Task;
    try {
      task = parseTaskFromBlob(stagedBlob, `staged:${relativePath}`);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push(`[COOP] ${message}`);
      continue;
    }

    const issues = validateStructural(task, { filePath: absolutePath });
    for (const issue of issues) {
      errors.push(`[COOP] ${relativePath}: ${issue.message}`);
    }

    staged.push({
      relativePath,
      absolutePath,
      projectRoot,
      task,
    });

  }

  return { staged, errors };
}

function buildGraphForCycleCheck(tasks: Task[]): TaskGraph {
  const nodes = new Map<string, Task>();
  for (const task of tasks) {
    nodes.set(task.id, task);
  }

  const forward = new Map<string, Set<string>>();
  const reverse = new Map<string, Set<string>>();
  for (const id of nodes.keys()) {
    forward.set(id, new Set<string>());
    reverse.set(id, new Set<string>());
  }

  for (const task of tasks) {
    const deps = new Set(task.depends_on ?? []);
    forward.set(task.id, deps);
    for (const depId of deps) {
      if (!nodes.has(depId)) continue;
      reverse.get(depId)?.add(task.id);
    }
  }

  return {
    nodes,
    forward,
    reverse,
    topological_order: [],
    tracks: new Map(),
    resources: new Map(),
    deliveries: new Map(),
  };
}

function collectTasksForCycleCheck(projectRoot: string, stagedTasks: StagedTask[]): Task[] {
  const stagedByPath = new Map<string, Task>();
  for (const staged of stagedTasks) {
    stagedByPath.set(toPosixPath(staged.absolutePath), staged.task);
  }

  const tasks: Task[] = [];
  for (const filePath of listTaskFilesForProject(projectRoot)) {
    const normalized = toPosixPath(path.resolve(filePath));
    const stagedTask = stagedByPath.get(normalized);
    if (stagedTask) {
      tasks.push(stagedTask);
      continue;
    }
    tasks.push(parseTaskFile(filePath).task);
  }

  return tasks;
}

export function runPreCommitChecks(repoRoot: string): PreCommitCheckResult {
  const relativeTaskFiles = stagedTaskFiles(repoRoot);
  if (relativeTaskFiles.length === 0) {
    return { ok: true, errors: [] };
  }

  const parsed = parseStagedTasks(repoRoot, relativeTaskFiles);
  const errors = [...parsed.errors];

  if (parsed.staged.length > 0 && errors.length === 0) {
    const stagedByProject = new Map<string, StagedTask[]>();
    for (const staged of parsed.staged) {
      const existing = stagedByProject.get(staged.projectRoot) ?? [];
      existing.push(staged);
      stagedByProject.set(staged.projectRoot, existing);
    }

    for (const [projectRoot, stagedTasks] of stagedByProject.entries()) {
      try {
        const tasks = collectTasksForCycleCheck(projectRoot, stagedTasks);
        const graph = buildGraphForCycleCheck(tasks);
        const cycle = detect_cycle(graph);
        if (cycle) {
          const projectLabel = toPosixPath(path.relative(repoRoot, projectRoot));
          errors.push(`[COOP] Dependency cycle detected in ${projectLabel}: ${cycle.join(" -> ")}.`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        errors.push(`[COOP] Failed to run dependency cycle check: ${message}`);
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
  };
}

function hookScriptBlock(): string {
  return [
    HOOK_BLOCK_START,
    "if command -v coop >/dev/null 2>&1; then",
    '  coop hook pre-commit --repo "$PWD" || exit $?',
    "elif [ -x \"./node_modules/.bin/coop\" ]; then",
    '  ./node_modules/.bin/coop hook pre-commit --repo "$PWD" || exit $?',
    "elif command -v pnpm >/dev/null 2>&1; then",
    '  pnpm -s exec coop hook pre-commit --repo "$PWD" || exit $?',
    "else",
    "  echo \"[COOP] Unable to run pre-commit checks: 'coop' command not found.\"",
    "  exit 1",
    "fi",
    HOOK_BLOCK_END,
    "",
  ].join("\n");
}

export function installPreCommitHook(repoRoot: string): {
  installed: boolean;
  hookPath: string;
  message: string;
} {
  const hookPath = path.join(repoRoot, ".git", "hooks", "pre-commit");
  const hookDir = path.dirname(hookPath);
  if (!fs.existsSync(hookDir)) {
    return {
      installed: false,
      hookPath,
      message: "Skipped pre-commit hook installation (.git/hooks not found).",
    };
  }

  const block = hookScriptBlock();
  if (!fs.existsSync(hookPath)) {
    const content = ["#!/bin/sh", "", block].join("\n");
    fs.writeFileSync(hookPath, content, "utf8");
  } else {
    const existing = fs.readFileSync(hookPath, "utf8");
    if (!existing.includes(HOOK_BLOCK_START)) {
      const suffix = existing.endsWith("\n") ? "" : "\n";
      fs.writeFileSync(hookPath, `${existing}${suffix}${block}`, "utf8");
    }
  }

  try {
    fs.chmodSync(hookPath, 0o755);
  } catch {
    // Best effort on platforms/filesystems that do not support chmod semantics.
  }

  return {
    installed: true,
    hookPath,
    message: "Installed COOP pre-commit hook.",
  };
}
