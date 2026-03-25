import chalk from "chalk";
import type { Command } from "commander";

import {
  compute_critical_path,
  compute_readiness_with_corrections,
  effective_priority,
  load_graph,
  schedule_next,
  type Task,
  topological_sort,
  validate_graph,
} from "@kitsy/coop-core";
import { resolveDelivery } from "../utils/delivery";
import { coopDir, resolveCoopHome, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValue,
  resolveContextValueWithSource,
} from "../utils/working-context";
import { sharedDefault } from "../utils/work-items";

type GraphNextOptions = {
  track?: string;
  delivery?: string;
  executor?: "human" | "ai" | "ci" | "hybrid";
  limit?: string;
  today?: string;
};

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

function runNext(options: GraphNextOptions): void {
  const root = resolveRepoRoot();
  const context = readWorkingContext(root, resolveCoopHome());
  const resolvedTrack = resolveContextValueWithSource(options.track, context.track, sharedDefault(root, "track"));
  const resolvedDelivery = resolveContextValueWithSource(options.delivery, context.delivery, sharedDefault(root, "delivery"));
  if (isVerboseRequested()) {
    for (const line of formatResolvedContextMessage({ track: resolvedTrack, delivery: resolvedDelivery })) {
      console.log(line);
    }
  }
  const graph = load_graph(coopDir(root));
  const readiness = compute_readiness_with_corrections(graph);
  const limit =
    options.limit && options.limit.trim().length > 0 ? Number(options.limit) : undefined;
  const ready = schedule_next(graph, {
    track: resolvedTrack.value,
    delivery: resolvedDelivery.value,
    executor: options.executor,
    today: options.today,
    limit: Number.isInteger(limit) && Number(limit) > 0 ? Number(limit) : undefined,
  });

  if (ready.length === 0) {
    console.log("No ready tasks found.");
  } else {
    console.log(
      formatTable(
        ["ID", "Title", "Priority", "Track", "Score", "Capacity", "WIP"],
        ready.map((entry) => [
          entry.task.id,
          entry.task.title,
          effective_priority(entry.task, resolvedTrack.value),
          entry.task.track ?? "-",
          entry.score.toFixed(1),
          entry.fits_capacity ? chalk.green("yes") : chalk.yellow("no"),
          entry.fits_wip ? chalk.green("yes") : chalk.yellow("limit"),
        ]),
      ),
    );
  }

  console.log(
    `\n${ready.length} tasks ready | ${readiness.partitions.blocked.length} blocked | ${readiness.partitions.in_progress.length} in progress | ${readiness.partitions.waiting_review.length} in review`,
  );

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

function runCriticalPath(deliveryName: string): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const delivery = resolveDelivery(graph, deliveryName);
  const result = compute_critical_path(delivery, graph);

  console.log(`Critical Path: ${delivery.name} (${delivery.id})`);
  console.log(`Duration: ${result.project_duration_hours.toFixed(2)}h`);
  console.log(`Path: ${result.critical_path.length > 0 ? result.critical_path.join(" -> ") : "-"}`);
  console.log("");
  console.log(
    formatTable(
      ["ID", "ES", "EF", "LS", "LF", "Slack", "Critical"],
      result.per_task.map((entry) => [
        entry.id,
        entry.ES.toFixed(2),
        entry.EF.toFixed(2),
        entry.LS.toFixed(2),
        entry.LF.toFixed(2),
        entry.slack.toFixed(2),
        entry.on_critical_path ? chalk.green("yes") : "no",
      ]),
    ),
  );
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
    .option("--track <track>", "Filter by track")
    .option("--delivery <delivery>", "Filter by delivery")
    .option("--executor <executor>", "Filter by executor (human|ai|ci|hybrid)")
    .option("--limit <n>", "Limit number of rows")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((options: GraphNextOptions) => {
      runNext(options);
    });

  graph
    .command("show")
    .description("Render ASCII DAG")
    .action(() => {
      runShow();
    });

  graph
    .command("critical-path")
    .description("Show critical path for a delivery")
    .argument("<delivery>", "Delivery id or name")
    .action((delivery: string) => {
      runCriticalPath(delivery);
    });
}
