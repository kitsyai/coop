import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";

import {
  analyze_feasibility,
  load_graph,
  parseTaskFile,
  resolve_project,
  resolve_external_dependencies,
  type CoopConfig,
  type ExternalDependencyResolution,
  type Task,
  type TaskGraph,
} from "@kitsy/coop-core";

import { resolveDelivery } from "../utils/delivery";
import { readCoopConfig, readCoopIdentity, resolveProject, resolveRepoRoot } from "../utils/repo";

export type ApiServerOptions = {
  fetch_impl?: typeof fetch;
};

type RemoteConfigMap = NonNullable<NonNullable<CoopConfig["api"]>["remotes"]>;

function json(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(`${JSON.stringify(payload, null, 2)}\n`);
}

function workspaceMeta(root: string) {
  const identity = readCoopIdentity(root);
  return {
    instance: {
      id: identity.id,
      name: identity.name,
      aliases: identity.aliases,
    },
    repo: {
      name: identity.repoName,
      root: identity.repoRoot,
    },
  };
}

function notFound(res: ServerResponse, message: string): void {
  json(res, 404, { error: message });
}

function taskSummary(graph: TaskGraph, task: Task, external: ExternalDependencyResolution[] = []) {
  return {
    id: task.id,
    title: task.title,
    type: task.type,
    status: task.status,
    priority: task.priority ?? null,
    track: task.track ?? null,
    assignee: task.assignee ?? null,
    delivery: task.delivery ?? null,
    depends_on: task.depends_on ?? [],
    blocks: Array.from(graph.reverse.get(task.id) ?? new Set<string>()).sort((a, b) => a.localeCompare(b)),
    external_dependencies: external,
  };
}

function taskFileById(root: string, id: string): string | null {
  const tasksDir = path.join(resolveProject(root).root, "tasks");
  if (!fs.existsSync(tasksDir)) return null;
  const entries = fs.readdirSync(tasksDir, { withFileTypes: true });
  const target = `${id}.md`.toLowerCase();
  const match = entries.find((entry) => entry.isFile() && entry.name.toLowerCase() === target);
  return match ? path.join(tasksDir, match.name) : null;
}

function loadRemoteConfig(root: string): RemoteConfigMap {
  const raw = readCoopConfig(root).raw;
  const api = raw.api;
  if (!api || typeof api !== "object" || Array.isArray(api)) {
    return {};
  }
  const remotes = (api as Record<string, unknown>).remotes;
  if (!remotes || typeof remotes !== "object" || Array.isArray(remotes)) {
    return {};
  }
  const out: Record<string, { base_url: string }> = {};
  for (const [name, value] of Object.entries(remotes)) {
    if (!value || typeof value !== "object" || Array.isArray(value)) continue;
    const baseUrl = (value as Record<string, unknown>).base_url;
    if (typeof baseUrl !== "string" || baseUrl.trim().length === 0) continue;
    out[name] = { base_url: baseUrl.trim() };
  }
  return out;
}

async function externalResolutions(root: string, graph: TaskGraph, options: ApiServerOptions) {
  const remotes = loadRemoteConfig(root);
  return resolve_external_dependencies(graph, {
    remotes,
    fetch_impl: options.fetch_impl,
  });
}

function augmentFeasibilityWithExternalRisks(
  result: ReturnType<typeof analyze_feasibility>,
  deliveryTaskIds: Set<string>,
  resolutions: Map<string, ExternalDependencyResolution[]>,
) {
  const blocking = Array.from(resolutions.entries())
    .filter(([taskId]) => deliveryTaskIds.has(taskId))
    .flatMap(([, deps]) => deps)
    .filter((dep) => dep.status !== "resolved");

  if (blocking.length === 0) {
    return result;
  }

  return {
    ...result,
    status: "NOT_FEASIBLE" as const,
    risks: [
      ...result.risks,
      ...blocking.map((dep) => ({
        type: "external_dependencies" as const,
        message: dep.warning ?? `External dependency '${dep.dependency.raw}' is ${dep.status}.`,
        tasks: [dep.dependency.raw],
      })),
    ],
  };
}

