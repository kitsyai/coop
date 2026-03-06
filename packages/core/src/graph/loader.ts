import fs from "node:fs";
import path from "node:path";

import type { Delivery } from "../models/delivery";
import type { ResourceProfile } from "../models/resource";
import type { Task } from "../models/task";
import type { Track } from "../models/track";
import { parseDeliveryFile } from "../parser/delivery-parser";
import { parseTaskFile } from "../parser/task-parser";
import { parseYamlFile } from "../parser/yaml-parser";
import { build_graph } from "./dag";
import type { TaskGraph } from "./types";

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

function loadTasks(tasksDir: string): Task[] {
  const files = walkFiles(tasksDir, new Set([".md"]));
  const tasks: Task[] = [];
  const seen = new Set<string>();

  for (const filePath of files) {
    const parsed = parseTaskFile(filePath);
    if (seen.has(parsed.task.id)) {
      throw new Error(`Duplicate task id '${parsed.task.id}' found at ${filePath}.`);
    }
    seen.add(parsed.task.id);
    tasks.push(parsed.task);
  }
  return tasks;
}

function loadTracks(tracksDir: string): Map<string, Track> {
  const files = walkFiles(tracksDir, new Set([".yml", ".yaml"]));
  const tracks = new Map<string, Track>();
  for (const filePath of files) {
    const data = parseYamlFile<Track>(filePath);
    if (!data.id) continue;
    tracks.set(data.id, data);
  }
  return tracks;
}

function loadResources(resourcesDir: string): Map<string, ResourceProfile> {
  const files = walkFiles(resourcesDir, new Set([".yml", ".yaml"]));
  const resources = new Map<string, ResourceProfile>();
  for (const filePath of files) {
    const data = parseYamlFile<ResourceProfile>(filePath);
    if (!data.id) continue;
    resources.set(data.id, data);
  }
  return resources;
}

function loadDeliveries(deliveriesDir: string): Map<string, Delivery> {
  const files = walkFiles(deliveriesDir, new Set([".yml", ".yaml", ".md"]));
  const deliveries = new Map<string, Delivery>();
  for (const filePath of files) {
    const parsed = parseDeliveryFile(filePath);
    deliveries.set(parsed.delivery.id, parsed.delivery);
  }
  return deliveries;
}

export function load_graph(coopDir: string): TaskGraph {
  const tasks = loadTasks(path.join(coopDir, "tasks"));
  const tracks = loadTracks(path.join(coopDir, "tracks"));
  const resources = loadResources(path.join(coopDir, "resources"));
  const deliveries = loadDeliveries(path.join(coopDir, "deliveries"));

  return build_graph(tasks, {
    tracks,
    resources,
    deliveries,
  });
}
