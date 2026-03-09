import fs from "node:fs";
import path from "node:path";

import { parseIdeaFile, parseTaskFile } from "@kitsy/coop-core";
import type { Command } from "commander";

import { printNotImplemented } from "../utils/not-implemented";
import { ensureCoopInitialized, findTaskFileById, listIdeaFiles, resolveRepoRoot } from "../utils/repo";

function stringify(value: unknown): string {
  if (value === null || value === undefined) return "-";
  if (Array.isArray(value)) return value.length > 0 ? value.join(", ") : "-";
  if (typeof value === "object") return JSON.stringify(value, null, 2);
  return String(value);
}

function loadComputedFromIndex(root: string, taskId: string): Record<string, unknown> | null {
  const indexPath = path.join(root, ".coop", ".index", "tasks.json");
  if (!fs.existsSync(indexPath)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(indexPath, "utf8"));
  } catch {
    return null;
  }

  if (Array.isArray(parsed)) {
    const match = parsed.find((entry) => {
      if (!entry || typeof entry !== "object") return false;
      return (entry as Record<string, unknown>).id === taskId;
    });
    if (!match || typeof match !== "object") return null;
    const record = match as Record<string, unknown>;
    const computed = record.computed;
    return computed && typeof computed === "object" ? (computed as Record<string, unknown>) : record;
  }

  if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    const tasks = record.tasks;
    if (Array.isArray(tasks)) {
      const match = tasks.find((entry) => {
        if (!entry || typeof entry !== "object") return false;
        return (entry as Record<string, unknown>).id === taskId;
      });
      if (match && typeof match === "object") {
        const asRecord = match as Record<string, unknown>;
        const computed = asRecord.computed;
        return computed && typeof computed === "object" ? (computed as Record<string, unknown>) : asRecord;
      }
    }

    const direct = record[taskId];
    if (direct && typeof direct === "object") {
      return direct as Record<string, unknown>;
    }
  }

  return null;
}

function showTask(taskId: string): void {
  const root = resolveRepoRoot();
  const coop = ensureCoopInitialized(root);
  const taskFile = findTaskFileById(root, taskId.toUpperCase());
  const parsed = parseTaskFile(taskFile);
  const task = parsed.task;
  const body = parsed.body.trim();
  const computed = loadComputedFromIndex(root, task.id);

  const lines = [
    `Task: ${task.id}`,
    `Title: ${task.title}`,
    `Status: ${task.status}`,
    `Type: ${task.type}`,
    `Priority: ${task.priority ?? "-"}`,
    `Track: ${task.track ?? "-"}`,
    `Assignee: ${task.assignee ?? "-"}`,
    `Delivery: ${task.delivery ?? "-"}`,
    `Depends On: ${stringify(task.depends_on)}`,
    `Tags: ${stringify(task.tags)}`,
    `Created: ${task.created}`,
    `Updated: ${task.updated}`,
    `File: ${path.relative(root, taskFile)}`,
    "",
    "Body:",
    body || "-",
    "",
    "Computed:",
  ];

  if (!computed) {
    lines.push(`index not built (${path.relative(root, path.join(coop, ".index", "tasks.json"))} missing)`);
  } else {
    for (const [key, value] of Object.entries(computed)) {
      lines.push(`- ${key}: ${stringify(value)}`);
    }
  }

  console.log(lines.join("\n"));
}

function findIdeaFileById(root: string, ideaId: string): string {
  const target = `${ideaId.toUpperCase()}.md`;
  const match = listIdeaFiles(root).find((filePath) => path.basename(filePath).toUpperCase() === target);
  if (!match) {
    throw new Error(`Idea '${ideaId}' not found in .coop/ideas.`);
  }
  return match;
}

function showIdea(ideaId: string): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);
  const ideaFile = findIdeaFileById(root, ideaId);
  const parsed = parseIdeaFile(ideaFile);
  const idea = parsed.idea;
  const body = parsed.body.trim();

  const lines = [
    `Idea: ${idea.id}`,
    `Title: ${idea.title}`,
    `Status: ${idea.status}`,
    `Author: ${idea.author}`,
    `Source: ${idea.source}`,
    `Tags: ${stringify(idea.tags)}`,
    `Linked Tasks: ${stringify(idea.linked_tasks)}`,
    `Created: ${idea.created}`,
    `File: ${path.relative(root, ideaFile)}`,
    "",
    "Body:",
    body || "-",
  ];

  console.log(lines.join("\n"));
}

export function registerShowCommand(program: Command): void {
  const show = program.command("show").description("Show detailed COOP entities");

  show
    .command("task")
    .description("Show task details")
    .argument("<id>", "Task ID")
    .action((id: string) => {
      showTask(id);
    });

  show
    .command("idea")
    .description("Show idea details")
    .argument("<id>", "Idea ID")
    .action((id: string) => {
      showIdea(id);
    });

  show
    .command("delivery")
    .description("Show delivery details (Phase 2)")
    .argument("<name>", "Delivery name")
    .action(() => {
      printNotImplemented("coop show delivery", 2);
    });
}
