import fs from "node:fs";
import path from "node:path";
import matter from "gray-matter";
import {
  ITEM_STATUSES,
  ITEM_TYPES,
  type BacklogItem,
  type BacklogItemData,
  type CreateItemParams,
  type FilterSpec,
  type ItemStatus,
  type ItemType,
  type RepoConfig,
  type RepoState,
  type UpdateItemParams,
} from "./types";

export { ITEM_TYPES, ITEM_STATUSES };

const ITEM_ID_RE = /^[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)+(?:\.\d+)?$/;
const ITEM_DIRS: Record<ItemType, string> = {
  epic: "epics",
  story: "stories",
  task: "tasks",
  bug: "bugs",
  spike: "spikes",
};

const COOP_DIR = ".coop";
type WorkspaceDir = ".coop";

const DEFAULT_CONFIG: RepoConfig = {
  spec_version: 1,
  id_prefix: "COOP",
  id_strategy: "text",
};

function toIdKey(value: string): string {
  return value.trim().toUpperCase();
}

function repoRootByPackage(cwd: string): string | null {
  let current = path.resolve(cwd);
  let lastWorkspaceRoot: string | null = null;
  while (true) {
    const packageJson = path.join(current, "package.json");
    const workspaceYaml = path.join(current, "pnpm-workspace.yaml");
    if (fs.existsSync(packageJson) && fs.existsSync(workspaceYaml)) {
      lastWorkspaceRoot = current;
      const hasCoop = fs.existsSync(path.join(current, COOP_DIR, "config.yml"));
      if (hasCoop) return current;
    }

    const parent = path.dirname(current);
    if (parent === current) return lastWorkspaceRoot;
    current = parent;
  }
}

/**
 * Finds the nearest workspace root that contains package + workspace metadata.
 * [SPEC: Architecture v2.0 §2]
 */
export function findRepoRoot(cwd: string = process.cwd()): string | null {
  return repoRootByPackage(cwd);
}

function configPathFor(rootDir: string, workspaceDir: WorkspaceDir): string {
  return path.join(rootDir, workspaceDir, "config.yml");
}

function backlogPathFor(rootDir: string, workspaceDir: WorkspaceDir): string {
  return path.join(rootDir, workspaceDir, "backlog");
}

function releasesPathFor(rootDir: string, workspaceDir: WorkspaceDir): string {
  return path.join(rootDir, workspaceDir, "releases");
}

function detectWorkspaceDir(rootDir: string): WorkspaceDir | null {
  if (fs.existsSync(configPathFor(rootDir, COOP_DIR))) return COOP_DIR;
  if (fs.existsSync(path.join(rootDir, COOP_DIR))) return COOP_DIR;
  return null;
}

function preferredWorkspaceDir(rootDir: string): WorkspaceDir {
  return detectWorkspaceDir(rootDir) ?? COOP_DIR;
}

function missingConfigError(rootDir: string): Error {
  const coopConfig = path.relative(rootDir, configPathFor(rootDir, COOP_DIR));
  return new Error(`COOP config missing at ${coopConfig}. Run: coop init`);
}

function parseConfig(raw: string): RepoConfig {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !line.startsWith("#"));
  const map = new Map<string, string>();
  for (const line of lines) {
    const ix = line.indexOf(":");
    if (ix <= 0) continue;
    map.set(line.slice(0, ix).trim(), line.slice(ix + 1).trim());
  }

  const spec = Number(map.get("spec_version") ?? DEFAULT_CONFIG.spec_version);
  const idPrefix = map.get("id_prefix") ?? DEFAULT_CONFIG.id_prefix;
  const strategy = String(map.get("id_strategy") ?? DEFAULT_CONFIG.id_strategy ?? "text").trim().toLowerCase();
  const rawNextId = map.get("next_id");
  const nextId = rawNextId != null ? Number(rawNextId) : undefined;
  if (!Number.isInteger(spec) || spec <= 0) throw new Error("config.yml must define a numeric spec_version.");
  if (nextId != null && (!Number.isInteger(nextId) || nextId <= 0)) {
    throw new Error("config.yml next_id must be a positive integer when present.");
  }
  if (!/^[A-Za-z][A-Za-z0-9-]*$/.test(idPrefix)) {
    throw new Error("config.yml must define id_prefix using letters, numbers, or '-'.");
  }
  if (strategy !== "text" && strategy !== "counter") {
    throw new Error("config.yml id_strategy must be either 'text' or 'counter'.");
  }

  return {
    spec_version: spec,
    id_prefix: idPrefix,
    id_strategy: strategy as RepoConfig["id_strategy"],
    ...(nextId != null ? { next_id: nextId } : {}),
  };
}

