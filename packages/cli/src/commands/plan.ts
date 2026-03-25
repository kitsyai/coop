import chalk from "chalk";
import type { Command } from "commander";
import {
  analyze_feasibility,
  analyze_what_if,
  load_graph,
  monte_carlo_forecast,
  TaskPriority,
  type Task,
  type WhatIfModification,
} from "@kitsy/coop-core";

import { coopDir, resolveRepoRoot } from "../utils/repo";
import { formatTable } from "../utils/table";
import { resolveDelivery } from "../utils/delivery";
import { resolveCoopHome } from "../utils/repo";
import {
  formatResolvedContextMessage,
  isVerboseRequested,
  readWorkingContext,
  resolveContextValue,
  resolveContextValueWithSource,
} from "../utils/working-context";
import { sharedDefault } from "../utils/work-items";

type PlanDeliveryOptions = {
  today?: string;
  monteCarlo?: boolean;
  iterations?: string;
  workers?: string;
  without?: string;
  addMember?: string;
  target?: string;
  set?: string;
};

type PlanCapacityOptions = {
  today?: string;
};

function normalizeTrack(value: string): string {
  return value.trim().toLowerCase();
}

function formatHours(value: number): string {
  return `${value.toFixed(1)}h`;
}

function formatPercent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function statusLabel(status: "FEASIBLE" | "NOT_FEASIBLE"): string {
  if (status === "FEASIBLE") {
    return chalk.green(status);
  }
  return chalk.red(status);
}

function riskLine(message: string): string {
  return `${chalk.yellow("WARN")} ${message}`;
}

function parseSetOption(value: string): WhatIfModification {
  const separator = value.indexOf(":");
  const assignment = value.indexOf("=");
  if (separator <= 0 || assignment <= separator + 1) {
    throw new Error(`Invalid --set value '${value}'. Expected TASK:priority=p0.`);
  }

  const taskId = value.slice(0, separator).trim();
  const field = value.slice(separator + 1, assignment).trim();
  const rawValue = value.slice(assignment + 1).trim();
  if (!taskId || !field || !rawValue) {
    throw new Error(`Invalid --set value '${value}'. Expected TASK:priority=p0.`);
  }
  if (field !== "priority") {
    throw new Error(`Unsupported override field '${field}'. Only priority is supported.`);
  }
  if (!Object.values(TaskPriority).includes(rawValue as (typeof TaskPriority)[keyof typeof TaskPriority])) {
    throw new Error(`Unsupported priority '${rawValue}'. Expected one of ${Object.values(TaskPriority).join(", ")}.`);
  }

  return {
    kind: "set_priority",
    task_id: taskId,
    priority: rawValue as NonNullable<Task["priority"]>,
  };
}

function collectWhatIfModifications(options: PlanDeliveryOptions): WhatIfModification[] {
  const modifications: WhatIfModification[] = [];
  if (options.without && options.without.trim().length > 0) {
    modifications.push({ kind: "without", task_id: options.without.trim() });
  }
  if (options.addMember && options.addMember.trim().length > 0) {
    modifications.push({ kind: "add_member", target: options.addMember.trim() });
  }
  if (options.target && options.target.trim().length > 0) {
    modifications.push({ kind: "target", target_date: options.target.trim() });
  }
  if (options.set && options.set.trim().length > 0) {
    modifications.push(parseSetOption(options.set.trim()));
  }
  return modifications;
}

