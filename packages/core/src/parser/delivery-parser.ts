import fs from "node:fs";

import { DeliveryStatus } from "../models/enums";
import type { Delivery } from "../models/delivery";
import { parseFrontmatterContent } from "./frontmatter";
import { parseYamlContent } from "./yaml-parser";

export interface ParsedDelivery {
  delivery: Delivery;
  body: string;
  raw: Record<string, unknown>;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.map((entry) => String(entry));
}

function parseDeliveryFromRaw(raw: Record<string, unknown>, source: string): Delivery {
  const id = raw.id;
  const name = raw.name;
  const status = raw.status;

  if (typeof id !== "string" || !id.trim()) throw new Error(`${source}: missing or invalid required field 'id'.`);
  if (typeof name !== "string" || !name.trim()) throw new Error(`${source}: missing or invalid required field 'name'.`);
  if (typeof status !== "string" || !Object.values(DeliveryStatus).includes(status as Delivery["status"])) {
    throw new Error(`${source}: invalid delivery status '${String(status)}'.`);
  }

  const scopeRaw = raw.scope;
  const scopeRecord = typeof scopeRaw === "object" && scopeRaw !== null ? (scopeRaw as Record<string, unknown>) : {};

  return {
    id,
    short_id: typeof raw.short_id === "string" && raw.short_id.trim() ? raw.short_id.trim() : undefined,
    name,
    status: status as Delivery["status"],
    target_date: typeof raw.target_date === "string" ? raw.target_date : null,
    started_date: typeof raw.started_date === "string" ? raw.started_date : null,
    delivered_date: typeof raw.delivered_date === "string" ? raw.delivered_date : null,
    budget: typeof raw.budget === "object" && raw.budget !== null ? (raw.budget as Delivery["budget"]) : {},
    capacity_profiles: asStringArray(raw.capacity_profiles),
    scope: {
      include: asStringArray(scopeRecord.include),
      exclude: asStringArray(scopeRecord.exclude),
    },
    risks: Array.isArray(raw.risks) ? (raw.risks as Delivery["risks"]) : undefined,
    governance:
      typeof raw.governance === "object" && raw.governance !== null
        ? (raw.governance as Delivery["governance"])
        : undefined,
  };
}

function parseDeliveryContentRaw(content: string, source: string): { frontmatter: Record<string, unknown>; body: string } {
  const trimmed = content.trimStart();
  if (trimmed.startsWith("---")) {
    return parseFrontmatterContent(content, source);
  }
  return {
    frontmatter: parseYamlContent<Record<string, unknown>>(content, source),
    body: "",
  };
}

export function parseDeliveryContent(content: string, source = "<content>"): ParsedDelivery {
  const { frontmatter, body } = parseDeliveryContentRaw(content, source);
  return {
    delivery: parseDeliveryFromRaw(frontmatter, source),
    body,
    raw: frontmatter,
  };
}

export function parseDeliveryFile(filePath: string): ParsedDelivery {
  const content = fs.readFileSync(filePath, "utf8");
  return parseDeliveryContent(content, filePath);
}