function configToString(config: RepoConfig): string {
  const lines = [
    `spec_version: ${config.spec_version}`,
    `id_prefix: ${config.id_prefix}`,
    `id_strategy: ${config.id_strategy ?? "text"}`,
  ];
  if (config.next_id != null) {
    lines.push(`next_id: ${config.next_id}`);
  }
  lines.push("");
  return lines.join("\n");
}

function toPortablePath(value: string): string {
  return value.split(path.sep).join("/");
}

function ensureReleasesDir(rootDir: string, workspaceDir: WorkspaceDir): void {
  fs.mkdirSync(releasesPathFor(rootDir, workspaceDir), { recursive: true });
}

function releaseHeader(date: string): string {
  return `## ${date}`;
}

function releaseEntryLine(item: BacklogItem, previousStatus: ItemStatus, nextStatus: ItemStatus): string {
  const timestamp = new Date().toISOString();
  return [
    `- [${nextStatus.toUpperCase()}] ${item.id} (${item.type})`,
    `  - Title: ${item.title}`,
    `  - Status: ${previousStatus} -> ${nextStatus}`,
    `  - File: ${toPortablePath(item.filePath)}`,
    `  - Updated: ${timestamp}`,
  ].join("\n");
}

function hasReleaseEntry(content: string, id: string): boolean {
  return new RegExp(`^\\- \\[[A-Z_]+\\]\\s+${id}\\b`, "m").test(content);
}

function appendReleaseEntry(
  rootDir: string,
  workspaceDir: WorkspaceDir,
  item: BacklogItem,
  previousStatus: ItemStatus,
  nextStatus: ItemStatus,
): string {
  ensureReleasesDir(rootDir, workspaceDir);
  const now = new Date();
  const date = now.toISOString().slice(0, 10);
  const releasePath = path.join(releasesPathFor(rootDir, workspaceDir), `${date}.md`);
  const heading = "# COOP Release Notes";
  const dayHeader = releaseHeader(date);
  const entry = releaseEntryLine(item, previousStatus, nextStatus);

  if (!fs.existsSync(releasePath)) {
    fs.writeFileSync(
      releasePath,
      [
        `${heading}\n`,
        `${dayHeader}\n`,
        `${entry}\n`,
        "",
      ].join("\n"),
      "utf8",
    );
    return toPortablePath(path.relative(rootDir, releasePath));
  }

  const existing = fs.readFileSync(releasePath, "utf8");
  if (hasReleaseEntry(existing, item.id)) return toPortablePath(path.relative(rootDir, releasePath));

  let nextContent = existing;
  if (!existing.includes(`## ${date}`)) {
    if (!nextContent.endsWith("\n")) nextContent += "\n";
    nextContent += `${dayHeader}\n`;
  }
  if (!nextContent.endsWith("\n")) nextContent += "\n";
  nextContent += `${entry}\n`;
  fs.writeFileSync(releasePath, `${nextContent}\n`, "utf8");
  return toPortablePath(path.relative(rootDir, releasePath));
}

export interface CompletionResult {
  item: BacklogItem;
  previousStatus: ItemStatus;
  releaseFile?: string;
  alreadyComplete: boolean;
}

/**
 * Marks an item as done and appends release-note metadata when status changes.
 * [SPEC: Architecture v2.0 §2]
 */
export function completeItem(rootDir: string, id: string): CompletionResult {
  const state = loadState(rootDir);
  const existing = getItemById(state, id);
  if (!existing) throw new Error(`Item ${id} not found.`);

  if (existing.status === "done") {
    return {
      item: existing,
      previousStatus: existing.status,
      alreadyComplete: true,
    };
  }

  const updated = updateItem(rootDir, id, { status: "done" });
  const releaseFile = appendReleaseEntry(rootDir, state.workspaceDir, updated, existing.status, updated.status);

  return {
    item: updated,
    previousStatus: existing.status,
    releaseFile,
    alreadyComplete: false,
  };
}

function normalizePriority(value?: unknown): string {
  if (typeof value !== "string") return "p2";
  const trimmed = value.trim().toLowerCase();
  return trimmed.length ? trimmed : "p2";
}