async function runPlanDelivery(deliveryName: string, options: PlanDeliveryOptions): Promise<void> {
  const root = resolveRepoRoot();
  const context = readWorkingContext(root, resolveCoopHome());
  const graph = load_graph(coopDir(root));
  const resolvedDelivery = deliveryName?.trim()
    ? { value: deliveryName.trim(), source: "arg" as const }
    : resolveContextValueWithSource(undefined, context.delivery, sharedDefault(root, "delivery"));
  if (isVerboseRequested()) {
    for (const line of formatResolvedContextMessage({ delivery: resolvedDelivery })) {
      console.log(line);
    }
  }
  const deliveryRef = resolvedDelivery.value;
  if (!deliveryRef) {
    throw new Error("delivery is not set; pass a delivery id or set a default working delivery with `coop use delivery <id>`.");
  }
  const delivery = resolveDelivery(graph, deliveryRef);
  const modifications = collectWhatIfModifications(options);

  if (modifications.length > 0) {
    const comparison = analyze_what_if(
      {
        delivery_id: delivery.id,
        graph,
        today: options.today ?? new Date(),
      },
      modifications,
    );

    console.log(`What-If Analysis: ${delivery.name} ${comparison.label}`);
    console.log("");
    console.log(
      formatTable(
        ["Metric", "Original", "Scenario", "Delta"],
        comparison.rows.map((row) => [row.metric, row.original, row.scenario, row.delta]),
      ),
    );
    return;
  }

  const result = analyze_feasibility(delivery.id, graph, options.today ?? new Date());

  const lines: string[] = [];
  lines.push(`Delivery Feasibility: ${delivery.name} (${delivery.id})`);
  lines.push(`Status: ${statusLabel(result.status)}`);
  lines.push(`Target date: ${result.summary.dates.target ?? "-"}`);
  lines.push(`Projected date: ${result.summary.dates.projected ?? "-"}`);
  lines.push(
    `Buffer (business days): ${
      result.summary.dates.buffer_days == null ? "-" : String(result.summary.dates.buffer_days)
    }`,
  );
  lines.push("");
  lines.push("Progress");
  lines.push(
    `Tasks: ${result.summary.total_tasks} total | ${result.summary.completed} done | ${result.summary.remaining} remaining`,
  );
  lines.push(
    `Effort: ${formatHours(result.summary.effort_hours.required)} required | ${
      Number.isFinite(result.summary.effort_hours.budget)
        ? formatHours(result.summary.effort_hours.budget)
        : "unbounded"
    } budget`,
  );
  lines.push(
    `PERT: ${formatHours(result.summary.pert.mean)} \u00b1 ${formatHours(result.summary.pert.stddev)} (1\u03c3)`,
  );
  lines.push("");
  lines.push("Capacity");

  const byTrackRows = Object.keys(result.summary.capacity_hours.by_track)
    .sort((a, b) => a.localeCompare(b))
    .map((track) => {
      const util = result.simulation.utilization_by_track.find((entry) => entry.track === track);
      const capacity = result.summary.capacity_hours.by_track[track] ?? 0;
      const allocated = util?.allocated_hours ?? 0;
      const utilization = util?.utilization ?? (capacity > 0 ? allocated / capacity : 0);
      return [
        track,
        formatHours(allocated),
        formatHours(capacity),
        formatPercent(utilization),
      ];
    });
  if (byTrackRows.length > 0) {
    lines.push(formatTable(["Track", "Allocated", "Capacity", "Utilization"], byTrackRows));
  } else {
    lines.push("No capacity data.");
  }

  lines.push("");
  lines.push(`Critical Path (${formatHours(result.summary.critical_path_hours)}):`);
  lines.push(result.summary.critical_path.length > 0 ? result.summary.critical_path.join(" -> ") : "-");
  lines.push("");
  lines.push("Risks");
  if (result.risks.length === 0) {
    lines.push(chalk.green("No risks detected."));
  } else {
    for (const risk of result.risks) {
      lines.push(riskLine(risk.message));
    }
  }

  if (options.monteCarlo) {
    const iterations =
      options.iterations && options.iterations.trim().length > 0 ? Number(options.iterations) : undefined;
    const workers =
      options.workers && options.workers.trim().length > 0 ? Number(options.workers) : undefined;
    const forecast = await monte_carlo_forecast(delivery, graph, {
      today: options.today ?? new Date(),
      iterations: Number.isInteger(iterations) && Number(iterations) > 0 ? Number(iterations) : undefined,
      workers: Number.isInteger(workers) && Number(workers) > 0 ? Number(workers) : undefined,
    });

    lines.push("");
    lines.push(`Monte Carlo Forecast (${forecast.successful_iterations}/${forecast.iterations} successful)`);
    lines.push(`P50: ${forecast.p50 ?? "-"}`);
    lines.push(`P75: ${forecast.p75 ?? "-"}`);
    lines.push(`P85: ${forecast.p85 ?? "-"}`);
    lines.push(`P95: ${forecast.p95 ?? "-"}`);
    lines.push(`Mean: ${forecast.mean_date ?? "-"} | Stddev: ${forecast.stddev_days.toFixed(2)} days`);
    if (forecast.probability_by_target != null && result.summary.dates.target) {
      lines.push(
        `Probability by target (${result.summary.dates.target}): ${Math.round(
          forecast.probability_by_target * 100,
        )}%`,
      );
    }
    if (forecast.histogram.length > 0) {
      lines.push("");
      lines.push("Histogram");
      lines.push(
        formatTable(
          ["Week", "Start", "End", "Runs", "Probability"],
          forecast.histogram.slice(0, 12).map((bucket) => [
            String(bucket.week_index),
            bucket.start_date,
            bucket.end_date,
            String(bucket.count),
            formatPercent(bucket.probability),
          ]),
        ),
      );
    }
  }

  console.log(lines.join("\n"));
}

