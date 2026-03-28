import fs from "node:fs";
import path from "node:path";

import { parseIdeaFile, parseTaskFile, parseYamlFile, stringifyFrontmatter, writeTask, writeYamlFile } from "@kitsy/coop-core";
import type { Idea, Task } from "@kitsy/coop-core";

import { ensureCoopInitialized, generateStableShortId, listIdeaFiles, listTaskFiles, readCoopConfig } from "./repo";

export type AliasEntityType = "task" | "idea";

export type AliasTarget = {
  id: string;
  type: AliasEntityType;
  file: string;
  short_id?: string;
};

export type AliasRow = {
  alias: string;
  id: string;
  type: AliasEntityType;
  file: string;
};

type AliasIndexFile = {
  version: 1;
  generated_at: string;
  aliases: Record<string, AliasTarget>;
  short_ids: Record<string, AliasTarget>;
  items: Record<string, { type: AliasEntityType; aliases: string[]; file: string; short_id?: string }>;
};

const ALIAS_PATTERN = /^[A-Z0-9]+(?:[.-][A-Z0-9]+)*$/;

function toPosixPath(input: string): string {
  return input.replace(/\\/g, "/");
}

function indexFilePath(root: string): string {
  const { indexDataFormat } = readCoopConfig(root);
  const extension = indexDataFormat === "json" ? "json" : "yml";
  return path.join(ensureCoopInitialized(root), ".index", `aliases.${extension}`);
}

function normalizeAliasValue(input: string): string {
  return input.trim().toUpperCase().replace(/_/g, ".").replace(/\.+/g, ".");
}

function normalizePatternValue(input: string): string {
  return input.trim().toUpperCase().replace(/_/g, ".");
}

export function normalizeAlias(input: string): string {
  const normalized = normalizeAliasValue(input);
  if (!normalized) {
    throw new Error("Alias cannot be empty.");
  }
  if (!ALIAS_PATTERN.test(normalized)) {
    throw new Error(`Invalid alias '${input}'. Use letters/numbers with '.' and '-'.`);
  }
  return normalized;
}

function parseAliases(raw: Record<string, unknown>, source: string): string[] {
  const value = raw.aliases;
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new Error(`${source}: aliases must be an array of strings.`);
  }

  const aliases: string[] = [];
  const seen = new Set<string>();
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new Error(`${source}: aliases must contain only strings.`);
    }
    const alias = normalizeAlias(entry);
    if (seen.has(alias)) continue;
    seen.add(alias);
    aliases.push(alias);
  }
  aliases.sort((a, b) => a.localeCompare(b));
  return aliases;
}

