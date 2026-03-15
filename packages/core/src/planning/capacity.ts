import type { Delivery } from "../models/delivery";
import type { HumanResource, ResourceProfile } from "../models/resource";
import type { Task } from "../models/task";
import type { Track } from "../models/track";
import type { TaskGraph } from "../graph/types";
import { task_effort_hours } from "./estimation";

export interface CapacityLedger {
  slots: Map<string, Map<number, number>>;
  weeks: Map<number, { start: string; end: string }>;
  ai_tokens: Map<string, number>;
  ai_tokens_by_agent: Map<string, Map<string, number>>;
  ai_tokens_consumed_by_agent: Map<string, Map<string, number>>;
}

export interface AllocationResult {
  success: boolean;
  reason?: "capacity_exhausted" | "ai_capacity_exhausted";
  start_week?: number;
  end_week?: number;
  duration_weeks?: number;
}

function toDate(value: string | Date): Date {
  if (value instanceof Date) return new Date(value.getTime());
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.valueOf())) {
    throw new Error(`Invalid date value '${value}'.`);
  }
  return parsed;
}

function isoDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function startOfWeek(date: Date): Date {
  const copy = new Date(date.getTime());
  const day = copy.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  copy.setUTCDate(copy.getUTCDate() + offset);
  copy.setUTCHours(0, 0, 0, 0);
  return copy;
}

function endOfWeek(date: Date): Date {
  const start = startOfWeek(date);
  const end = new Date(start.getTime());
  end.setUTCDate(end.getUTCDate() + 6);
  end.setUTCHours(0, 0, 0, 0);
  return end;
}

function addDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function isBusinessDay(date: Date): boolean {
  const day = date.getUTCDay();
  return day >= 1 && day <= 5;
}