function normalizeLabels(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) return value.map((entry) => String(entry).trim()).filter(Boolean);
  if (typeof value === "string") return value.split(",").map((entry) => entry.trim()).filter(Boolean);
  return [];
}

function normalizeArray(value: unknown): string[] {
  return normalizeLabels(value);
}

function normalizeAgent(value: unknown): Record<string, unknown> | undefined {
  if (!value || typeof value !== "object") return undefined;
  const source = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (typeof source.goal === "string" && source.goal.trim()) out.goal = source.goal.trim();
  if (Array.isArray(source.context_paths)) out.context_paths = source.context_paths;
  if (source.commands && typeof source.commands === "object") out.commands = source.commands;
  if (Array.isArray(source.constraints)) out.constraints = source.constraints;
  if (Array.isArray(source.risks)) out.risks = source.risks;
  if (Array.isArray(source.prompt_hints)) out.prompt_hints = source.prompt_hints;

  return Object.keys(out).length ? out : undefined;
}

function validateAndNormalize(data: Record<string, unknown>, sourceFile: string): BacklogItemData {
  const id = String(data.id ?? "").trim();
  const type = String(data.type ?? "").trim() as ItemType;
  const title = String(data.title ?? "").trim();
  const status = String(data.status ?? "todo").trim().toLowerCase() as ItemStatus;
  const created = String(data.created ?? "").trim() || new Date().toISOString();
  const updated = String(data.updated ?? "").trim() || new Date().toISOString();

  if (!ITEM_ID_RE.test(id)) throw new Error(`Invalid or missing id in ${sourceFile}`);
  if (!ITEM_TYPES.includes(type)) throw new Error(`Invalid item type in ${sourceFile}: ${String(data.type)}`);
  if (!title) throw new Error(`Missing item title in ${sourceFile}`);
  if (!ITEM_STATUSES.includes(status)) throw new Error(`Invalid status in ${sourceFile}: ${String(data.status)}`);

  return {
    id,
    type,
    title,
    status,
    created,
    updated,
    priority: normalizePriority(data.priority),
    points: typeof data.points === "number" ? data.points : undefined,
    owner: typeof data.owner === "string" ? data.owner.trim() || undefined : undefined,
    labels: normalizeLabels(data.labels),
    links: data.links ? (data.links as Record<string, string>) : undefined,
    depends_on: normalizeArray(data.depends_on),
    acceptance: normalizeArray(data.acceptance),
    agent: normalizeAgent(data.agent) as Record<string, unknown> | undefined,
    parent_id: typeof data.parent_id === "string" ? data.parent_id.trim() || undefined : undefined,
  };
}

function parseItem(filePath: string, rootDir: string): BacklogItem {
  const raw = fs.readFileSync(filePath, "utf8");
  const parsed = matter(raw);
  const data = validateAndNormalize(parsed.data as Record<string, unknown>, path.relative(rootDir, filePath));
  return {
    ...data,
    body: parsed.content || "",
    filePath: path.relative(rootDir, filePath),
  };
}

function walk(dir: string): string[] {
  const out: string[] = [];
  if (!fs.existsSync(dir)) return out;
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(file));
    if (entry.isFile() && file.endsWith(".md")) out.push(file);
  }
  return out;
}

function itemPath(type: ItemType, id: string, rootDir: string, workspaceDir: WorkspaceDir): string {
  return path.join(backlogPathFor(rootDir, workspaceDir), ITEM_DIRS[type], `${id}.md`);
}

function normalizeFrontmatterValue(value: unknown): unknown {
  if (value == null) return undefined;

  if (Array.isArray(value)) {
    const normalized = value
      .map((entry) => (typeof entry === "string" ? entry.trim() : entry))
      .filter((entry) => entry != null && entry !== "");
    return normalized.length ? normalized : undefined;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length ? trimmed : undefined;
  }

  if (typeof value === "object") {
    const object = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(object)) {
      const normalized = normalizeFrontmatterValue(entry);
      if (normalized !== undefined) {
        out[key] = normalized;
      }
    }
    return Object.keys(out).length ? out : undefined;
  }

  return value;
}

