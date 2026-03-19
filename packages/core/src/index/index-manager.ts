import fs from "node:fs";
import path from "node:path";

import type { Delivery } from "../models/delivery";
import type { ResourceProfile } from "../models/resource";
import type { Task } from "../models/task";
import type { Track } from "../models/track";
import { compute_readiness } from "../planning/readiness";
import { parseDeliveryFile } from "../parser/delivery-parser";
import { parseTaskFile } from "../parser/task-parser";
import { parseYamlFile } from "../parser/yaml-parser";
import { build_graph } from "../graph/dag";
import type { ExternalDependencyRef } from "../graph/types";
import type { TaskGraph } from "../graph/types";

type IndexedGraphData = {
  nodes: Record<string, Task>;
  forward: Record<string, string[]>;
  reverse: Record<string, string[]>;
  topological_order: string[];
  tracks: Record<string, Track>;
  resources: Record<string, ResourceProfile>;
  deliveries: Record<string, Delivery>;
  external_dependencies?: Record<string, ExternalDependencyRef[]>;
};

type IndexedFileMaps = {
  tasks: Record<string, string>;
  tracks: Record<string, string>;
  resources: Record<string, string>;
  deliveries: Record<string, string>;
};

type GraphIndexFile = {
  version: 1;
  generated_at: string;
  source_max_mtime_ms: number;
  source_files: Record<string, number>;
  files: IndexedFileMaps;
  graph: IndexedGraphData;
};

type SourceScan = {
  taskFiles: string[];
  trackFiles: string[];
  resourceFiles: string[];
  deliveryFiles: string[];
  sourceFiles: Record<string, number>;
  sourceMaxMtimeMs: number;
};

export type IndexStatus = {
  exists: boolean;
  stale: boolean;
  graph_path: string;
  source_max_mtime_ms: number;
  changed_files: string[];
  generated_at?: string;
  reason?: string;
};

type SourceKind = "tasks" | "tracks" | "resources" | "deliveries";

function walkFiles(dirPath: string, extensions: Set<string>): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const out: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(fullPath, extensions));
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (extensions.has(ext)) {
      out.push(fullPath);
    }
  }
  return out.sort((a, b) => a.localeCompare(b));
}

function toPosixPath(input: string): string {
  return input.replace(/\\/g, "/");
}

function fromRecordMap<T>(value: Record<string, T>): Map<string, T> {
  return new Map<string, T>(Object.entries(value));
}

function toRecordMap<T>(value: Map<string, T>): Record<string, T> {
  return Object.fromEntries(value.entries());
}

function round2(value: number): number {
  return Number(value.toFixed(2));
}

function parseTaskCollection(files: string[], baseDir: string): { tasks: Map<string, Task>; fileToId: Record<string, string> } {
  const tasks = new Map<string, Task>();
  const fileToId: Record<string, string> = {};
  for (const filePath of files) {
    const parsed = parseTaskFile(filePath).task;
    if (tasks.has(parsed.id)) {
      throw new Error(`Duplicate task id '${parsed.id}' found at ${filePath}.`);
    }
    tasks.set(parsed.id, parsed);
    fileToId[toPosixPath(path.relative(baseDir, filePath))] = parsed.id;
  }
  return { tasks, fileToId };
}

function parseTrackCollection(files: string[], baseDir: string): { tracks: Map<string, Track>; fileToId: Record<string, string> } {
  const tracks = new Map<string, Track>();
  const fileToId: Record<string, string> = {};
  for (const filePath of files) {
    const parsed = parseYamlFile<Track>(filePath);
    if (!parsed.id) continue;
    tracks.set(parsed.id, parsed);
    fileToId[toPosixPath(path.relative(baseDir, filePath))] = parsed.id;
  }
  return { tracks, fileToId };
}