function runPlanCapacity(trackArg: string, options: PlanCapacityOptions): void {
  const root = resolveRepoRoot();
  const graph = load_graph(coopDir(root));
  const track = normalizeTrack(trackArg);
  const deliveries = Array.from(graph.deliveries.values()).sort((a, b) => a.id.localeCompare(b.id));

  if (deliveries.length === 0) {
    console.log("No deliveries found.");
    return;
  }

  const rows: string[][] = [];
  for (const delivery of deliveries) {
    const result = analyze_feasibility(delivery.id, graph, options.today ?? new Date());
    const util = result.simulation.utilization_by_track.find((entry) => entry.track === track);
    const capacity = result.summary.capacity_hours.by_track[track] ?? util?.capacity_hours ?? 0;
    const allocated = util?.allocated_hours ?? 0;
    if (capacity <= 0 && allocated <= 0) continue;
    const utilization = capacity > 0 ? allocated / capacity : 0;
    const utilText = utilization > 0.85 ? chalk.yellow(formatPercent(utilization)) : formatPercent(utilization);
    rows.push([
      `${delivery.name} (${delivery.id})`,
      delivery.target_date ?? "-",
      result.summary.dates.projected ?? "-",
      formatHours(allocated),
      formatHours(capacity),
      utilText,
      result.status === "FEASIBLE" ? chalk.green("FEASIBLE") : chalk.red("NOT_FEASIBLE"),
    ]);
  }

  if (rows.length === 0) {
    console.log(`No capacity data for track '${track}'.`);
    return;
  }

  console.log(`Track Capacity: ${track}`);
  console.log(
    formatTable(
      ["Delivery", "Target", "Projected", "Allocated", "Capacity", "Utilization", "Status"],
      rows,
    ),
  );
}

/**
 * Registers delivery feasibility and capacity planning commands.
 * [SPEC: Architecture v2.0 §23, Scheduler v2.0 §9]
 */
export function registerPlanCommand(program: Command): void {
  const plan = program.command("plan").description("Planning commands");

  plan
    .command("delivery")
    .description("Analyze delivery feasibility")
    .argument("[name]", "Delivery id or name")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .option("--monte-carlo", "Run Monte Carlo schedule forecast")
    .option("--iterations <n>", "Monte Carlo iterations (default 10000)")
    .option("--workers <n>", "Worker count hint (default 4)")
    .option("--without <taskId>", "Remove a task and its exclusive dependencies from scope")
    .option("--add-member <trackOrProfile>", "Add one default-capacity member to a human profile")
    .option("--target <date>", "Run scenario with a different target date (YYYY-MM-DD)")
    .option("--set <override>", "Override one field, for example TASK-1:priority=p0")
    .action(async (name: string | undefined, options: PlanDeliveryOptions) => {
      await runPlanDelivery(name ?? "", options);
    });

  plan
    .command("capacity")
    .description("Show track capacity utilization across deliveries")
    .argument("<track>", "Track id")
    .option("--today <date>", "Evaluation date (YYYY-MM-DD)")
    .action((track: string, options: PlanCapacityOptions) => {
      runPlanCapacity(track, options);
    });
}
