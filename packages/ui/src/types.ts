export type UiStatusCount = {
  status: string;
  count: number;
};

export type UiVelocity = {
  completedRuns: number;
  tasksPerWeek: number;
  hoursPerWeek: number;
  accuracyRatio: number;
  trend: string;
  points: Array<{ label: string; tasksCompleted: number; hoursDelivered: number }>;
};

export type UiTask = {
  id: string;
  title: string;
  status: string;
  priority: string | null;
  track: string | null;
  assignee: string | null;
  readiness: string;
  depth: number;
  dependsOn: string[];
  blocks: string[];
  deliveryIds: string[];
  riskLevel: string | null;
};

export type UiDelivery = {
  id: string;
  name: string;
  status: string;
  targetDate: string | null;
  projectedDate: string | null;
  health: "healthy" | "warning" | "at-risk";
  completionPercent: number;
  totalTasks: number;
  completedTasks: number;
  remainingTasks: number;
  requiredHours: number;
  budgetHours: number | null;
  riskMessages: string[];
  criticalPath: string[];
  utilization: Array<{ track: string; allocatedHours: number; capacityHours: number; utilization: number }>;
  burndown: Array<{ label: string; remaining: number }>;
};

export type UiGraphNode = {
  id: string;
  title: string;
  status: string;
  track: string | null;
  depth: number;
};

export type UiGraphEdge = {
  from: string;
  to: string;
};

export type UiCapacityProfile = {
  id: string;
  type: string;
  totalWeeklyHours: number | null;
  effectiveWeeklyHours: number | null;
  members: number | null;
};

export type UiSnapshot = {
  generatedAt: string;
  repoRoot: string;
  statusCounts: UiStatusCount[];
  velocity: UiVelocity;
  tasks: UiTask[];
  deliveries: UiDelivery[];
  graph: {
    nodes: UiGraphNode[];
    edges: UiGraphEdge[];
  };
  capacityProfiles: UiCapacityProfile[];
};
