import fs from "node:fs";
import path from "node:path";

import type { CoopEvent } from "../events/events";
import type { TaskGraph } from "../graph/types";
import { load_plugins, type PluginAction, type PluginManifest, type PluginTrigger } from "./plugin-loader";

type EnvMap = Record<string, string | undefined>;

export type PluginRunRecord = {
  plugin_id: string;
  plugin_name: string;
  trigger_event: string;
  action_type: string;
  success: boolean;
  status_code?: number;
  error?: string;
  message?: string;
  timestamp: string;
};

export type PluginRunOptions = {
  graph?: TaskGraph;
  env?: EnvMap;
  fetch_impl?: typeof fetch;
  action_handlers?: Partial<Record<PluginAction["type"], PluginActionHandler>>;
};

export type PluginActionHandlerResult = {
  statusCode?: number;
  message?: string;
};

export type PluginActionHandler = (
  plugin: PluginManifest,
  trigger: PluginTrigger,
  action: PluginAction,
  context: TemplateContext,
  env: EnvMap,
) => Promise<PluginActionHandlerResult>;

type TemplateContext = {
  event: Record<string, unknown>;
  task?: Record<string, unknown>;
  delivery?: Record<string, unknown>;
};

function isObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function resolvePathValue(input: Record<string, unknown>, pathExpr: string): unknown {
  const tokens = pathExpr.split(".").map((entry) => entry.trim()).filter(Boolean);
  if (tokens.length === 0) return undefined;
  let cursor: unknown = input;
  for (const token of tokens) {
    if (!isObject(cursor)) return undefined;
    cursor = cursor[token];
  }
  return cursor;
}

function renderTemplate(template: string, context: TemplateContext): string {
  return template.replace(/{{\s*([^}]+?)\s*}}/g, (_, expr: string) => {
    const value = resolvePathValue(context as unknown as Record<string, unknown>, expr);
    if (value === null || value === undefined) return "";
    if (typeof value === "object") return JSON.stringify(value);
    return String(value);
  });
}

function resolveSecrets(template: string, env: EnvMap, plugin: PluginManifest): string {
  return template.replace(/\$\{([A-Z0-9_]+)\}/g, (_, secretName: string) => {
    if (!plugin.secrets.includes(secretName)) {
      throw new Error(`Plugin '${plugin.id}' references undeclared secret '${secretName}'.`);
    }
    const value = env[secretName];
    if (!value) {
      throw new Error(`Plugin '${plugin.id}' missing environment value for '${secretName}'.`);
    }
    return value;
  });
}

function filterMatches(filter: Record<string, unknown> | undefined, eventView: Record<string, unknown>): boolean {
  if (!filter) return true;
  for (const [key, expected] of Object.entries(filter)) {
    const actual = resolvePathValue(eventView, key);
    if (Array.isArray(expected)) {
      const allowed = expected.map((entry) => String(entry));
      if (!allowed.includes(String(actual))) return false;
      continue;
    }
    if (String(actual) !== String(expected)) return false;
  }
  return true;
}

function eventTemplateView(event: CoopEvent): Record<string, unknown> {
  return {
    type: event.type,
    timestamp: event.timestamp,
    ...(event.payload as Record<string, unknown>),
  };
}

function buildContext(event: CoopEvent, graph?: TaskGraph): TemplateContext {
  const context: TemplateContext = {
    event: eventTemplateView(event),
  };

  if (graph) {
    const payload = event.payload as Record<string, unknown>;
    const taskId = typeof payload.task_id === "string" ? payload.task_id : undefined;
    const deliveryId = typeof payload.delivery_id === "string" ? payload.delivery_id : undefined;
    if (taskId) {
      const task = graph.nodes.get(taskId);
      if (task) {
        context.task = task as unknown as Record<string, unknown>;
      }
    }
    if (deliveryId) {
      const delivery = graph.deliveries.get(deliveryId);
      if (delivery) {
        context.delivery = delivery as unknown as Record<string, unknown>;
      }
    }
  }

  return context;
}

