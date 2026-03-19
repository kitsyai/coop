import type { TaskGraph } from "./types";
import type { ExternalDependencyRef, ExternalDependencyResolution } from "./types";

export type ExternalRepoConfig = {
  base_url: string;
};

export type ExternalDependencyResolverOptions = {
  remotes: Record<string, ExternalRepoConfig>;
  fetch_impl?: typeof fetch;
};

const EXTERNAL_PREFIX = "external:";

export function is_external_dependency(value: string): boolean {
  return value.trim().toLowerCase().startsWith(EXTERNAL_PREFIX);
}

export function parse_external_dependency(value: string): ExternalDependencyRef | null {
  const normalized = value.trim();
  if (!is_external_dependency(normalized)) {
    return null;
  }
  const rest = normalized.slice(EXTERNAL_PREFIX.length);
  const separator = rest.indexOf("/");
  if (separator <= 0 || separator === rest.length - 1) {
    return null;
  }
  const repo = rest.slice(0, separator).trim();
  const taskId = rest.slice(separator + 1).trim();
  if (!repo || !taskId) {
    return null;
  }
  return {
    raw: normalized,
    repo,
    task_id: taskId,
  };
}

export function external_dependencies_for_task(graph: TaskGraph, taskId: string): ExternalDependencyRef[] {
  return [...(graph.external_dependencies?.get(taskId) ?? [])];
}

function joinUrl(baseUrl: string, pathName: string): string {
  return `${baseUrl.replace(/\/+$/g, "")}${pathName.startsWith("/") ? pathName : `/${pathName}`}`;
}

function resolvedStatus(taskStatus: string | null | undefined): ExternalDependencyResolution["status"] {
  if (!taskStatus) return "unknown";
  if (taskStatus === "done" || taskStatus === "canceled") return "resolved";
  return "blocked";
}

export async function resolve_external_dependencies(
  graph: TaskGraph,
  options: ExternalDependencyResolverOptions,
): Promise<Map<string, ExternalDependencyResolution[]>> {
  const fetchImpl = options.fetch_impl ?? fetch;
  const resolutions = new Map<string, ExternalDependencyResolution[]>();
  const externalMap = graph.external_dependencies ?? new Map();

  for (const [taskId, deps] of externalMap.entries()) {
    const results: ExternalDependencyResolution[] = [];
    for (const dep of deps) {
      const remote = options.remotes[dep.repo];
      if (!remote?.base_url) {
        results.push({
          dependency: dep,
          status: "unknown",
          warning: `No API base URL configured for external repo '${dep.repo}'.`,
        });
        continue;
      }

      try {
        const response = await fetchImpl(joinUrl(remote.base_url, `/api/tasks/${encodeURIComponent(dep.task_id)}`));
        if (response.status === 404) {
          results.push({
            dependency: dep,
            status: "missing",
            warning: `External task '${dep.raw}' was not found at ${remote.base_url}.`,
          });
          continue;
        }
        if (!response.ok) {
          results.push({
            dependency: dep,
            status: "unreachable",
            warning: `External task '${dep.raw}' returned HTTP ${response.status}.`,
          });
          continue;
        }

        const payload = (await response.json()) as Record<string, unknown>;
        const taskRecord =
          payload && typeof payload === "object" && payload.task && typeof payload.task === "object"
            ? (payload.task as Record<string, unknown>)
            : payload;
        const taskStatus = typeof taskRecord.status === "string" ? taskRecord.status : null;
        results.push({
          dependency: dep,
          status: resolvedStatus(taskStatus),
          task_status: taskStatus,
          warning:
            resolvedStatus(taskStatus) === "resolved"
              ? undefined
              : `External task '${dep.raw}' is ${taskStatus ?? "unknown"}.`,
        });
      } catch {
        results.push({
          dependency: dep,
          status: "unreachable",
          warning: `External task '${dep.raw}' could not be reached.`,
        });
      }
    }
    resolutions.set(taskId, results);
  }

  return resolutions;
}