function parseShortId(raw: Record<string, unknown>): string | undefined {
  return typeof raw.short_id === "string" && raw.short_id.trim().length > 0 ? raw.short_id.trim().toLowerCase() : undefined;
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`, "i");
}

function latestSourceMtimeMs(root: string): number {
  const files = [...listTaskFiles(root), ...listIdeaFiles(root)];
  if (files.length === 0) return 0;
  let max = 0;
  for (const file of files) {
    const stat = fs.statSync(file);
    if (stat.mtimeMs > max) {
      max = stat.mtimeMs;
    }
  }
  return max;
}

function isIndexStale(root: string, aliasIndexPath: string): boolean {
  if (!fs.existsSync(aliasIndexPath)) return true;
  const indexMtime = fs.statSync(aliasIndexPath).mtimeMs;
  return latestSourceMtimeMs(root) > indexMtime;
}

function readIndexFile(root: string, aliasIndexPath: string): AliasIndexFile | null {
  if (!fs.existsSync(aliasIndexPath)) return null;
  try {
    if (aliasIndexPath.endsWith(".json")) {
      const parsed = JSON.parse(fs.readFileSync(aliasIndexPath, "utf8")) as AliasIndexFile;
      return parsed;
    }
    return parseYamlFile<AliasIndexFile>(aliasIndexPath);
  } catch {
    return null;
  }
}

function writeIndexFile(root: string, data: AliasIndexFile): void {
  const aliasIndexPath = indexFilePath(root);
  fs.mkdirSync(path.dirname(aliasIndexPath), { recursive: true });

  if (aliasIndexPath.endsWith(".json")) {
    fs.writeFileSync(aliasIndexPath, `${JSON.stringify(data, null, 2)}\n`, "utf8");
    const yamlPath = path.join(ensureCoopInitialized(root), ".index", "aliases.yml");
    if (fs.existsSync(yamlPath)) {
      fs.rmSync(yamlPath, { force: true });
    }
    return;
  }

  writeYamlFile(aliasIndexPath, data as unknown as Record<string, unknown>);
  const jsonPath = path.join(ensureCoopInitialized(root), ".index", "aliases.json");
  if (fs.existsSync(jsonPath)) {
    fs.rmSync(jsonPath, { force: true });
  }
}

export function rebuildAliasIndex(root: string): AliasIndexFile {
  ensureCoopInitialized(root);

  const items: AliasIndexFile["items"] = {};
  const aliases: AliasIndexFile["aliases"] = {};
  const shortIds: AliasIndexFile["short_ids"] = {};
  const ids = new Set<string>();

  const taskFiles = listTaskFiles(root);
  const usedTaskShortIds = taskFiles
    .map((filePath) => parseTaskFile(filePath))
    .map((parsed) => parsed.task.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
  for (const filePath of taskFiles) {
    const parsed = parseTaskFile(filePath);
    const id = parsed.task.id.toUpperCase();
    const source = path.relative(root, filePath);
    const shortId = parsed.task.short_id?.trim()
      ? parsed.task.short_id.trim().toLowerCase()
      : generateStableShortId(root, "task", parsed.task.id, usedTaskShortIds);
    if (!parsed.task.short_id?.trim()) {
      usedTaskShortIds.push(shortId);
      const nextRaw = { ...parsed.raw, short_id: shortId };
      const nextTask = { ...parsed.task, short_id: shortId } as Task;
      writeTask(nextTask, { body: parsed.body, raw: nextRaw, filePath });
    }
    ids.add(id);
    items[id] = {
      type: "task",
      aliases: parseAliases(parsed.raw, source),
      file: toPosixPath(path.relative(root, filePath)),
      short_id: shortId,
    };
  }

  const ideaFiles = listIdeaFiles(root);
  const usedIdeaShortIds = ideaFiles
    .map((filePath) => parseIdeaFile(filePath))
    .map((parsed) => parsed.idea.short_id?.trim().toLowerCase())
    .filter((value): value is string => Boolean(value));
  for (const filePath of ideaFiles) {
    const parsed = parseIdeaFile(filePath);
    const id = parsed.idea.id.toUpperCase();
    const source = path.relative(root, filePath);
    const shortId = parsed.idea.short_id?.trim()
      ? parsed.idea.short_id.trim().toLowerCase()
      : generateStableShortId(root, "idea", parsed.idea.id, usedIdeaShortIds);
    if (!parsed.idea.short_id?.trim()) {
      usedIdeaShortIds.push(shortId);
      const nextRaw = { ...parsed.raw, short_id: shortId };
      const output = stringifyFrontmatter(nextRaw, parsed.body);
      fs.writeFileSync(filePath, output, "utf8");
    }
    ids.add(id);
    items[id] = {
      type: "idea",
      aliases: parseAliases(parsed.raw, source),
      file: toPosixPath(path.relative(root, filePath)),
      short_id: shortId,
    };
  }

  for (const [id, item] of Object.entries(items)) {
    if (item.short_id) {
      const existingShort = shortIds[item.short_id];
      if (existingShort && existingShort.id !== id) {
        throw new Error(`Short id '${item.short_id}' is already mapped to '${existingShort.id}'.`);
      }
      shortIds[item.short_id] = { id, type: item.type, file: item.file, short_id: item.short_id };
    }
    for (const alias of item.aliases) {
      if (ids.has(alias)) {
        throw new Error(`Alias '${alias}' conflicts with existing item id '${alias}'.`);
      }
      const existing = aliases[alias];
      if (existing && existing.id !== id) {
        throw new Error(`Alias '${alias}' is already mapped to '${existing.id}'.`);
      }
      aliases[alias] = { id, type: item.type, file: item.file };
    }
  }

  const data: AliasIndexFile = {
    version: 1,
    generated_at: new Date().toISOString(),
    aliases,
    short_ids: shortIds,
    items,
  };
  writeIndexFile(root, data);
  return data;
}

function loadAliasIndex(root: string): AliasIndexFile {
  ensureCoopInitialized(root);
  const aliasIndexPath = indexFilePath(root);
  if (isIndexStale(root, aliasIndexPath)) {
    return rebuildAliasIndex(root);
  }

  const parsed = readIndexFile(root, aliasIndexPath);
  if (!parsed || typeof parsed !== "object" || !parsed.aliases || !parsed.items || !parsed.short_ids) {
    return rebuildAliasIndex(root);
  }
  return parsed;
}

export function resolveReference(root: string, idOrAlias: string, expectedType?: AliasEntityType): AliasTarget {
  const index = loadAliasIndex(root);
  const idCandidate = idOrAlias.trim().toUpperCase();
  const item = index.items[idCandidate];
  if (item) {
    if (expectedType && item.type !== expectedType) {
      throw new Error(`'${idOrAlias}' resolves to ${item.type} '${idCandidate}', expected ${expectedType}.`);
    }
    return { id: idCandidate, type: item.type, file: item.file };
  }

  const shortCandidate = idOrAlias.trim().toLowerCase();
  const shortMatch = index.short_ids[shortCandidate];
  if (shortMatch) {
    if (expectedType && shortMatch.type !== expectedType) {
      throw new Error(`'${idOrAlias}' resolves to ${shortMatch.type} '${shortMatch.id}', expected ${expectedType}.`);
    }
    return shortMatch;
  }
  if (shortCandidate.length >= 6) {
    const prefixMatches = Object.entries(index.short_ids)
      .filter(([shortId]) => shortId.startsWith(shortCandidate))
      .map(([, target]) => target);
    if (prefixMatches.length === 1) {
      const match = prefixMatches[0]!;
      if (expectedType && match.type !== expectedType) {
        throw new Error(`'${idOrAlias}' resolves to ${match.type} '${match.id}', expected ${expectedType}.`);
      }
      return match;
    }
    if (prefixMatches.length > 1) {
      throw new Error(`Ambiguous short id '${idOrAlias}'. Candidates: ${prefixMatches.map((entry) => entry.id).join(", ")}.`);
    }
  }

  const alias = normalizeAlias(idOrAlias);
  const match = index.aliases[alias];
  if (!match) {
    if (expectedType === "task") {
      throw new Error(`Task '${idOrAlias.toUpperCase()}' not found.`);
    }
    if (expectedType === "idea") {
      throw new Error(`Idea '${idOrAlias.toUpperCase()}' not found.`);
    }
    throw new Error(`No task or idea found for reference '${idOrAlias}'.`);
  }
  if (expectedType && match.type !== expectedType) {
    throw new Error(`Alias '${alias}' points to ${match.type} '${match.id}', expected ${expectedType}.`);
  }
  return match;
}

export function listAliases(root: string, pattern?: string): AliasRow[] {
  const index = loadAliasIndex(root);
  const regex = pattern ? wildcardToRegex(normalizePatternValue(pattern)) : null;
  const rows: AliasRow[] = Object.entries(index.aliases)
    .filter(([alias]) => (regex ? regex.test(alias) : true))
    .map(([alias, target]) => ({
      alias,
      id: target.id,
      type: target.type,
      file: target.file,
    }))
    .sort((a, b) => a.alias.localeCompare(b.alias));
  return rows;
}

function updateTaskAliases(filePath: string, aliases: string[]): void {
  const parsed = parseTaskFile(filePath);
  const nextRaw = { ...parsed.raw, aliases };
  const nextTask = { ...parsed.task, aliases } as Task;
  writeTask(nextTask, {
    body: parsed.body,
    raw: nextRaw,
    filePath,
  });
}

function updateIdeaAliases(filePath: string, aliases: string[]): void {
  const parsed = parseIdeaFile(filePath);
  const nextRaw = { ...parsed.raw, aliases };
  const output = stringifyFrontmatter(nextRaw, parsed.body);
  fs.writeFileSync(filePath, output, "utf8");
}

function resolveFilePath(root: string, target: AliasTarget): string {
  return path.join(root, ...target.file.split("/"));
}

export function addAliases(root: string, idOrAlias: string, values: string[]): { target: AliasTarget; added: string[] } {
  if (values.length === 0) {
    throw new Error("Provide at least one alias to add.");
  }

  const target = resolveReference(root, idOrAlias);
  const index = loadAliasIndex(root);
  const normalized = [...new Set(values.map((value) => normalizeAlias(value)))];

  for (const alias of normalized) {
    const existing = index.aliases[alias];
    if (existing && existing.id !== target.id) {
      throw new Error(`Alias '${alias}' is already mapped to '${existing.id}'.`);
    }
    if (index.items[alias]) {
      throw new Error(`Alias '${alias}' conflicts with existing item id '${alias}'.`);
    }
  }

  const existingAliases = new Set<string>(index.items[target.id]?.aliases ?? []);
  const added: string[] = [];
  for (const alias of normalized) {
    if (!existingAliases.has(alias)) {
      existingAliases.add(alias);
      added.push(alias);
    }
  }

  const nextAliases = [...existingAliases].sort((a, b) => a.localeCompare(b));
  const filePath = resolveFilePath(root, target);
  if (target.type === "task") {
    updateTaskAliases(filePath, nextAliases);
  } else {
    updateIdeaAliases(filePath, nextAliases);
  }

  rebuildAliasIndex(root);
  return { target, added };
}

export function removeAliases(
  root: string,
  idOrAlias: string,
  values: string[],
): { target: AliasTarget; removed: string[] } {
  if (values.length === 0) {
    throw new Error("Provide at least one alias to remove.");
  }

  const target = resolveReference(root, idOrAlias);
  const index = loadAliasIndex(root);
  const normalized = [...new Set(values.map((value) => normalizeAlias(value)))];
  const existingAliases = new Set<string>(index.items[target.id]?.aliases ?? []);
  const removed: string[] = [];

  for (const alias of normalized) {
    if (existingAliases.delete(alias)) {
      removed.push(alias);
    }
  }

  const nextAliases = [...existingAliases].sort((a, b) => a.localeCompare(b));
  const filePath = resolveFilePath(root, target);
  if (target.type === "task") {
    updateTaskAliases(filePath, nextAliases);
  } else {
    updateIdeaAliases(filePath, nextAliases);
  }

  rebuildAliasIndex(root);
  return { target, removed };
}
