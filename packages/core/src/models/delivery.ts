import type { DeliveryStatus, RiskLevel } from "./enums";

export interface DeliveryBudget {
  engineering_hours?: number;
  cost_usd?: number;
}

export interface DeliveryScope {
  include: string[];
  exclude: string[];
}

export interface DeliveryRisk {
  id: string;
  description: string;
  probability: RiskLevel;
  impact: RiskLevel;
  mitigation?: string;
}

export interface DeliveryGovernance {
  owner?: string;
  stakeholders?: string[];
  review_cadence?: string;
}

export interface Delivery {
  id: string;
  short_id?: string;
  name: string;
  status: DeliveryStatus;
  target_date: string | null;
  started_date: string | null;
  delivered_date: string | null;
  budget: DeliveryBudget;
  capacity_profiles: string[];
  scope: DeliveryScope;
  risks?: DeliveryRisk[];
  governance?: DeliveryGovernance;
}
