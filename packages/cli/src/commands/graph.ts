import chalk from "chalk";
import type { Command } from "commander";

import {
  compute_readiness_with_corrections,
  load_graph,
  type Task,
  topological_sort,
  validate_graph,
} from "@kitsy/coop-core";
import { printNotImplemented } from "../utils/not-implemented";
import { coopDir, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";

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

function priorityRank(priority?: string): number {
  switch (priority) {
    case "p0":
      return 0;
    case "p1":
      return 1;
    case "p2":
      return 2;
    case "p3":
      return 3;
    default:
      return 9;
  }
}

function renderAsciiDag(tasks: Map<string, Task>, order: string[]): string {
  const memo = new Map<string, number>();

  const depth = (taskId: string): number => {
    const existing = memo.get(taskId);
    if (existing !== undefined) return existing;
    const task = tasks.get(taskId);
    if (!task || !task.depends_on || task.depends_on.length === 0) {
      memo.set(taskId, 0);
      return 0;
    }
    const next = 1 + Math.max(...task.depends_on.map((depId) => depth(depId)));
    memo.set(taskId, next);
    return next;
  };

  const lines: string[] = [];
  for (const taskId of order) {
    const task = tasks.get(taskId);
    if (!task) continue;
    const indent = "  ".repeat(Math.max(0, depth(taskId)));
    const deps = task.depends_on && task.depends_on.length > 0 ? ` <- ${task.depends_on.join(", ")}` : "";
    lines.push(`${indent}- ${task.id} [${task.status}] ${task.title}${deps}`);
  }
  return lines.join("\n");
}

function runValidate(): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const issues = validate_graph(graph);

  if (issues.length === 0) {
    console.log(chalk.green("Graph is healthy. No invariant violations found."));
    return;
  }

  for (const issue of issues) {
    const label = issue.level === "error" ? chalk.red("ERROR") : chalk.yellow("WARN");
    const ids = issue.task_ids && issue.task_ids.length > 0 ? ` (${issue.task_ids.join(", ")})` : "";
    console.log(`${label} [${issue.invariant}] ${issue.message}${ids}`);
  }
  throw new Error(`Graph validation failed with ${issues.length} issue(s).`);
}

function runNext(): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const readiness = compute_readiness_with_corrections(graph);

  const ready = [...readiness.partitions.ready].sort((a, b) => {
    const byPriority = priorityRank(a.priority) - priorityRank(b.priority);
    if (byPriority !== 0) return byPriority;
    return a.id.localeCompare(b.id);
  });

  if (ready.length === 0) {
    console.log("No ready tasks found.");
  } else {
    console.log(
      formatTable(
        ["ID", "Title", "Status", "Priority", "Track", "Readiness"],
        ready.map((task) => [
          task.id,
          task.title,
          statusColor(task.status),
          task.priority ?? "-",
          task.track ?? "-",
          "ready",
        ]),
      ),
    );
  }

  if (readiness.corrections.length > 0) {
    console.log(`\nCorrections (${readiness.corrections.length}):`);
    for (const correction of readiness.corrections) {
      console.log(`- ${correction.task_id}: ${correction.from} -> ${correction.to} (${correction.reason})`);
    }
  }

  if (readiness.warnings.length > 0) {
    console.log(`\nWarnings (${readiness.warnings.length}):`);
    for (const warning of readiness.warnings) {
      console.log(`- ${warning.task_id}: ${warning.message}`);
    }
  }
}

function runShow(): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const order = topological_sort(graph);
  console.log(renderAsciiDag(graph.nodes, order));
}

export function registerGraphCommand(program: Command): void {
  const graph = program.command("graph").description("Task graph commands");

  graph
    .command("validate")
    .description("Validate graph invariants")
    .action(() => {
      runValidate();
    });

  graph
    .command("next")
    .description("Show ready tasks")
    .action(() => {
      runNext();
    });

  graph
    .command("show")
    .description("Render ASCII DAG")
    .action(() => {
      runShow();
    });

  graph
    .command("critical-path")
    .description("Show critical path for a delivery (Phase 2)")
    .argument("<delivery>", "Delivery name")
    .action(() => {
      printNotImplemented("coop graph critical-path", 2);
    });
}
