import path from "node:path";

import { parseIdeaFile, parseTaskFile, type Idea, type Task } from "@kitsy/coop-core";
import chalk from "chalk";
import type { Command } from "commander";

import { listAliasRows } from "./alias";
import { printNotImplemented } from "../utils/not-implemented";
import { ensureCoopInitialized, listIdeaFiles, listTaskFiles, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";

type ListTaskOptions = {
  status?: string;
  track?: string;
  priority?: string;
};

type ListIdeaOptions = {
  status?: string;
};

function statusColor(status: string): string {
  switch (status) {
    case "done":
      return chalk.green(status);
    case "in_progress":
      return chalk.cyan(status);
    case "in_review":
      return chalk.blue(status);
    case "blocked":
      return chalk.yellow(status);
    case "canceled":
      return chalk.gray(status);
    default:
      return status;
  }
}

function sortByIdAsc<T extends { id: string }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

function loadTasks(root: string): Array<{ task: Task; filePath: string }> {
  return listTaskFiles(root).map((filePath) => ({
    task: parseTaskFile(filePath).task,
    filePath,
  }));
}

function loadIdeas(root: string): Array<{ idea: Idea; filePath: string }> {
  return listIdeaFiles(root).map((filePath) => ({
    idea: parseIdeaFile(filePath).idea,
    filePath,
  }));
}

function listTasks(options: ListTaskOptions): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);

  const rows = loadTasks(root)
    .filter(({ task }) => {
      if (options.status && task.status !== options.status) return false;
      if (options.track && (task.track ?? "unassigned") !== options.track) return false;
      if (options.priority && (task.priority ?? "p2") !== options.priority) return false;
      return true;
    })
    .map(({ task, filePath }) => ({
      id: task.id,
      title: task.title,
      status: task.status,
      priority: task.priority ?? "-",
      track: task.track ?? "-",
      filePath,
    }));

  const sorted = sortByIdAsc(rows);
  if (sorted.length === 0) {
    console.log("No tasks found.");
    return;
  }

  console.log(
    formatTable(
      ["ID", "Title", "Status", "Priority", "Track", "File"],
      sorted.map((entry) => [
        entry.id,
        entry.title,
        statusColor(entry.status),
        entry.priority,
        entry.track,
        path.relative(root, entry.filePath),
      ]),
    ),
  );
  console.log(`\nTotal tasks: ${sorted.length}`);
}

function listIdeas(options: ListIdeaOptions): void {
  const root = resolveRepoRoot();
  ensureCoopInitialized(root);

  const rows = loadIdeas(root)
    .filter(({ idea }) => {
      if (options.status && idea.status !== options.status) return false;
      return true;
    })
    .map(({ idea, filePath }) => ({
      id: idea.id,
      title: idea.title,
      status: idea.status,
      priority: "-",
      track: "-",
      filePath,
    }));

  const sorted = sortByIdAsc(rows);
  if (sorted.length === 0) {
    console.log("No ideas found.");
    return;
  }

  console.log(
    formatTable(
      ["ID", "Title", "Status", "Priority", "Track", "File"],
      sorted.map((entry) => [
        entry.id,
        entry.title,
        statusColor(entry.status),
        entry.priority,
        entry.track,
        path.relative(root, entry.filePath),
      ]),
    ),
  );
  console.log(`\nTotal ideas: ${sorted.length}`);
}

export function registerListCommand(program: Command): void {
  const list = program.command("list").description("List COOP entities");

  list
    .command("tasks")
    .description("List tasks")
    .option("--status <status>", "Filter by status")
    .option("--track <track>", "Filter by track")
    .option("--priority <priority>", "Filter by priority")
    .action((options: ListTaskOptions) => {
      listTasks(options);
    });

  list
    .command("ideas")
    .description("List ideas")
    .option("--status <status>", "Filter by status")
    .action((options: ListIdeaOptions) => {
      listIdeas(options);
    });

  list
    .command("alias")
    .description("List aliases")
    .argument("[pattern]", "Wildcard pattern, e.g. PAY*")
    .action((pattern?: string) => {
      listAliasRows(pattern);
    });

  list
    .command("deliveries")
    .description("List deliveries (Phase 2)")
    .action(() => {
      printNotImplemented("coop list deliveries", 2);
    });
}