function overlapBusinessDays(from: Date, to: Date, weekStart: Date, weekEnd: Date): number {
  const start = from > weekStart ? from : weekStart;
  const end = to < weekEnd ? to : weekEnd;
  if (start > end) return 0;

  let count = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end) {
    if (isBusinessDay(cursor)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

function clampPercent(input: number | undefined): number {
  if (!Number.isFinite(input)) return 0;
  return Math.min(100, Math.max(0, Number(input)));
}

function normalizeTrackKey(input: string): string {
  return input.trim().toLowerCase();
}

function normalizeAgentKey(input: string): string {
  return input.trim().toLowerCase();
}

function simplifiedTrackKeyFromProfile(profileId: string): string | null {
  const lower = profileId.toLowerCase();
  if (lower.endsWith("_team")) return lower.slice(0, -5);
  if (lower.endsWith("-team")) return lower.slice(0, -5);
  if (lower.endsWith("_cluster")) return lower.slice(0, -8);
  if (lower.endsWith("-cluster")) return lower.slice(0, -8);
  return null;
}

function valuesOfResources(resources: Map<string, ResourceProfile> | ResourceProfile[]): ResourceProfile[] {
  if (Array.isArray(resources)) return resources;
  return [...resources.values()];
}

function selectedProfiles(delivery: Delivery, resources: ResourceProfile[]): ResourceProfile[] {
  if (!delivery.capacity_profiles || delivery.capacity_profiles.length === 0) {
    return resources;
  }
  const wanted = new Set(delivery.capacity_profiles.map((id) => id.toLowerCase()));
  return resources.filter((profile) => wanted.has(profile.id.toLowerCase()));
}

function selectedHumanProfiles(delivery: Delivery, resources: ResourceProfile[]): HumanResource[] {
  return selectedProfiles(delivery, resources).filter((profile): profile is HumanResource => profile.type === "human");
}

function dailyHours(memberHoursPerWeek: number): number {
  return memberHoursPerWeek / 5;
}

/**
 * Computes net weekly human capacity after calendar and overhead adjustments.
 * [SPEC: Architecture v2.0 §9]
 */
export function effective_weekly_hours(profile: HumanResource, week_start: string | Date, week_end: string | Date): number {
  const weekStart = toDate(week_start);
  const weekEnd = toDate(week_end);

  let gross = 0;
  for (const member of profile.members) {
    const baseHours = member.hours_per_week ?? profile.defaults?.hours_per_week ?? 0;
    let available = baseHours;

    for (const window of member.availability ?? []) {
      const from = toDate(window.from);
      const to = toDate(window.to);
      const overlapDays = overlapBusinessDays(from, to, weekStart, weekEnd);
      if (overlapDays <= 0) continue;

      const unavailablePerDay = Math.max(0, dailyHours(baseHours) - Math.max(0, window.hours_per_day));
      available -= overlapDays * unavailablePerDay;
    }

    gross += Math.max(0, available);
  }

  const meetings = clampPercent(profile.overhead?.meetings_percent);
  const contextSwitch = clampPercent(profile.overhead?.context_switch_percent);
  const meetingFactor = 1 - meetings / 100;
  const contextFactor = 1 - contextSwitch / 100;
  return gross * meetingFactor * contextFactor;
}

function effective_ai_tokens_per_day(profile: ResourceProfile): number {
  if (profile.type !== "ai") return 0;
  return profile.agents.reduce((sum, agent) => sum + Math.max(0, agent.token_limit_per_day ?? 0), 0);
}

function ai_tokens_per_agent(profile: ResourceProfile): Array<{ id: string; limit: number }> {
  if (profile.type !== "ai") return [];
  return profile.agents.map((agent) => ({
    id: normalizeAgentKey(agent.id),
    limit: Math.max(0, agent.token_limit_per_day ?? 0),
  }));
}

function addSlot(slots: Map<string, Map<number, number>>, trackId: string, week: number, hours: number): void {
  const key = normalizeTrackKey(trackId);
  const byWeek = slots.get(key) ?? new Map<number, number>();
  byWeek.set(week, (byWeek.get(week) ?? 0) + hours);
  slots.set(key, byWeek);
}

/**
 * Builds per-track weekly capacity and AI token ledgers for a delivery horizon.
 * [SPEC: Scheduler v2.0 §3 Stage 4]
 */
export function build_capacity_ledger(
  delivery: Delivery,
  resources: Map<string, ResourceProfile> | ResourceProfile[],
  today: string | Date,
): CapacityLedger {
  const allResources = valuesOfResources(resources);
  const start = startOfWeek(toDate(today));
  const target = delivery.target_date ? toDate(delivery.target_date) : addDays(start, 7 * 8);
  const finalWeekStart = startOfWeek(target);

  const weeks = new Map<number, { start: string; end: string }>();
  const slots = new Map<string, Map<number, number>>();
  const ai_tokens = new Map<string, number>();
  const ai_tokens_by_agent = new Map<string, Map<string, number>>();
  const ai_tokens_consumed_by_agent = new Map<string, Map<string, number>>();

  const humans = selectedHumanProfiles(delivery, allResources);
  const selected = selectedProfiles(delivery, allResources);

  let weekIndex = 0;
  for (let cursor = new Date(start.getTime()); cursor <= finalWeekStart; cursor = addDays(cursor, 7), weekIndex += 1) {
    const weekStart = new Date(cursor.getTime());
    const weekEnd = endOfWeek(weekStart);
    weeks.set(weekIndex, { start: isoDate(weekStart), end: isoDate(weekEnd) });

    const totalHours = humans.reduce((sum, profile) => sum + effective_weekly_hours(profile, weekStart, weekEnd), 0);
    addSlot(slots, "unassigned", weekIndex, totalHours);

    for (const profile of humans) {
      const hours = effective_weekly_hours(profile, weekStart, weekEnd);
      addSlot(slots, profile.id, weekIndex, hours);
      const simplified = simplifiedTrackKeyFromProfile(profile.id);
      if (simplified) {
        addSlot(slots, simplified, weekIndex, hours);
      }
    }
  }

  const aiProfiles = selected.filter((profile) => profile.type === "ai");
  const defaultTokensPerDay = aiProfiles.reduce((sum, profile) => sum + effective_ai_tokens_per_day(profile), 0);
  const tokenWindowEnd = delivery.target_date ? toDate(delivery.target_date) : addDays(start, 7 * 8);
  for (let day = new Date(start.getTime()); day <= tokenWindowEnd; day = addDays(day, 1)) {
    const dayKey = isoDate(day);
    ai_tokens.set(dayKey, defaultTokensPerDay);
    for (const profile of aiProfiles) {
      for (const agent of ai_tokens_per_agent(profile)) {
        const byDay = ai_tokens_by_agent.get(agent.id) ?? new Map<string, number>();
        byDay.set(dayKey, (byDay.get(dayKey) ?? 0) + agent.limit);
        ai_tokens_by_agent.set(agent.id, byDay);
      }
    }
  }

  return {
    slots,
    weeks,
    ai_tokens,
    ai_tokens_by_agent,
    ai_tokens_consumed_by_agent,
  };
}

function findTrackSlots(ledger: CapacityLedger, trackId: string | undefined): Map<number, number> | null {
  const normalized = normalizeTrackKey(trackId ?? "unassigned");
  return ledger.slots.get(normalized) ?? ledger.slots.get("unassigned") ?? null;
}

/**
 * Attempts to allocate task effort into contiguous weekly slots for its track.
 * [SPEC: Scheduler v2.0 §3 Stage 4]
 */
export function allocate(ledger: CapacityLedger, task: Task, start_week: number): AllocationResult {
  const trackSlots = findTrackSlots(ledger, task.track);
  if (!trackSlots) {
    return { success: false, reason: "capacity_exhausted" };
  }

  let hoursRemaining = task_effort_hours(task);
  let week = start_week;
  while (hoursRemaining > 0) {
    const available = trackSlots.get(week);
    if (available == null) {
      return { success: false, reason: "capacity_exhausted" };
    }

    const take = Math.min(hoursRemaining, available);
    trackSlots.set(week, available - take);
    hoursRemaining -= take;
    if (hoursRemaining > 0) {
      week += 1;
    }
  }

  return {
    success: true,
    start_week,
    end_week: week,
    duration_weeks: week - start_week + 1,
  };
}

/**
 * Validates current in-progress count against track max concurrent limit.
 * [SPEC: Architecture v2.0 §8]
 */
export function check_wip(track: Track | undefined, graph: TaskGraph): boolean {
  if (!track) return true;
  const limit = track.constraints?.max_concurrent_tasks;
  if (!Number.isFinite(limit) || Number(limit) <= 0) return true;

  let inProgressCount = 0;
  for (const task of graph.nodes.values()) {
    if ((task.track ?? "unassigned") !== track.id) continue;
    if (task.status === "in_progress" || task.status === "in_review") {
      inProgressCount += 1;
    }
  }

  return inProgressCount < Number(limit);
}

/**
 * Reserves AI token budget for an AI/hybrid task on a given execution day.
 * [SPEC: Scheduler v2.0 §4.6]
 */
export function allocate_ai(ledger: CapacityLedger, task: Task, day: string, fallback_tokens = 50_000): AllocationResult {
  const tokensNeeded =
    task.resources?.ai_tokens ?? task.execution?.constraints?.max_tokens ?? fallback_tokens;
  const preferredAgent = task.execution?.agent?.trim().toLowerCase();
  const dayKey = day;

  if (preferredAgent && ledger.ai_tokens_by_agent.size > 0) {
    const allocated = allocate_ai_tokens(ledger, preferredAgent, tokensNeeded, dayKey);
    if (allocated) {
      return { success: true };
    }
  }

  if (ledger.ai_tokens_by_agent.size > 0) {
    const candidates = Array.from(ledger.ai_tokens_by_agent.keys()).sort((a, b) => a.localeCompare(b));
    for (const agentId of candidates) {
      if (preferredAgent && agentId === preferredAgent) continue;
      const allocated = allocate_ai_tokens(ledger, agentId, tokensNeeded, dayKey);
      if (allocated) {
        return { success: true };
      }
    }
  }

  const available = ledger.ai_tokens.get(dayKey) ?? 0;
  if (tokensNeeded > available) {
    return { success: false, reason: "ai_capacity_exhausted" };
  }

  ledger.ai_tokens.set(dayKey, available - tokensNeeded);
  return { success: true };
}

/**
 * Reserves AI tokens for a specific agent on a specific day.
 * [SPEC: Scheduler v2.0 Â§4.6]
 */
export function allocate_ai_tokens(
  ledger: CapacityLedger,
  agent: string,
  tokens: number,
  day: string,
): boolean {
  const normalizedAgent = normalizeAgentKey(agent);
  if (tokens <= 0) return true;

  const byDay = ledger.ai_tokens_by_agent.get(normalizedAgent);
  if (!byDay) return false;

  const available = byDay.get(day) ?? 0;
  if (tokens > available) return false;

  byDay.set(day, available - tokens);
  ledger.ai_tokens_by_agent.set(normalizedAgent, byDay);

  const consumed = ledger.ai_tokens_consumed_by_agent.get(normalizedAgent) ?? new Map<string, number>();
  consumed.set(day, (consumed.get(day) ?? 0) + tokens);
  ledger.ai_tokens_consumed_by_agent.set(normalizedAgent, consumed);

  const totalAvailable = ledger.ai_tokens.get(day) ?? 0;
  ledger.ai_tokens.set(day, Math.max(0, totalAvailable - tokens));
  return true;
}

/**
 * Returns remaining AI tokens for an agent/day pair from the capacity ledger.
 * [SPEC: Scheduler v2.0 Â§4.6]
 */
export function get_remaining_tokens(ledger: CapacityLedger, agent: string, day: string): number {
  const normalizedAgent = normalizeAgentKey(agent);
  const byDay = ledger.ai_tokens_by_agent.get(normalizedAgent);
  if (!byDay) return 0;
  return byDay.get(day) ?? 0;
}