function appendRunLog(coopDir: string, record: PluginRunRecord): void {
  const runsDir = path.join(coopDir, "runs");
  fs.mkdirSync(runsDir, { recursive: true });
  const logPath = path.join(runsDir, "plugin-events.log");
  fs.appendFileSync(logPath, `${JSON.stringify(record)}\n`, "utf8");
}

async function executeWebhookAction(
  plugin: PluginManifest,
  trigger: PluginTrigger,
  action: Extract<PluginAction, { type: "webhook" }>,
  context: TemplateContext,
  env: EnvMap,
  fetchImpl: typeof fetch,
): Promise<{ statusCode?: number; message?: string }> {
  const resolvedUrl = resolveSecrets(action.url, env, plugin);
  const template = action.template ?? "{{ event.type }}";
  const body = renderTemplate(resolveSecrets(template, env, plugin), context);
  const headers: Record<string, string> = {
    "content-type": "text/plain; charset=utf-8",
  };
  for (const [key, value] of Object.entries(action.headers ?? {})) {
    headers[key] = resolveSecrets(value, env, plugin);
  }
  const response = await fetchImpl(resolvedUrl, {
    method: "POST",
    headers,
    body,
  });
  return {
    statusCode: response.status,
    message: `${trigger.event} -> ${response.status}`,
  };
}

function executeConsoleAction(
  plugin: PluginManifest,
  action: Extract<PluginAction, { type: "console" }>,
  context: TemplateContext,
  env: EnvMap,
): { message: string } {
  const template = resolveSecrets(action.template, env, plugin);
  const message = renderTemplate(template, context);
  console.log(`[COOP][plugin:${plugin.id}] ${message}`);
  return { message };
}

async function executeCustomAction(
  plugin: PluginManifest,
  trigger: PluginTrigger,
  action: PluginAction,
  context: TemplateContext,
  env: EnvMap,
  actionHandlers: Partial<Record<PluginAction["type"], PluginActionHandler>>,
): Promise<PluginActionHandlerResult> {
  const handler = actionHandlers[action.type];
  if (!handler) {
    throw new Error(`Plugin action '${action.type}' requires a registered action handler.`);
  }
  return handler(plugin, trigger, action, context, env);
}

/**
 * Runs matching plugin triggers for a single event.
 * [SPEC: Architecture v2.0 §19]
 */
export async function run_plugins_for_event(
  coopDir: string,
  event: CoopEvent,
  options: PluginRunOptions = {},
): Promise<PluginRunRecord[]> {
  const env = options.env ?? (process.env as EnvMap);
  const fetchImpl = options.fetch_impl ?? fetch;
  const graph = options.graph;
  const actionHandlers = options.action_handlers ?? {};

  const plugins = load_plugins(coopDir);
  const context = buildContext(event, graph);
  const eventView = context.event;
  const results: PluginRunRecord[] = [];

  for (const plugin of plugins) {
    for (const trigger of plugin.triggers) {
      if (trigger.event !== event.type) continue;
      if (!filterMatches(trigger.filter, eventView)) continue;

      const base: PluginRunRecord = {
        plugin_id: plugin.id,
        plugin_name: plugin.name,
        trigger_event: trigger.event,
        action_type: trigger.action.type,
        success: false,
        timestamp: new Date().toISOString(),
      };

      try {
        if (trigger.action.type === "webhook") {
          const result = await executeWebhookAction(plugin, trigger, trigger.action, context, env, fetchImpl);
          base.success = true;
          base.status_code = result.statusCode;
          base.message = result.message;
        } else if (trigger.action.type === "console") {
          const result = executeConsoleAction(plugin, trigger.action, context, env);
          base.success = true;
          base.message = result.message;
        } else {
          const result = await executeCustomAction(plugin, trigger, trigger.action, context, env, actionHandlers);
          base.success = true;
          base.status_code = result.statusCode;
          base.message = result.message;
        }
      } catch (error) {
        base.success = false;
        base.error = error instanceof Error ? error.message : String(error);
      }

      appendRunLog(coopDir, base);
      results.push(base);
    }
  }

  return results;
}
