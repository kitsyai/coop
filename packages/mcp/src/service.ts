import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

import {
  TaskStatus,
  TaskType,
  analyze_feasibility,
  coop_project_config_path,
  resolve_project,
  load_graph,
  parseTaskFile,
  parseYamlFile,
  schedule_next,
  stringifyFrontmatter,
  transition,
  validateStructural,
  writeTask,
  type Delivery,
  type Task,
  type TaskGraph,
} from "@kitsy/coop-core";

export type TaskListFilters = {
  status?: string;
  track?: string;
  assignee?: string;
  delivery?: string;
  limit?: number;
};

export type GraphNextFilters = {
  track?: string;
  limit?: number;
  today?: string;
};

export type TransitionTaskInput = {
  id: string;
  status: string;
  actor?: string;
};

export type CreateTaskInput = {
  id?: string;
  title: string;
  type?: string;
  status?: string;
  track?: string;
  priority?: string;
  assignee?: string;
  delivery?: string;
  tags?: string[];
  depends_on?: string[];
  body?: string;
};

type CoopConfigShape = {
  project?: {
    name?: string;
    id?: string;
    aliases?: string[];
  };
  id_prefixes?: {
    task?: string;
  };
  id?: {
    naming?: string;
    seq_padding?: number;
  };
};

function toIsoDate(value = new Date()): string {
  return value.toISOString().slice(0, 10);
}

function sanitizeIdPart(input: string, fallback: string, maxLength = 16): string {
  const normalized = input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  if (!normalized) return fallback;
  return normalized.slice(0, maxLength);
}

function inferActor(root: string): string {
  const envValue =
    process.env.COOP_ID_NAMESPACE ||
    process.env.GIT_AUTHOR_NAME ||
    process.env.GIT_COMMITTER_NAME ||
    process.env.GIT_AUTHOR_EMAIL ||
    process.env.GIT_COMMITTER_EMAIL ||
    process.env.USERNAME ||
    process.env.USER;
  if (envValue) {
    return envValue.split("@")[0] ?? envValue;
  }

  const email = spawnSync("git", ["config", "--get", "user.email"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  }).stdout.trim();
  if (email) {
    return email.split("@")[0] ?? email;
  }

  const name = spawnSync("git", ["config", "--get", "user.name"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  }).stdout.trim();
  if (name) return name;

  return os.userInfo().username;
}

function shortDateToken(now = new Date()): string {
  return now.toISOString().slice(2, 10).replace(/-/g, "");
}

function randomToken(): string {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

function readConfig(root: string): CoopConfigShape {
  const projectRoot = resolve_project(root, {
    project: process.env.COOP_PROJECT_ID,
    require: true,
  }).root;
  const configPath = coop_project_config_path(projectRoot);
  if (!fs.existsSync(configPath)) {
    return {};
  }
  return parseYamlFile<CoopConfigShape>(configPath);
}

function sequenceForPattern(existingIds: string[], prefix: string, suffix: string): number {
  const escapedPrefix = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedSuffix = suffix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`^${escapedPrefix}(\\d+)${escapedSuffix}$`);
  let max = 0;
  for (const id of existingIds) {
    const match = regex.exec(id);
    if (!match) continue;
    const next = Number(match[1]);
    if (Number.isInteger(next) && next > max) {
      max = next;
    }
  }
  return max + 1;
}

