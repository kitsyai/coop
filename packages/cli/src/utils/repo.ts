import fs from "node:fs";
import path from "node:path";

import { parseTaskFile, parseYamlFile } from "@kitsy/coop-core";
import type { Task } from "@kitsy/coop-core";

export function resolveRepoRoot(start: string = process.cwd()): string {
  let current = path.resolve(start);
  while (true) {
    if (fs.existsSync(path.join(current, ".git"))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(start);
    }
    current = parent;
  }
}

export function coopDir(root: string): string {
  return path.join(root, ".coop");
}

export function ensureCoopInitialized(root: string): string {
  const dir = coopDir(root);
  if (!fs.existsSync(dir)) {
    throw new Error(`Missing .coop directory at ${dir}. Run 'coop init'.`);
  }
  return dir;
}

export function readCoopConfig(root: string): {
  ideaPrefix: string;
  taskPrefix: string;
} {
  const configPath = path.join(coopDir(root), "config.yml");
  if (!fs.existsSync(configPath)) {
    return { ideaPrefix: "IDEA", taskPrefix: "PM" };
  }

  const config = parseYamlFile<Record<string, unknown>>(configPath);
  const idPrefixesRaw = config.id_prefixes;
  const idPrefixes =
    typeof idPrefixesRaw === "object" && idPrefixesRaw !== null
      ? (idPrefixesRaw as Record<string, unknown>)
      : {};

  const ideaPrefix = typeof idPrefixes.idea === "string" ? idPrefixes.idea : "IDEA";
  const taskPrefix = typeof idPrefixes.task === "string" ? idPrefixes.task : "PM";
  return { ideaPrefix, taskPrefix };
}

export function walkFiles(dirPath: string, extensions: Set<string>): string[] {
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

export function listTaskFiles(root: string): string[] {
  return walkFiles(path.join(ensureCoopInitialized(root), "tasks"), new Set([".md"]));
}

export function listIdeaFiles(root: string): string[] {
  return walkFiles(path.join(ensureCoopInitialized(root), "ideas"), new Set([".md"]));
}

export function loadTasks(root: string): Task[] {
  return listTaskFiles(root).map((filePath) => parseTaskFile(filePath).task);
}

export function findTaskFileById(root: string, id: string): string {
  const target = `${id}.md`.toLowerCase();
  const match = listTaskFiles(root).find((filePath) => path.basename(filePath).toLowerCase() === target);
  if (!match) {
    throw new Error(`Task '${id}' not found in .coop/tasks.`);
  }
  return match;
}

export function nextNumericId(prefix: string, ids: string[]): string {
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${escaped}-(\\d+)$`);
  let max = 0;
  for (const id of ids) {
    const match = re.exec(id);
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isInteger(value) && value > max) max = value;
  }
  return `${prefix}-${String(max + 1).padStart(3, "0")}`;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}
