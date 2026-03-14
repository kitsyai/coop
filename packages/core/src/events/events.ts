import type { DeliveryStatus, TaskStatus } from "../models/enums";

export const COOP_EVENT_TYPES = [
  "task.created",
  "task.transitioned",
  "task.assigned",
  "delivery.committed",
  "delivery.at_risk",
  "run.started",
  "run.completed",
  "run.failed",
  "graph.cycle_detected",
] as const;

export type CoopEventType = (typeof COOP_EVENT_TYPES)[number];

type BaseEvent<TType extends CoopEventType, TPayload> = {
  type: TType;
  timestamp: string;
  payload: TPayload;
};

export type TaskCreated = BaseEvent<
  "task.created",
  {
    task_id: string;
    title?: string;
    task_type?: string;
    file_path?: string;
  }
>;

export type TaskTransitioned = BaseEvent<
  "task.transitioned",
  {
    task_id: string;
    from: TaskStatus;
    to: TaskStatus;
    actor?: string;
  }
>;

export type TaskAssigned = BaseEvent<
  "task.assigned",
  {
    task_id: string;
    from: string | null;
    to: string | null;
    actor?: string;
  }
>;

export type DeliveryCommitted = BaseEvent<
  "delivery.committed",
  {
    delivery_id: string;
    from: DeliveryStatus;
    to: DeliveryStatus;
    actor?: string;
  }
>;

export type DeliveryAtRisk = BaseEvent<
  "delivery.at_risk",
  {
    delivery_id: string;
    status: "FEASIBLE" | "NOT_FEASIBLE";
    risks: string[];
  }
>;

export type RunStarted = BaseEvent<
  "run.started",
  {
    run_id: string;
    task_id: string;
    executor?: string;
  }
>;

export type RunCompleted = BaseEvent<
  "run.completed",
  {
    run_id: string;
    task_id: string;
    duration_ms?: number;
  }
>;

export type RunFailed = BaseEvent<
  "run.failed",
  {
    run_id: string;
    task_id: string;
    error: string;
  }
>;

export type GraphCycleDetected = BaseEvent<
  "graph.cycle_detected",
  {
    cycle: string[];
  }
>;

export type CoopEvent =
  | TaskCreated
  | TaskTransitioned
  | TaskAssigned
  | DeliveryCommitted
  | DeliveryAtRisk
  | RunStarted
  | RunCompleted
  | RunFailed
  | GraphCycleDetected;

export type EventByType = {
  "task.created": TaskCreated;
  "task.transitioned": TaskTransitioned;
  "task.assigned": TaskAssigned;
  "delivery.committed": DeliveryCommitted;
  "delivery.at_risk": DeliveryAtRisk;
  "run.started": RunStarted;
  "run.completed": RunCompleted;
  "run.failed": RunFailed;
  "graph.cycle_detected": GraphCycleDetected;
};