export function createApiServer(root: string, options: ApiServerOptions = {}): http.Server {
  const repoRoot = resolveRepoRoot(root);

  return http.createServer(async (req: IncomingMessage, res: ServerResponse) => {
    try {
      if (req.method !== "GET") {
        json(res, 405, { error: "Method not allowed." });
        return;
      }

      const requestUrl = new URL(req.url ?? "/", "http://127.0.0.1");
      const pathname = requestUrl.pathname;
      if (pathname === "/health") {
        json(res, 200, { ok: true, ...workspaceMeta(repoRoot) });
        return;
      }
      if (pathname === "/api/meta") {
        json(res, 200, workspaceMeta(repoRoot));
        return;
      }

      const project = resolveProject(repoRoot);
      const coopPath = project.root;
      const graph = load_graph(coopPath);
      const resolutions = await externalResolutions(repoRoot, graph, options);

      if (pathname === "/api/tasks") {
        const tasks = Array.from(graph.nodes.values())
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((task) => taskSummary(graph, task, resolutions.get(task.id) ?? []));
        json(res, 200, { ...workspaceMeta(repoRoot), tasks });
        return;
      }

      const taskMatch = /^\/api\/tasks\/([^/]+)$/.exec(pathname);
      if (taskMatch?.[1]) {
        const taskId = decodeURIComponent(taskMatch[1]);
        const filePath = taskFileById(repoRoot, taskId);
        if (!filePath) {
          notFound(res, `Task '${taskId}' not found.`);
          return;
        }
        const parsed = parseTaskFile(filePath);
        const task = graph.nodes.get(parsed.task.id) ?? parsed.task;
        json(res, 200, {
          ...workspaceMeta(repoRoot),
          task: {
            ...taskSummary(graph, task, resolutions.get(task.id) ?? []),
            created: task.created,
            updated: task.updated,
            body: parsed.body,
            file_path: path.relative(repoRoot, filePath).replace(/\\/g, "/"),
          },
        });
        return;
      }

      if (pathname === "/api/graph") {
        json(res, 200, {
          ...workspaceMeta(repoRoot),
          nodes: Array.from(graph.nodes.values())
            .sort((a, b) => a.id.localeCompare(b.id))
            .map((task) => taskSummary(graph, task, resolutions.get(task.id) ?? [])),
          edges: Array.from(graph.forward.entries())
            .flatMap(([taskId, deps]) => Array.from(deps).map((depId) => ({ from: depId, to: taskId })))
            .sort((a, b) => `${a.from}:${a.to}`.localeCompare(`${b.from}:${b.to}`)),
          external_dependencies: Object.fromEntries(
            Array.from(resolutions.entries()).map(([taskId, deps]) => [taskId, deps]),
          ),
        });
        return;
      }

      if (pathname === "/api/deliveries") {
        const deliveries = Array.from(graph.deliveries.values())
          .sort((a, b) => a.id.localeCompare(b.id))
          .map((delivery) => ({
            id: delivery.id,
            name: delivery.name,
            status: delivery.status,
            target_date: delivery.target_date,
            scope: {
              include: delivery.scope.include,
              exclude: delivery.scope.exclude,
            },
          }));
        json(res, 200, { ...workspaceMeta(repoRoot), deliveries });
        return;
      }

      const feasibilityMatch = /^\/api\/deliveries\/([^/]+)\/feasibility$/.exec(pathname);
      if (feasibilityMatch?.[1]) {
        const deliveryId = decodeURIComponent(feasibilityMatch[1]);
        const delivery = resolveDelivery(graph, deliveryId);
        const today = requestUrl.searchParams.get("today") ?? new Date();
        const base = analyze_feasibility(delivery.id, graph, today);
        const deliveryTaskIds = new Set(delivery.scope.include.filter((id) => graph.nodes.has(id)));
        const result = augmentFeasibilityWithExternalRisks(base, deliveryTaskIds, resolutions);
        json(res, 200, {
          ...workspaceMeta(repoRoot),
          feasibility: result,
          external_dependencies: Object.fromEntries(
            Array.from(resolutions.entries()).filter(([taskId]) => deliveryTaskIds.has(taskId)),
          ),
        });
        return;
      }

      notFound(res, `Route '${pathname}' not found.`);
    } catch (error) {
      json(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}
