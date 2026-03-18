import type { CoopEventEmitter } from "../events/emitter";
import { compute_critical_path } from "../graph";
import type { TaskGraph } from "../graph/types";
import type { Delivery } from "../models/delivery";
import type { Task } from "../models/task";
import { analyze_feasibility } from "./feasibility";
import type { VelocityMetrics } from "./velocity";

export type DeliveryRiskType =
  | "behind_schedule"
  | "capacity_crunch"
  | "critical_path_not_started"
  | "high_risk_critical_path";

export interface DetectedDeliveryRisk {
  type: DeliveryRiskType;
  message: string;
  task_ids?: string[];
  track?: string;
}

function toIsoTimestamp(now?: string | Date): string {
  if (typeof now === "string") {
    if (now.includes("T")) return now;
    return `${now}T00:00:00.000Z`;
  }
  const date = now instanceof Date ? now : new Date();
  return date.toISOString();
}

/**
 * Detects delivery risks from feasibility, critical path, and historical velocity.
 * Emits `delivery.at_risk` when an emitter is provided and risks are found.
 * [SPEC: Scheduler v2.0 §5.3]
 */
export function detect_delivery_risks(
  delivery: Delivery,
  graph: TaskGraph,
  velocity: VelocityMetrics,
  options: {
    today?: string | Date;
    eventEmitter?: CoopEventEmitter;
  } = {},
): DetectedDeliveryRisk[] {
  const today = options.today ?? new Date();
  const feasibility = analyze_feasibility(delivery.id, graph, today);
  const criticalPath = compute_critical_path(delivery, graph);
  const risks: DetectedDeliveryRisk[] = [];

  if (
    velocity.trend === "decelerating" &&
    (
      feasibility.status === "NOT_FEASIBLE" ||
      (
        feasibility.summary.dates.target &&
        feasibility.summary.dates.projected &&
        feasibility.summary.dates.projected > feasibility.summary.dates.target
      ) ||
      (typeof feasibility.summary.dates.buffer_days === "number" && feasibility.summary.dates.buffer_days < 0)
    )
  ) {
    risks.push({
      type: "behind_schedule",
      message: `Delivery '${delivery.id}' is slipping while velocity is decelerating.`,
    });
  }

  for (const utilization of feasibility.simulation.utilization_by_track) {
    if (utilization.utilization >= 0.9) {
      risks.push({
        type: "capacity_crunch",
        message: `Track '${utilization.track}' is at ${Math.round(utilization.utilization * 100)}% utilization.`,
        track: utilization.track,
      });
    }
  }

  const notStarted = criticalPath.critical_path.filter((taskId) => {
    const task = graph.nodes.get(taskId);
    return task?.status === "todo" || task?.status === "blocked";
  });
  if (notStarted.length > 0) {
    risks.push({
      type: "critical_path_not_started",
      message: `${notStarted.length} critical path tasks are not started.`,
      task_ids: notStarted,
    });
  }

  const highRiskCritical = criticalPath.critical_path.filter((taskId) => {
    const task = graph.nodes.get(taskId);
    return task?.risk?.level === "high" || task?.risk?.level === "critical";
  });
  if (highRiskCritical.length > 0) {
    risks.push({
      type: "high_risk_critical_path",
      message: `${highRiskCritical.length} high-risk tasks are on the critical path.`,
      task_ids: highRiskCritical,
    });
  }

  if (risks.length > 0) {
    options.eventEmitter?.emit({
      type: "delivery.at_risk",
      timestamp: toIsoTimestamp(today),
      payload: {
        delivery_id: delivery.id,
        status: feasibility.status,
        risks: risks.map((risk) => risk.message),
      },
    });
  }

  return risks;
}