function serialize(item: BacklogItemData, body = ""): string {
  const source: Record<string, unknown> = {
    id: item.id,
    type: item.type,
    title: item.title,
    status: item.status,
    created: item.created,
    updated: item.updated,
    priority: item.priority,
    points: item.points,
    owner: item.owner,
    labels: item.labels,
    links: item.links,
    depends_on: item.depends_on,
    acceptance: item.acceptance,
    agent: item.agent,
    parent_id: item.parent_id,
  };

  const frontmatter: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(source)) {
    const normalized = normalizeFrontmatterValue(value);
    if (normalized !== undefined) {
      frontmatter[key] = normalized;
    }
  }

  return matter.stringify(body || "", frontmatter);
}

function sortPriorityValue(priority?: string): number {
  const value = (priority || "p2").toLowerCase();
  if (value === "p0") return 0;
  if (value === "p1") return 1;
  if (value === "p2") return 2;
  if (value === "p3") return 3;
  if (value === "p4") return 4;
  return 99;
}

function slugForId(input: string): string {
  return input
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

function shortIdToken(): string {
  const stamp = Date.now().toString(36);
  const rand = Math.random().toString(36).slice(2, 8);
  return `${stamp}${rand}`.slice(-8);
}

function nextGeneratedId(config: RepoConfig, title: string, existing: Map<string, BacklogItem>): string {
  const strategy = config.id_strategy ?? "text";
  const prefix = slugForId(config.id_prefix) || "coop";

  if (strategy === "counter") {
    const next = config.next_id ?? 1;
    return `${prefix}-${String(next).padStart(3, "0")}`;
  }

  const titleSlug = slugForId(title) || "item";
  const base = `${prefix}-${titleSlug}`;
  if (!existing.has(toIdKey(base))) return base;

  for (let i = 0; i < 64; i += 1) {
    const candidate = `${base}-${shortIdToken()}`;
    if (!existing.has(toIdKey(candidate))) return candidate;
  }

  throw new Error(`Unable to generate unique id for title "${title}". Provide --id explicitly.`);
}

/**
 * Ensures the canonical .coop workspace layout and default config exist.
 * [SPEC: Architecture v2.0 §2, §3]
 */
export function ensureCoopLayout(rootDir: string): void {
  const workspaceDir = preferredWorkspaceDir(rootDir);
  const root = path.join(rootDir, workspaceDir);
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(path.join(root, "releases"), { recursive: true });
  fs.mkdirSync(path.join(root, "plans"), { recursive: true });
  fs.mkdirSync(path.join(root, "views"), { recursive: true });
  fs.mkdirSync(path.join(root, "templates"), { recursive: true });
  for (const dir of Object.values(ITEM_DIRS)) {
    fs.mkdirSync(path.join(root, "backlog", dir), { recursive: true });
  }

  const configFile = path.join(root, "config.yml");
  if (!fs.existsSync(configFile)) {
    fs.writeFileSync(configFile, configToString(DEFAULT_CONFIG), "utf8");
  }
}

/**
 * Loads repository config and backlog state from disk into an indexed in-memory view.
 * [SPEC: Architecture v2.0 §2]
 */
export function loadState(rootDir: string): RepoState {
  const workspaceDir = detectWorkspaceDir(rootDir);
  if (!workspaceDir) throw missingConfigError(rootDir);
  const configPath = configPathFor(rootDir, workspaceDir);
  if (!fs.existsSync(configPath)) throw missingConfigError(rootDir);
  const config = parseConfig(fs.readFileSync(configPath, "utf8"));
  const items: BacklogItem[] = [];
  const itemsById = new Map<string, BacklogItem>();

  for (const type of ITEM_TYPES) {
    const dir = path.join(backlogPathFor(rootDir, workspaceDir), ITEM_DIRS[type]);
    const files = walk(dir);
    for (const file of files) {
      const item = parseItem(file, rootDir);
      const key = toIdKey(item.id);
      if (itemsById.has(key)) {
        throw new Error(`Duplicate item id ${item.id} found while reading ${file}.`);
      }
      items.push(item);
      itemsById.set(key, item);
    }
  }

  return { rootDir, workspaceDir, config, items, itemsById };
}

/**
 * Filters and sorts backlog items by status/owner/label/type/search.
 * [SPEC: Architecture v2.0 §23]
 */
export function queryItems(state: RepoState, filter: FilterSpec): BacklogItem[] {
  const status = filter.status?.toLowerCase();
  const owner = filter.owner?.toLowerCase();
  const label = filter.label?.toLowerCase();
  const typeFilter = filter.type;
  const search = filter.search?.toLowerCase();

  return state.items
    .filter((item) => {
      if (status && item.status !== status) return false;
      if (owner && ((item.owner || "").toLowerCase() !== owner)) return false;
      if (label && !(item.labels ?? []).map((entry) => entry.toLowerCase()).includes(label)) return false;
      if (typeFilter) {
        const set = new Set(
          Array.isArray(typeFilter) ? typeFilter : String(typeFilter).split(",").map((entry) => entry.trim().toLowerCase()),
        );
        const want = item.type.toLowerCase();
        if (!set.has(want)) return false;
      }
      if (search) {
        const haystack = `${item.id} ${item.title} ${item.body} ${item.labels?.join(" ")} ${item.owner || ""}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const p = sortPriorityValue(a.priority) - sortPriorityValue(b.priority);
      if (p !== 0) return p;
      if (a.type !== b.type) return a.type.localeCompare(b.type);
      return a.id.localeCompare(b.id);
    });
}

/**
 * Resolves an item by case-insensitive identifier.
 * [SPEC: Architecture v2.0 §2]
 */
export function getItemById(state: RepoState, id: string): BacklogItem | null {
  return state.itemsById.get(toIdKey(id)) ?? null;
}

/**
 * Creates and persists a new backlog item with generated or explicit identifier.
 * [SPEC: Schema v2.0 §3]
 */
export function createItem(rootDir: string, params: CreateItemParams): BacklogItem {
  const state = loadState(rootDir);
  const { config } = state;
  if (!ITEM_TYPES.includes(params.type)) {
    throw new Error(`Unknown type ${params.type}.`);
  }
  if (!params.title?.trim()) {
    throw new Error("Item title is required.");
  }

  const status = (params.status || "todo") as ItemStatus;
  if (!ITEM_STATUSES.includes(status)) {
    throw new Error(`Unknown status ${status}.`);
  }

  const nextId = params.id ? params.id.trim() : nextGeneratedId(config, params.title, state.itemsById);
  if (!ITEM_ID_RE.test(nextId)) {
    throw new Error(`Invalid id ${nextId}.`);
  }
  if (state.itemsById.has(toIdKey(nextId))) {
    throw new Error(`Item ${nextId} already exists.`);
  }

  const item: BacklogItemData = {
    id: nextId,
    type: params.type,
    title: params.title,
    status,
    created: new Date().toISOString(),
    updated: new Date().toISOString(),
    priority: normalizePriority(params.priority || "p2"),
    points: params.points,
    owner: params.owner,
    labels: params.labels ?? [],
    links: params.links,
    depends_on: params.depends_on ?? [],
    acceptance: params.acceptance ?? [],
    agent: params.agent as Record<string, unknown> | undefined,
    parent_id: params.parent_id,
  };

  const itemPathName = itemPath(params.type, item.id, rootDir, state.workspaceDir);
  fs.writeFileSync(itemPathName, serialize(item, params.body || ""), "utf8");

  if ((config.id_strategy ?? "text") === "counter") {
    const numericMatch = /-(\d+)$/.exec(item.id);
    if (numericMatch) {
      const numericValue = Number(numericMatch[1]);
      if (Number.isInteger(numericValue) && numericValue >= (config.next_id ?? 1)) {
        config.next_id = numericValue + 1;
        fs.writeFileSync(configPathFor(rootDir, state.workspaceDir), configToString(config), "utf8");
      }
    }
  }

  return {
    ...item,
    body: params.body || "",
    filePath: path.relative(rootDir, itemPathName),
  };
}

/**
 * Updates mutable backlog fields and rewrites frontmatter/body atomically.
 * [SPEC: Schema v2.0 §3]
 */
export function updateItem(rootDir: string, id: string, patch: UpdateItemParams): BacklogItem {
  const state = loadState(rootDir);
  const existing = getItemById(state, id);
  if (!existing) throw new Error(`Item ${id} not found.`);

  const next: BacklogItemData = {
    ...existing,
    title: patch.title || existing.title,
    status: (patch.status || existing.status) as ItemStatus,
    type: patch.type || existing.type,
    priority: normalizePriority(patch.priority || existing.priority),
    points: patch.points !== undefined ? patch.points : existing.points,
    owner: patch.owner !== undefined ? patch.owner : existing.owner,
    labels: patch.labels ?? existing.labels,
    links: patch.links ?? existing.links,
    depends_on: patch.depends_on ?? existing.depends_on,
    acceptance: patch.acceptance ?? existing.acceptance,
    agent: patch.agent ? (patch.agent as Record<string, unknown>) : existing.agent,
    created: existing.created,
    updated: new Date().toISOString(),
    parent_id: existing.parent_id,
  };

  if (!ITEM_TYPES.includes(next.type)) throw new Error(`Unknown type ${next.type}.`);
  if (!ITEM_STATUSES.includes(next.status)) throw new Error(`Unknown status ${next.status}.`);

  const filePath = path.join(rootDir, existing.filePath);
  fs.writeFileSync(filePath, serialize(next, patch.body || existing.body), "utf8");
  return {
    ...next,
    body: patch.body || existing.body,
    filePath: existing.filePath,
  };
}

/**
 * Deletes an item if it has no remaining child references.
 * [SPEC: Architecture v2.0 §2]
 */
export function deleteItem(rootDir: string, id: string): BacklogItem {
  const state = loadState(rootDir);
  const existing = getItemById(state, id);
  if (!existing) throw new Error(`Item ${id} not found.`);

  const existingKey = toIdKey(existing.id);
  const children = state.items.filter((item) => item.parent_id && toIdKey(item.parent_id) === existingKey);
  if (children.length > 0) {
    throw new Error(`Cannot delete ${existing.id} because it has ${children.length} child item(s). Remove children first.`);
  }

  fs.unlinkSync(path.join(rootDir, existing.filePath));
  return existing;
}

/**
 * Renders a plain-text agent prompt from task metadata and acceptance criteria.
 * [SPEC: Architecture v2.0 §13]
 */
export function renderAgentPrompt(item: BacklogItem): string {
  const lines = [
    `Task ${item.id}: ${item.title}`,
    `Type: ${item.type}`,
    `Priority: ${item.priority || "p2"}`,
    `Status: ${item.status}`,
    "",
    "Acceptance:",
    ...(item.acceptance?.length ? item.acceptance : ["No explicit acceptance criteria"]).map((entry) => `- ${entry}`),
    "",
    "Agent context:",
    ...(() => {
      const agent = item.agent;
      if (!agent) return ["- No agent data present."];
      const context = [
        `- Goal: ${agent.goal || "Not set"}`,
        `- Context paths: ${(agent.context_paths || []).join(", ") || "None"}`,
        `- Constraints: ${(agent.constraints || []).join(", ") || "None"}`,
        `- Risks: ${(agent.risks || []).join(", ") || "None"}`,
      ];
      if (agent.commands) {
        context.push("- Commands:");
        for (const [name, command] of Object.entries(agent.commands)) {
          if (!command) continue;
          context.push(`  - ${name}: ${command}`);
        }
      }
      return context;
    })(),
  ];

  return lines.join("\n");
}

/**
 * Performs repository-wide structural and referential checks for backlog files.
 * [SPEC: Schema v2.0 §12]
 */
export function validateRepo(rootDir: string): { valid: boolean; errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const workspaceDir = detectWorkspaceDir(rootDir);
  if (!workspaceDir || !fs.existsSync(configPathFor(rootDir, workspaceDir))) {
    errors.push("Missing .coop/config.yml. Run coop init first.");
    return { valid: false, errors, warnings };
  }

  let state: RepoState;
  try {
    state = loadState(rootDir);
  } catch (error) {
    errors.push(`Cannot read backlog: ${error instanceof Error ? error.message : String(error)}`);
    return { valid: false, errors, warnings };
  }

  for (const item of state.items) {
    if (!ITEM_ID_RE.test(item.id)) errors.push(`Invalid id ${item.id}`);
    if (!ITEM_TYPES.includes(item.type)) errors.push(`Invalid type ${item.type} in ${item.id}`);
    if (!ITEM_STATUSES.includes(item.status)) errors.push(`Invalid status ${item.status} in ${item.id}`);
    if (!item.title.trim()) errors.push(`Missing title in ${item.id}`);
    for (const dep of item.depends_on ?? []) {
      if (!state.itemsById.has(toIdKey(dep))) {
        errors.push(`Item ${item.id} depends_on missing target ${dep}`);
      }
    }
    if (item.parent_id && !state.itemsById.has(toIdKey(item.parent_id))) {
      warnings.push(`Item ${item.id} has unresolved parent_id ${item.parent_id}`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