function parseResourceCollection(
  files: string[],
  baseDir: string,
): { resources: Map<string, ResourceProfile>; fileToId: Record<string, string> } {
  const resources = new Map<string, ResourceProfile>();
  const fileToId: Record<string, string> = {};
  for (const filePath of files) {
    const parsed = parseYamlFile<ResourceProfile>(filePath);
    if (!parsed.id) continue;
    resources.set(parsed.id, parsed);
    fileToId[toPosixPath(path.relative(baseDir, filePath))] = parsed.id;
  }
  return { resources, fileToId };
}

function parseDeliveryCollection(
  files: string[],
  baseDir: string,
): { deliveries: Map<string, Delivery>; fileToId: Record<string, string> } {
  const deliveries = new Map<string, Delivery>();
  const fileToId: Record<string, string> = {};
  for (const filePath of files) {
    const parsed = parseDeliveryFile(filePath).delivery;
    deliveries.set(parsed.id, parsed);
    fileToId[toPosixPath(path.relative(baseDir, filePath))] = parsed.id;
  }
  return { deliveries, fileToId };
}

export class IndexManager {
  readonly coopDir: string;
  readonly indexDir: string;
  readonly graphPath: string;
  readonly tasksPath: string;
  readonly capacityPath: string;

  constructor(coopDir: string) {
    this.coopDir = path.resolve(coopDir);
    this.indexDir = path.join(this.coopDir, ".index");
    this.graphPath = path.join(this.indexDir, "graph.json");
    this.tasksPath = path.join(this.indexDir, "tasks.json");
    this.capacityPath = path.join(this.indexDir, "capacity.json");
  }

  is_stale(): boolean {
    return this.status().stale;
  }

  status(): IndexStatus {
    const scan = this.scanSources();
    if (!fs.existsSync(this.graphPath)) {
      return {
        exists: false,
        stale: true,
        graph_path: this.graphPath,
        source_max_mtime_ms: scan.sourceMaxMtimeMs,
        changed_files: Object.keys(scan.sourceFiles).sort((a, b) => a.localeCompare(b)),
        reason: "graph index missing",
      };
    }

    const indexed = this.readGraphIndexFile();
    if (!indexed) {
      return {
        exists: true,
        stale: true,
        graph_path: this.graphPath,
        source_max_mtime_ms: scan.sourceMaxMtimeMs,
        changed_files: Object.keys(scan.sourceFiles).sort((a, b) => a.localeCompare(b)),
        reason: "graph index unreadable",
      };
    }

    const changed = new Set<string>();
    for (const [relativePath, mtime] of Object.entries(scan.sourceFiles)) {
      const indexedMtime = indexed.source_files[relativePath];
      if (indexedMtime === undefined || indexedMtime !== mtime) {
        changed.add(relativePath);
      }
    }
    for (const relativePath of Object.keys(indexed.source_files)) {
      if (scan.sourceFiles[relativePath] === undefined) {
        changed.add(relativePath);
      }
    }

    return {
      exists: true,
      stale: changed.size > 0 || indexed.version !== 1,
      graph_path: this.graphPath,
      source_max_mtime_ms: scan.sourceMaxMtimeMs,
      changed_files: Array.from(changed).sort((a, b) => a.localeCompare(b)),
      generated_at: indexed.generated_at,
      reason: indexed.version === 1 ? undefined : "index version mismatch",
    };
  }

  load_indexed_graph(): TaskGraph | null {
    const indexed = this.readGraphIndexFile();
    if (!indexed) return null;
    try {
      return this.deserializeGraph(indexed.graph);
    } catch {
      return null;
    }
  }

  build_full_index(): TaskGraph {
    const scan = this.scanSources();
    const taskData = parseTaskCollection(scan.taskFiles, this.coopDir);
    const trackData = parseTrackCollection(scan.trackFiles, this.coopDir);
    const resourceData = parseResourceCollection(scan.resourceFiles, this.coopDir);
    const deliveryData = parseDeliveryCollection(scan.deliveryFiles, this.coopDir);

    const graph = build_graph(Array.from(taskData.tasks.values()), {
      tracks: trackData.tracks,
      resources: resourceData.resources,
      deliveries: deliveryData.deliveries,
    });

    this.writeIndexFiles(
      graph,
      scan,
      {
        tasks: taskData.fileToId,
        tracks: trackData.fileToId,
        resources: resourceData.fileToId,
        deliveries: deliveryData.fileToId,
      },
    );
    return graph;
  }