function renderIdTemplate(root: string, existingIds: string[], input: CreateTaskInput): string {
  const config = readConfig(root);
  const prefix = sanitizeIdPart(config.id_prefixes?.task ?? "PM", "PM", 12);
  const actor = sanitizeIdPart(inferActor(root), "USER", 16);
  const title = sanitizeIdPart(input.title, "TASK", 24);
  const track = sanitizeIdPart(input.track ?? "UNASSIGNED", "UNASSIGNED", 16);
  const status = sanitizeIdPart(input.status ?? "TODO", "TODO", 16);
  const type = sanitizeIdPart(input.type ?? "TASK", "TASK", 16);
  const template = config.id?.naming?.trim() || "<TYPE>-<USER>-<YYMMDD>-<RAND>";
  const seqPadding = Number.isInteger(config.id?.seq_padding) ? Number(config.id?.seq_padding) : 0;

  const base = template.replace(/<([^>]+)>/g, (_, rawToken: string) => {
    const token = rawToken.toUpperCase();
    if (token === "PREFIX") return prefix;
    if (token === "TYPE" || token === "ENTITY") return type;
    if (token === "USER") return actor;
    if (token === "YYMMDD") return shortDateToken();
    if (token === "RAND") return randomToken();
    if (token === "TITLE") return title;
    if (token === "TRACK") return track;
    if (token === "STATUS") return status;
    if (token === "SEQ") return "__SEQ__";
    return sanitizeIdPart(token, token);
  });

  const normalized = sanitizeIdPart(base, "PM-TASK", 64);
  if (!normalized.includes("__SEQ__")) {
    return normalized;
  }

  const upperExisting = existingIds.map((id) => id.toUpperCase());
  const [head, tail] = normalized.split("__SEQ__");
  const next = sequenceForPattern(upperExisting, head ?? "", tail ?? "");
  const sequence = seqPadding > 0 ? String(next).padStart(seqPadding, "0") : String(next);
  return `${head ?? ""}${sequence}${tail ?? ""}`;
}

function walkFiles(dirPath: string): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const out: string[] = [];
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(fullPath));
      continue;
    }
    if (entry.isFile() && fullPath.toLowerCase().endsWith(".md")) {
      out.push(fullPath);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function taskFileById(root: string, id: string): string {
  const taskDir = path.join(
    resolve_project(root, {
      project: process.env.COOP_PROJECT_ID,
      require: true,
    }).root,
    "tasks",
  );
  const wanted = `${id}.md`.toLowerCase();
  const match = walkFiles(taskDir).find((filePath) => path.basename(filePath).toLowerCase() === wanted);
  if (!match) {
    throw new Error(`Task '${id}' not found.`);
  }
  return match;
}

function resolveDelivery(graph: TaskGraph, nameOrId: string): Delivery {
  const direct = graph.deliveries.get(nameOrId);
  if (direct) return direct;
  const match = Array.from(graph.deliveries.values()).find(
    (delivery) => delivery.name.toLowerCase() === nameOrId.toLowerCase(),
  );
  if (match) return match;
  throw new Error(`Delivery '${nameOrId}' not found.`);
}

function deliveryScopeIds(delivery: Delivery): Set<string> {
  const include = new Set(delivery.scope.include);
  for (const excluded of delivery.scope.exclude) {
    include.delete(excluded);
  }
  return include;
}

function taskSummary(graph: TaskGraph, task: Task) {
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
    tags: task.tags ?? [],
  };
}

function textJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export function resolveRepoRoot(start = process.cwd()): string {
  let current = path.resolve(start);
  while (true) {
    if (fs.existsSync(path.join(current, ".coop"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(start);
    }
    current = parent;
  }
}

export class CoopMcpService {
  readonly repoRoot: string;
  readonly coopDir: string;
  readonly projectId: string;

  constructor(
    repoRoot = resolveRepoRoot(process.env.COOP_REPO_ROOT ?? process.cwd()),
    projectId = process.env.COOP_PROJECT_ID,
  ) {
    this.repoRoot = path.resolve(repoRoot);
    const project = resolve_project(this.repoRoot, { project: projectId, require: true });
    this.projectId = project.id;
    this.coopDir = project.root;
    if (!fs.existsSync(this.coopDir)) {
      throw new Error(`Missing COOP project directory at ${this.coopDir}.`);
    }
  }

  loadGraph(): TaskGraph {
    return load_graph(this.coopDir);
  }

  workspaceInfo() {
    const config = readConfig(this.repoRoot);
    const repoName = path.basename(this.repoRoot);
    return {
      instance: {
        id: config.project?.id?.trim() || this.projectId || repoName,
        name: config.project?.name?.trim() || repoName,
        aliases: (config.project?.aliases ?? []).filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0),
      },
      repo: {
        name: repoName,
        root: this.repoRoot,
      },
    };
  }

  listTasks(filters: TaskListFilters = {}) {
    const graph = this.loadGraph();
    let tasks = Array.from(graph.nodes.values());

    if (filters.delivery) {
      const delivery = resolveDelivery(graph, filters.delivery);
      const scopeIds = deliveryScopeIds(delivery);
      tasks = tasks.filter((task) => scopeIds.has(task.id));
    }
    if (filters.status) {
      tasks = tasks.filter((task) => task.status === filters.status);
    }
    if (filters.track) {
      tasks = tasks.filter((task) => (task.track ?? "unassigned") === filters.track);
    }
    if (filters.assignee) {
      tasks = tasks.filter((task) => (task.assignee ?? "") === filters.assignee);
    }

    tasks.sort((a, b) => a.id.localeCompare(b.id));
    const limit = typeof filters.limit === "number" && filters.limit > 0 ? filters.limit : undefined;
    const limited = typeof limit === "number" ? tasks.slice(0, limit) : tasks;
    return limited.map((task) => taskSummary(graph, task));
  }

  showTask(id: string) {
    const graph = this.loadGraph();
    const filePath = taskFileById(this.repoRoot, id);
    const parsed = parseTaskFile(filePath);
    const task = graph.nodes.get(parsed.task.id) ?? parsed.task;
    return {
      ...taskSummary(graph, task),
      created: task.created,
      updated: task.updated,
      body: parsed.body,
      raw: parsed.raw,
      execution: task.execution ?? null,
      estimate: task.estimate ?? null,
      risk: task.risk ?? null,
      resources: task.resources ?? null,
      file_path: path.relative(this.repoRoot, filePath).replace(/\\/g, "/"),
    };
  }

  graphNext(filters: GraphNextFilters = {}) {
    const graph = this.loadGraph();
    return schedule_next(graph, {
      track: filters.track,
      today: filters.today,
      limit: filters.limit,
    }).map((entry) => ({
      id: entry.task.id,
      title: entry.task.title,
      score: Number(entry.score.toFixed(2)),
      track: entry.task.track ?? null,
      priority: entry.task.priority ?? null,
      fits_capacity: entry.fits_capacity,
      fits_wip: entry.fits_wip,
    }));
  }

  planDelivery(nameOrId: string, today?: string) {
    const graph = this.loadGraph();
    const delivery = resolveDelivery(graph, nameOrId);
    const result = analyze_feasibility(delivery.id, graph, today ?? new Date());
    return {
      delivery: {
        id: delivery.id,
        name: delivery.name,
        status: delivery.status,
        target_date: delivery.target_date,
      },
      result,
    };
  }

  transitionTask(input: TransitionTaskInput) {
    const target = input.status.toLowerCase();
    if (!Object.values(TaskStatus).includes(target as Task["status"])) {
      throw new Error(`Invalid target status '${input.status}'.`);
    }

    const graph = this.loadGraph();
    const filePath = taskFileById(this.repoRoot, input.id);
    const parsed = parseTaskFile(filePath);
    const dependencyStatuses = new Map<string, Task["status"]>();
    for (const depId of parsed.task.depends_on ?? []) {
      const depTask = graph.nodes.get(depId);
      if (depTask) {
        dependencyStatuses.set(depId, depTask.status);
      }
    }

    const result = transition(parsed.task, target as Task["status"], {
      actor: input.actor ?? inferActor(this.repoRoot),
      dependencyStatuses,
    });
    if (!result.success) {
      throw new Error(result.error ?? "Transition failed.");
    }

    const structural = validateStructural(result.task, { filePath });
    if (structural.length > 0) {
      throw new Error(structural.map((issue) => issue.message).join(" | "));
    }

    writeTask(result.task, {
      body: parsed.body,
      raw: parsed.raw,
      filePath,
    });

    return {
      id: result.task.id,
      from: parsed.task.status,
      to: result.task.status,
      updated: result.task.updated,
    };
  }

  createTask(input: CreateTaskInput) {
    if (!input.title?.trim()) {
      throw new Error("Field 'title' is required.");
    }

    const graph = this.loadGraph();
    const type = (input.type ?? "feature").toLowerCase();
    if (!Object.values(TaskType).includes(type as Task["type"])) {
      throw new Error(`Invalid task type '${String(input.type)}'.`);
    }
    const status = (input.status ?? "todo").toLowerCase();
    if (!Object.values(TaskStatus).includes(status as Task["status"])) {
      throw new Error(`Invalid task status '${String(input.status)}'.`);
    }

    const id = input.id?.trim().toUpperCase() || renderIdTemplate(this.repoRoot, Array.from(graph.nodes.keys()), input);
    if (graph.nodes.has(id)) {
      throw new Error(`Task '${id}' already exists.`);
    }

    const filePath = path.join(this.coopDir, "tasks", `${id}.md`);
    fs.mkdirSync(path.dirname(filePath), { recursive: true });

    const task: Task = {
      id,
      title: input.title.trim(),
      type: type as Task["type"],
      status: status as Task["status"],
      created: toIsoDate(),
      updated: toIsoDate(),
      priority: input.priority ? (input.priority.toLowerCase() as Task["priority"]) : "p2",
      track: input.track?.trim() || "unassigned",
      assignee: input.assignee?.trim() || null,
      delivery: input.delivery?.trim() || null,
      tags: input.tags?.filter(Boolean) ?? [],
      depends_on: input.depends_on?.filter(Boolean) ?? [],
    };

    const structural = validateStructural(task, { filePath });
    if (structural.length > 0) {
      throw new Error(structural.map((issue) => issue.message).join(" | "));
    }

    writeTask(task, {
      body: input.body ?? "",
      filePath,
    });

    return {
      ...taskSummary(this.loadGraph(), task),
      file_path: path.relative(this.repoRoot, filePath).replace(/\\/g, "/"),
    };
  }

  listDeliveries() {
    const graph = this.loadGraph();
    return Array.from(graph.deliveries.values())
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((delivery) => ({
        id: delivery.id,
        name: delivery.name,
        status: delivery.status,
        target_date: delivery.target_date,
        scope: Array.from(deliveryScopeIds(delivery)).sort((a, b) => a.localeCompare(b)),
      }));
  }

  graphResource() {
    const graph = this.loadGraph();
    return {
      nodes: Array.from(graph.nodes.values())
        .sort((a, b) => a.id.localeCompare(b.id))
        .map((task) => taskSummary(graph, task)),
      edges: Array.from(graph.forward.entries())
        .flatMap(([taskId, deps]) => Array.from(deps).map((depId) => ({ from: depId, to: taskId })))
        .sort((a, b) => `${a.from}:${a.to}`.localeCompare(`${b.from}:${b.to}`)),
      deliveries: this.listDeliveries(),
    };
  }

  listTaskResourceUris() {
    return this.listTasks().map((task) => ({
      uri: `coop://tasks/${task.id}`,
      name: task.id,
      mimeType: "application/json",
      description: task.title,
    }));
  }

  readResource(uri: string) {
    const parsed = new URL(uri);
    if (parsed.protocol !== "coop:") {
      throw new Error(`Unsupported resource URI '${uri}'.`);
    }

    if (parsed.host === "tasks" && (parsed.pathname === "" || parsed.pathname === "/")) {
      return textJson(this.listTasks());
    }
    if (parsed.host === "tasks" && parsed.pathname.length > 1) {
      const id = decodeURIComponent(parsed.pathname.slice(1));
      return textJson(this.showTask(id));
    }
    if (parsed.host === "deliveries") {
      return textJson(this.listDeliveries());
    }
    if (parsed.host === "graph") {
      return textJson(this.graphResource());
    }
    if (parsed.host === "workspace") {
      return textJson(this.workspaceInfo());
    }

    throw new Error(`Unsupported resource URI '${uri}'.`);
  }
}

export function toolTextResult(value: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: textJson(value),
      },
    ],
  };
}

export function resourceTextResult(uri: string, value: unknown) {
  return {
    contents: [
      {
        uri,
        mimeType: "application/json",
        text: textJson(value),
      },
    ],
  };
}
