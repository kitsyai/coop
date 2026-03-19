import fs from "node:fs";
import path from "node:path";

import { COOP_EVENT_TYPES, type CoopEventType } from "../events/events";
import { parseYamlFile } from "../parser/yaml-parser";

const EVENT_TYPES = new Set<string>(COOP_EVENT_TYPES);
const PLUGIN_ID_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/i;

export type PluginActionWebhook = {
  type: "webhook";
  url: string;
  template?: string;
  headers?: Record<string, string>;
};

export type PluginActionConsole = {
  type: "console";
  template: string;
};

export type PluginActionGitHubPr = {
  type: "github_pr";
  operation: "create_or_update" | "merge";
  branch?: string;
  base_branch?: string;
  draft?: boolean;
};

export type PluginAction = PluginActionWebhook | PluginActionConsole | PluginActionGitHubPr;

export type PluginTrigger = {
  event: CoopEventType;
  filter?: Record<string, unknown>;
  action: PluginAction;
};

export type PluginManifest = {
  id: string;
  name: string;
  version: string;
  triggers: PluginTrigger[];
  secrets: string[];
  file_path: string;
};

function pluginDir(coopDir: string): string {
  return path.join(coopDir, "plugins");
}

function listPluginFiles(coopDir: string): string[] {
  const dir = pluginDir(coopDir);
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile() && /\.(yml|yaml)$/i.test(entry.name))
    .map((entry) => path.join(dir, entry.name))
    .sort((a, b) => a.localeCompare(b));
}

function asString(value: unknown, field: string, source: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${source}: ${field} must be a non-empty string.`);
  }
  return value.trim();
}

function asStringMap(value: unknown, field: string, source: string): Record<string, string> {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${source}: ${field} must be a mapping of string values.`);
  }
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry !== "string") {
      throw new Error(`${source}: ${field}.${key} must be a string.`);
    }
    out[key] = entry;
  }
  return out;
}

function parseAction(raw: unknown, source: string): PluginAction {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${source}: trigger action must be a mapping object.`);
  }
  const record = raw as Record<string, unknown>;
  const actionType = asString(record.type, "action.type", source).toLowerCase();
  if (actionType === "webhook") {
    const url = asString(record.url, "action.url", source);
    const template = record.template === undefined ? undefined : asString(record.template, "action.template", source);
    const headers = asStringMap(record.headers, "action.headers", source);
    return { type: "webhook", url, template, headers };
  }
  if (actionType === "console") {
    const template = asString(record.template, "action.template", source);
    return { type: "console", template };
  }
  if (actionType === "github_pr") {
    const operation = asString(record.operation, "action.operation", source).toLowerCase();
    if (operation !== "create_or_update" && operation !== "merge") {
      throw new Error(`${source}: unsupported action.operation '${operation}' for github_pr.`);
    }
    const branch = record.branch === undefined ? undefined : asString(record.branch, "action.branch", source);
    const baseBranch =
      record.base_branch === undefined ? undefined : asString(record.base_branch, "action.base_branch", source);
    const draft = record.draft === undefined ? undefined : Boolean(record.draft);
    return {
      type: "github_pr",
      operation,
      branch,
      base_branch: baseBranch,
      draft,
    };
  }
  throw new Error(`${source}: unsupported action.type '${actionType}'.`);
}

function parseTrigger(raw: unknown, source: string, index: number): PluginTrigger {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`${source}: triggers[${index}] must be a mapping object.`);
  }
  const record = raw as Record<string, unknown>;
  const event = asString(record.event, `triggers[${index}].event`, source);
  if (!EVENT_TYPES.has(event)) {
    throw new Error(`${source}: unsupported event '${event}' in triggers[${index}].`);
  }
  const filterRaw = record.filter;
  if (filterRaw !== undefined && (!filterRaw || typeof filterRaw !== "object" || Array.isArray(filterRaw))) {
    throw new Error(`${source}: triggers[${index}].filter must be a mapping object.`);
  }
  const action = parseAction(record.action, `${source} triggers[${index}]`);
  return {
    event: event as CoopEventType,
    filter: filterRaw as Record<string, unknown> | undefined,
    action,
  };
}

function parseSecrets(value: unknown, source: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${source}: secrets must be a list of environment variable names.`);
  }
  return value.map((entry, index) => asString(entry, `secrets[${index}]`, source));
}

function parsePlugin(filePath: string): PluginManifest {
  const source = path.relative(path.dirname(path.dirname(filePath)), filePath);
  const raw = parseYamlFile<Record<string, unknown>>(filePath);
  const id = asString(raw.id, "id", source);
  if (!PLUGIN_ID_PATTERN.test(id)) {
    throw new Error(`${source}: id '${id}' contains invalid characters.`);
  }
  const name = asString(raw.name, "name", source);
  const version = asString(raw.version, "version", source);
  if (!Array.isArray(raw.triggers) || raw.triggers.length === 0) {
    throw new Error(`${source}: triggers must be a non-empty list.`);
  }
  const triggers = raw.triggers.map((entry, index) => parseTrigger(entry, source, index));
  const secrets = parseSecrets(raw.secrets, source);
  return {
    id,
    name,
    version,
    triggers,
    secrets,
    file_path: filePath,
  };
}

/**
 * Loads and validates plugin manifests from .coop/plugins.
 * [SPEC: Architecture v2.0 §19]
 */
export function load_plugins(coopDir: string): PluginManifest[] {
  const files = listPluginFiles(coopDir);
  const plugins = files.map((filePath) => parsePlugin(filePath));
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (seen.has(plugin.id)) {
      throw new Error(`Duplicate plugin id '${plugin.id}'.`);
    }
    seen.add(plugin.id);
  }
  return plugins;
}