  update_incremental(changedFiles: string[]): TaskGraph {
    const indexed = this.readGraphIndexFile();
    if (!indexed) {
      return this.build_full_index();
    }

    const scan = this.scanSources();
    const changed = changedFiles.length > 0 ? changedFiles : this.status().changed_files;
    const normalized = new Set(
      changed
        .map((entry) => this.normalizeChangedFile(entry))
        .filter((entry): entry is string => Boolean(entry)),
    );

    if (normalized.size === 0) {
      const fromIndex = this.load_indexed_graph();
      return fromIndex ?? this.build_full_index();
    }

    const taskMap = fromRecordMap(indexed.graph.nodes);
    const trackMap = fromRecordMap(indexed.graph.tracks);
    const resourceMap = fromRecordMap(indexed.graph.resources);
    const deliveryMap = fromRecordMap(indexed.graph.deliveries);

    const fileMaps: IndexedFileMaps = {
      tasks: { ...indexed.files.tasks },
      tracks: { ...indexed.files.tracks },
      resources: { ...indexed.files.resources },
      deliveries: { ...indexed.files.deliveries },
    };

    for (const relativePath of normalized) {
      const kind = this.fileKind(relativePath);
      if (!kind) {
        return this.build_full_index();
      }
      const absolutePath = path.join(this.coopDir, relativePath);
      const exists = fs.existsSync(absolutePath);
      if (!exists) {
        const oldId = fileMaps[kind][relativePath];
        if (!oldId) {
          return this.build_full_index();
        }
        delete fileMaps[kind][relativePath];
        if (kind === "tasks") taskMap.delete(oldId);
        if (kind === "tracks") trackMap.delete(oldId);
        if (kind === "resources") resourceMap.delete(oldId);
        if (kind === "deliveries") deliveryMap.delete(oldId);
        continue;
      }

      try {
        if (kind === "tasks") {
          const oldId = fileMaps.tasks[relativePath];
          if (oldId) taskMap.delete(oldId);
          const parsed = parseTaskFile(absolutePath).task;
          taskMap.set(parsed.id, parsed);
          fileMaps.tasks[relativePath] = parsed.id;
          continue;
        }
        if (kind === "tracks") {
          const oldId = fileMaps.tracks[relativePath];
          if (oldId) trackMap.delete(oldId);
          const parsed = parseYamlFile<Track>(absolutePath);
          if (parsed.id) {
            trackMap.set(parsed.id, parsed);
            fileMaps.tracks[relativePath] = parsed.id;
          }
          continue;
        }
        if (kind === "resources") {
          const oldId = fileMaps.resources[relativePath];
          if (oldId) resourceMap.delete(oldId);
          const parsed = parseYamlFile<ResourceProfile>(absolutePath);
          if (parsed.id) {
            resourceMap.set(parsed.id, parsed);
            fileMaps.resources[relativePath] = parsed.id;
          }
          continue;
        }
        const oldId = fileMaps.deliveries[relativePath];
        if (oldId) deliveryMap.delete(oldId);
        const parsed = parseDeliveryFile(absolutePath).delivery;
        deliveryMap.set(parsed.id, parsed);
        fileMaps.deliveries[relativePath] = parsed.id;
      } catch {
        return this.build_full_index();
      }
    }

    const graph = build_graph(Array.from(taskMap.values()), {
      tracks: trackMap,
      resources: resourceMap,
      deliveries: deliveryMap,
    });
    this.writeIndexFiles(graph, scan, fileMaps);
    return graph;
  }

  private ensureIndexDir(): void {
    fs.mkdirSync(this.indexDir, { recursive: true });
  }

