import chalk from "chalk";
import type { Command } from "commander";
import { TaskStatus, analyze_feasibility, load_graph, type Task } from "@kitsy/coop-core";

import { coopDir, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";

type StatusOptions = {
  today?: string;
};

function countBy<T>(values: Iterable<T>, keyFn: (value: T) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const value of values) {
    const key = keyFn(value);
    out.set(key, (out.get(key) ?? 0) + 1);
  }
  return out;
}

function total(values: Iterable<number>): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum;
}

function onTrackLabel(status: "FEASIBLE" | "NOT_FEASIBLE"): string {
  return status === "FEASIBLE" ? chalk.green("ON_TRACK") : chalk.red("AT_RISK");
}

function completionSummary(done: number, totalTasks: number): string {
  const percent = totalTasks > 0 ? Math.round((done / totalTasks) * 100) : 0;
  return `${done}/${totalTasks} (${percent}%)`;
}

function workedHours(tasks: Task[]): number {
  return tasks.reduce(
    (sum, task) =>
      sum +
      (task.time?.logs ?? [])
        .filter((entry) => entry.kind === "worked")
        .reduce((entrySum, entry) => entrySum + entry.hours, 0),
    0,
  );
}

/**
 * Renders high-level repository dashboard from graph + feasibility projections.
 * [SPEC: Architecture v2.0 §22, §23]
 */
export function registerStatusCommand(program: Command): void {
  program
    .command("status")
    .description("Project dashboard overview")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((options: StatusOptions) => {
      const root = resolveRepoRoot();
      const graph = load_graph(coopDir(root));
      const today = options.today ?? new Date();
      const tasks = Array.from(graph.nodes.values());
      const tasksByStatus = countBy(tasks, (task) => task.status);
      const tasksByTrack = countBy(tasks, (task) => task.track ?? "unassigned");

      const lines: string[] = [];
      lines.push(chalk.bold("COOP Status Dashboard"));
      lines.push("");

      lines.push(chalk.bold("Tasks By Status"));
      const statusRows = Object.values(TaskStatus).map((status) => [
        status,
        String(tasksByStatus.get(status) ?? 0),
      ]);
      lines.push(formatTable(["Status", "Count"], statusRows));
      lines.push(`Total tasks: ${total(tasksByStatus.values())}`);
      lines.push("");

      lines.push(chalk.bold("Tasks By Track"));
      const trackRows = Array.from(tasksByTrack.entries())
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([track, count]) => [track, String(count)]);
      lines.push(formatTable(["Track", "Count"], trackRows));
      lines.push("");

      const totalStoryPoints = tasks.reduce((sum, task) => sum + (task.story_points ?? 0), 0);
      const totalPlannedHours = tasks.reduce((sum, task) => sum + (task.time?.planned_hours ?? 0), 0);
      const totalWorkedHours = workedHours(tasks);
      lines.push(chalk.bold("Effort Snapshot"));
      lines.push(`Story points: ${totalStoryPoints}`);
      lines.push(`Planned hours: ${totalPlannedHours.toFixed(2)}`);
      lines.push(`Worked hours: ${totalWorkedHours.toFixed(2)}`);
      lines.push("");

      lines.push(chalk.bold("Delivery Health"));
      const deliveryRows: string[][] = [];
      const riskLines: string[] = [];
      const deliveries = Array.from(graph.deliveries.values()).sort((a, b) => a.id.localeCompare(b.id));
      for (const delivery of deliveries) {
        const include = new Set(delivery.scope.include);
        for (const excluded of delivery.scope.exclude) include.delete(excluded);
        const scopedTasks = Array.from(include)
          .map((id) => graph.nodes.get(id))
          .filter((task): task is NonNullable<typeof task> => Boolean(task));
        const done = scopedTasks.filter((task) => task.status === "done" || task.status === "canceled").length;
        const feasibility = analyze_feasibility(delivery.id, graph, today);
        deliveryRows.push([
          `${delivery.name} (${delivery.id})`,
          completionSummary(done, scopedTasks.length),
          delivery.target_date ?? "-",
          feasibility.summary.dates.projected ?? "-",
          onTrackLabel(feasibility.status),
          String(feasibility.risks.length),
        ]);
        for (const risk of feasibility.risks.slice(0, 3)) {
          riskLines.push(`${delivery.id}: ${risk.message}`);
        }
      }

      if (deliveryRows.length === 0) {
        lines.push("No deliveries found.");
      } else {
        lines.push(formatTable(["Delivery", "Complete", "Target", "Projected", "Track", "Risks"], deliveryRows));
      }
      lines.push("");

      lines.push(chalk.bold("Upcoming Risks"));
      if (riskLines.length === 0) {
        lines.push(chalk.green("No risks detected."));
      } else {
        for (const risk of riskLines.slice(0, 10)) {
          lines.push(`${chalk.yellow("WARN")} ${risk}`);
        }
      }

      console.log(lines.join("\n"));
    });
}