  private writeIndexFiles(graph: TaskGraph, scan: SourceScan, fileMaps: IndexedFileMaps): void {
    this.ensureIndexDir();
    const graphIndex: GraphIndexFile = {
      version: 1,
      generated_at: new Date().toISOString(),
      source_max_mtime_ms: scan.sourceMaxMtimeMs,
      source_files: scan.sourceFiles,
      files: fileMaps,
      graph: this.serializeGraph(graph),
    };

    fs.writeFileSync(this.graphPath, `${JSON.stringify(graphIndex, null, 2)}\n`, "utf8");
    fs.writeFileSync(this.tasksPath, `${JSON.stringify(this.computeTaskIndexRows(graph), null, 2)}\n`, "utf8");
    fs.writeFileSync(
      this.capacityPath,
      `${JSON.stringify(this.computeCapacitySnapshot(graph.resources), null, 2)}\n`,
      "utf8",
    );
  }

  private readGraphIndexFile(): GraphIndexFile | null {
    if (!fs.existsSync(this.graphPath)) return null;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.graphPath, "utf8")) as GraphIndexFile;
      if (!parsed || typeof parsed !== "object") return null;
      if (!parsed.graph || typeof parsed.graph !== "object") return null;
      if (!parsed.source_files || typeof parsed.source_files !== "object") return null;
      if (!parsed.files || typeof parsed.files !== "object") return null;
      return parsed;
    } catch {
      return null;
    }
  }

  private serializeGraph(graph: TaskGraph): IndexedGraphData {
    return {
      nodes: toRecordMap(graph.nodes),
      forward: Object.fromEntries(
        Array.from(graph.forward.entries()).map(([id, deps]) => [id, Array.from(deps).sort((a, b) => a.localeCompare(b))]),
      ),
      reverse: Object.fromEntries(
        Array.from(graph.reverse.entries()).map(([id, deps]) => [id, Array.from(deps).sort((a, b) => a.localeCompare(b))]),
      ),
      topological_order: [...graph.topological_order],
      tracks: toRecordMap(graph.tracks),
      resources: toRecordMap(graph.resources),
      deliveries: toRecordMap(graph.deliveries),
      external_dependencies: Object.fromEntries(
        Array.from(graph.external_dependencies?.entries() ?? []).map(([id, deps]) => [id, deps]),
      ),
    };
  }

  private deserializeGraph(data: IndexedGraphData): TaskGraph {
    return {
      nodes: fromRecordMap(data.nodes ?? {}),
      forward: new Map<string, Set<string>>(
        Object.entries(data.forward ?? {}).map(([id, deps]) => [id, new Set(deps ?? [])]),
      ),
      reverse: new Map<string, Set<string>>(
        Object.entries(data.reverse ?? {}).map(([id, deps]) => [id, new Set(deps ?? [])]),
      ),
      topological_order: Array.isArray(data.topological_order) ? [...data.topological_order] : [],
      tracks: fromRecordMap(data.tracks ?? {}),
      resources: fromRecordMap(data.resources ?? {}),
      deliveries: fromRecordMap(data.deliveries ?? {}),
      external_dependencies: new Map(Object.entries(data.external_dependencies ?? {})),
    };
  }

  private scanSources(): SourceScan {
    const taskFiles = walkFiles(path.join(this.coopDir, "tasks"), new Set([".md"]));
    const trackFiles = walkFiles(path.join(this.coopDir, "tracks"), new Set([".yml", ".yaml"]));
    const resourceFiles = walkFiles(path.join(this.coopDir, "resources"), new Set([".yml", ".yaml"]));
    const deliveryFiles = walkFiles(path.join(this.coopDir, "deliveries"), new Set([".yml", ".yaml", ".md"]));

    const sourceFiles: Record<string, number> = {};
    let sourceMaxMtimeMs = 0;
    const allFiles = [...taskFiles, ...trackFiles, ...resourceFiles, ...deliveryFiles];
    for (const filePath of allFiles) {
      const stat = fs.statSync(filePath);
      const relative = toPosixPath(path.relative(this.coopDir, filePath));
      sourceFiles[relative] = stat.mtimeMs;
      if (stat.mtimeMs > sourceMaxMtimeMs) {
        sourceMaxMtimeMs = stat.mtimeMs;
      }
    }

    return {
      taskFiles,
      trackFiles,
      resourceFiles,
      deliveryFiles,
      sourceFiles,
      sourceMaxMtimeMs,
    };
  }

  private normalizeChangedFile(value: string): string | null {
    if (!value || !value.trim()) return null;
    const normalized = path.normalize(value.trim());
    const absolute = path.isAbsolute(normalized) ? normalized : path.resolve(this.coopDir, normalized);
    const relative = path.relative(this.coopDir, absolute);
    if (relative.startsWith("..")) return null;
    return toPosixPath(relative);
  }

  private fileKind(relativePath: string): SourceKind | null {
    if (relativePath.startsWith("tasks/")) return "tasks";
    if (relativePath.startsWith("tracks/")) return "tracks";
    if (relativePath.startsWith("resources/")) return "resources";
    if (relativePath.startsWith("deliveries/")) return "deliveries";
    return null;
  }

  private computeTaskIndexRows(graph: TaskGraph): Record<string, Record<string, unknown>> {
    const depth = new Map<string, number>();
    for (const id of graph.topological_order) {
      const deps = Array.from(graph.forward.get(id) ?? new Set<string>()).filter((dep) => graph.nodes.has(dep));
      if (deps.length === 0) {
        depth.set(id, 0);
        continue;
      }
      const maxDepDepth = Math.max(...deps.map((dep) => depth.get(dep) ?? 0));
      depth.set(id, maxDepDepth + 1);
    }

    const rows: Record<string, Record<string, unknown>> = {};
    for (const [id, task] of graph.nodes.entries()) {
      const estimate = task.estimate;
      let pertHours: number | undefined;
      let pertStddev: number | undefined;
      if (
        estimate &&
        typeof estimate.optimistic_hours === "number" &&
        typeof estimate.expected_hours === "number" &&
        typeof estimate.pessimistic_hours === "number"
      ) {
        pertHours = round2((estimate.optimistic_hours + 4 * estimate.expected_hours + estimate.pessimistic_hours) / 6);
        pertStddev = round2((estimate.pessimistic_hours - estimate.optimistic_hours) / 6);
      }
      const blocks = Array.from(graph.reverse.get(id) ?? new Set<string>()).sort((a, b) => a.localeCompare(b));
      const row: Record<string, unknown> = {
        id,
        status: task.status,
        priority: task.priority ?? null,
        track: task.track ?? null,
        blocks,
        readiness: compute_readiness(task, graph),
        depth: depth.get(id) ?? 0,
      };
      if (pertHours !== undefined) row.pert_hours = pertHours;
      if (pertStddev !== undefined) row.pert_stddev = pertStddev;
      rows[id] = row;
    }
    return rows;
  }

  private computeCapacitySnapshot(resources: Map<string, ResourceProfile>): Record<string, unknown> {
    const profiles: Record<string, Record<string, unknown>> = {};
    for (const [id, profile] of resources.entries()) {
      if (profile.type === "human") {
        const members = profile.members ?? [];
        const baseHours = members.reduce((sum, member) => sum + (member.hours_per_week ?? 0), 0);
        const meetings = profile.overhead?.meetings_percent ?? 0;
        const context = profile.overhead?.context_switch_percent ?? 0;
        const overheadPercent = meetings + context;
        const effectiveHours = baseHours * Math.max(0, 1 - overheadPercent / 100);

        profiles[id] = {
          id,
          type: profile.type,
          members: members.length,
          total_weekly_hours: round2(baseHours),
          effective_weekly_hours: round2(effectiveHours),
          overhead_percent: round2(overheadPercent),
        };
        continue;
      }

      if (profile.type === "ai") {
        profiles[id] = {
          id,
          type: profile.type,
          agents: profile.agents.length,
          effective_capacity: profile.effective_capacity ?? null,
        };
        continue;
      }

      profiles[id] = {
        id,
        type: profile.type,
        nodes: profile.nodes.length,
        effective_capacity: profile.effective_capacity ?? null,
      };
    }

    return {
      generated_at: new Date().toISOString(),
      profiles,
    };
  }
}
