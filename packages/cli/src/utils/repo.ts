import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";

import {
  coop_project_config_path,
  coop_workspace_config_path,
  list_projects as listWorkspaceProjects,
  parseTaskFile,
  read_project_config,
  read_workspace_config,
  resolve_project,
  write_workspace_config,
  writeYamlFile,
  type CoopConfig,
  type CoopProjectRef,
  type CoopWorkspaceConfig,
} from "@kitsy/coop-core";
import type { Task } from "@kitsy/coop-core";

export type IndexDataFormat = "yaml" | "json";
export type IdGenerationEntity = "task" | "idea" | "track" | "delivery" | "run";
export type NamingEntity = IdGenerationEntity;
export type NamingTemplates = Record<NamingEntity, string>;
export type NamingTokenRegistry = Record<string, { values: string[]; default?: string }>;
export type IdGenerationContext = {
  entityType: IdGenerationEntity;
  title?: string;
  name?: string;
  taskType?: string;
  track?: string;
  status?: string;
  prefix?: string;
  fields?: Record<string, string | undefined>;
};
const SEQ_MARKER = "COOPSEQTOKEN";

export type CoopConfigView = {
  ideaPrefix: string;
  taskPrefix: string;
  indexDataFormat: IndexDataFormat;
  idNamingTemplate: string;
  idNamingTemplates: NamingTemplates;
  idTokens: NamingTokenRegistry;
  idSeqPadding: number;
  artifactsDir: string;
  projectName: string;
  projectId: string;
  projectAliases: string[];
  raw: Record<string, unknown>;
  filePath: string;
};

export type CoopIdentity = {
  name: string;
  id: string;
  aliases: string[];
  repoName: string;
  repoRoot: string;
};

export type CoopProjectView = CoopProjectRef;
export const DEFAULT_ID_NAMING_TEMPLATE = "<TYPE>-<TITLE16>-<SEQ>";
export const DEFAULT_ARTIFACTS_DIR = "docs";
export const DEFAULT_TITLE_TOKEN_LENGTH = 16;
export const DEFAULT_NAMING_TEMPLATES: NamingTemplates = {
  task: DEFAULT_ID_NAMING_TEMPLATE,
  idea: DEFAULT_ID_NAMING_TEMPLATE,
  track: "<NAME_SLUG>",
  delivery: "<NAME_SLUG>",
  run: "<TYPE>-<YYMMDD>-<RAND>",
};
const SEMANTIC_WORD_MAX = 4;
const BUILT_IN_NAMING_TOKENS = new Set([
  "TYPE",
  "ENTITY",
  "TITLE",
  "TRACK",
  "STATUS",
  "TASK_TYPE",
  "PREFIX",
  "USER",
  "YYMMDD",
  "RAND",
  "SEQ",
  "NAME",
  "NAME_SLUG",
]);

function isBuiltInNamingToken(token: string): boolean {
  const upper = token.toUpperCase();
  return BUILT_IN_NAMING_TOKENS.has(upper) || /^TITLE\d{1,2}$/.test(upper);
}
const SEMANTIC_STOP_WORDS = new Set([
  "A",
  "AN",
  "AND",
  "AS",
  "AT",
  "BY",
  "FOR",
  "FROM",
  "IN",
  "INTO",
  "OF",
  "ON",
  "OR",
  "THE",
  "TO",
  "WITH",
]);

export function resolveCoopHome(): string {
  const configured = process.env.COOP_HOME?.trim();
  if (configured) {
    return path.resolve(configured);
  }
  return path.join(os.homedir(), ".coop");
}

export function resolveRepoRoot(start: string = process.cwd()): string {
  let current = path.resolve(start);
  const configuredCoopHome = path.resolve(resolveCoopHome());
  const defaultCoopHome = path.resolve(path.join(os.homedir(), ".coop"));
  while (true) {
    const coopDir = path.join(current, ".coop");
    const isGlobalCoopHome = path.resolve(coopDir) === configuredCoopHome || path.resolve(coopDir) === defaultCoopHome;
    if (fs.existsSync(path.join(current, ".git")) || (fs.existsSync(coopDir) && !isGlobalCoopHome)) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      return path.resolve(start);
    }
    current = parent;
  }
}

export function resolveRequestedProject(argv: string[] = process.argv): string | undefined {
  for (let i = 0; i < argv.length; i += 1) {
    const current = argv[i]?.trim();
    if (current === "--project" || current === "-p") {
      const next = argv[i + 1]?.trim();
      return next || undefined;
    }
    if (current?.startsWith("--project=")) {
      return current.slice("--project=".length).trim() || undefined;
    }
  }
  return undefined;
}

export function coopWorkspaceDir(root: string): string {
  return path.join(root, ".coop");
}

export function coopDir(root: string, projectId = resolveRequestedProject()): string {
  return resolve_project(root, { project: projectId, require: true }).root;
}

export function ensureCoopInitialized(root: string, projectId = resolveRequestedProject()): string {
  const workspaceDir = coopWorkspaceDir(root);
  if (!fs.existsSync(workspaceDir)) {
    throw new Error(`Missing .coop directory at ${workspaceDir}. Run 'coop init'.`);
  }
  const project = resolve_project(root, { project: projectId, require: true });
  if (!fs.existsSync(project.root)) {
    throw new Error(`Missing COOP project directory at ${project.root}. Run 'coop init'.`);
  }
  return project.root;
}

export function coopConfigPath(root: string, projectId = resolveRequestedProject()): string {
  return coop_project_config_path(ensureCoopInitialized(root, projectId));
}

export function coopWorkspaceConfigPath(root: string): string {
  return coop_workspace_config_path(root);
}

export function readWorkspaceConfig(root: string): CoopWorkspaceConfig {
  return read_workspace_config(root);
}

export function writeWorkspaceConfig(root: string, config: CoopWorkspaceConfig): void {
  write_workspace_config(root, config);
}

export function listProjects(root: string): CoopProjectView[] {
  return listWorkspaceProjects(root);
}

export function resolveProject(root: string, projectId = resolveRequestedProject()): CoopProjectView {
  return resolve_project(root, { project: projectId, require: true });
}

export function readCoopConfig(root: string, projectId = resolveRequestedProject()): CoopConfigView {
  const project = resolve_project(root, { project: projectId, require: false });
  const configPath = coop_project_config_path(project.root);
  const repoName = path.basename(path.resolve(root));
  if (!fs.existsSync(configPath)) {
    return {
      ideaPrefix: "IDEA",
      taskPrefix: "PM",
      indexDataFormat: "yaml",
      idNamingTemplate: DEFAULT_ID_NAMING_TEMPLATE,
      idNamingTemplates: { ...DEFAULT_NAMING_TEMPLATES },
      idTokens: {},
      idSeqPadding: 0,
      artifactsDir: DEFAULT_ARTIFACTS_DIR,
      projectName: repoName || "COOP Workspace",
      projectId: repoName || "workspace",
      projectAliases: [],
      raw: {},
      filePath: configPath,
    };
  }

  const config = read_project_config(project.root) as unknown as Record<string, unknown>;
  const projectRaw =
    typeof config.project === "object" && config.project !== null ? (config.project as Record<string, unknown>) : {};
  const projectName =
    typeof projectRaw.name === "string" && projectRaw.name.trim().length > 0 ? projectRaw.name.trim() : repoName;
  const resolvedProjectId =
    typeof projectRaw.id === "string" && projectRaw.id.trim().length > 0 ? projectRaw.id.trim() : repoName;
  const projectAliases = Array.isArray(projectRaw.aliases)
    ? projectRaw.aliases.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
    : [];
  const idPrefixesRaw = config.id_prefixes;
  const idPrefixes =
    typeof idPrefixesRaw === "object" && idPrefixesRaw !== null
      ? (idPrefixesRaw as Record<string, unknown>)
      : {};

  const ideaPrefix = typeof idPrefixes.idea === "string" ? idPrefixes.idea : "IDEA";
  const taskPrefix = typeof idPrefixes.task === "string" ? idPrefixes.task : "PM";
  const indexRaw =
    typeof config.index === "object" && config.index !== null ? (config.index as Record<string, unknown>) : {};
  const indexDataRaw = indexRaw.data;
  const indexDataFormat = indexDataRaw === "json" ? "json" : "yaml";

  const idNamingTemplates = readNamingTemplates(config);
  const idNamingTemplate = idNamingTemplates.task;
  const idTokens = readNamingTokens(config);
  const idRaw = typeof config.id === "object" && config.id !== null ? (config.id as Record<string, unknown>) : {};
  const idSeqPaddingRaw = idRaw.seq_padding;
  const idSeqPadding = Number.isInteger(idSeqPaddingRaw) && Number(idSeqPaddingRaw) >= 0 ? Number(idSeqPaddingRaw) : 0;
  const artifactsRaw =
    typeof config.artifacts === "object" && config.artifacts !== null
      ? (config.artifacts as Record<string, unknown>)
      : {};
  const artifactsDir =
    typeof artifactsRaw.dir === "string" && artifactsRaw.dir.trim().length > 0
      ? artifactsRaw.dir.trim()
      : DEFAULT_ARTIFACTS_DIR;
  return {
    ideaPrefix,
    taskPrefix,
    indexDataFormat,
    idNamingTemplate,
    idNamingTemplates,
    idTokens,
    idSeqPadding,
    artifactsDir,
    projectName: projectName || "COOP Workspace",
    projectId: resolvedProjectId || "workspace",
    projectAliases,
    raw: config,
    filePath: configPath,
  };
}

export function writeCoopConfig(root: string, config: Record<string, unknown>): void {
  const configPath = coopConfigPath(root);
  writeYamlFile(configPath, config);
}

function sanitizeIdentityPart(value: string, fallback: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  return normalized || fallback;
}

function slugifyLower(value: string, fallback = "item"): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  return normalized || fallback;
}

export function normalizeNamingTokenName(value: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
  if (!normalized) {
    throw new Error("Naming token names must contain letters, numbers, or underscores.");
  }
  return normalized;
}

export function normalizeNamingTokenValue(value: string): string {
  const normalized = value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .replace(/_+/g, "_");
  if (!normalized) {
    throw new Error("Naming token values must contain letters or numbers.");
  }
  return normalized;
}

function readNamingTemplates(rawConfig: Record<string, unknown>): NamingTemplates {
  const idRaw = typeof rawConfig.id === "object" && rawConfig.id !== null ? (rawConfig.id as Record<string, unknown>) : {};
  const namingRaw = idRaw.naming;
  if (typeof namingRaw === "string" && namingRaw.trim().length > 0) {
    return {
      ...DEFAULT_NAMING_TEMPLATES,
      task: namingRaw.trim(),
      idea: namingRaw.trim(),
    };
  }

  const namingRecord = typeof namingRaw === "object" && namingRaw !== null ? (namingRaw as Record<string, unknown>) : {};
  return {
    task:
      typeof namingRecord.task === "string" && namingRecord.task.trim().length > 0
        ? namingRecord.task.trim()
        : DEFAULT_NAMING_TEMPLATES.task,
    idea:
      typeof namingRecord.idea === "string" && namingRecord.idea.trim().length > 0
        ? namingRecord.idea.trim()
        : DEFAULT_NAMING_TEMPLATES.idea,
    track:
      typeof namingRecord.track === "string" && namingRecord.track.trim().length > 0
        ? namingRecord.track.trim()
        : DEFAULT_NAMING_TEMPLATES.track,
    delivery:
      typeof namingRecord.delivery === "string" && namingRecord.delivery.trim().length > 0
        ? namingRecord.delivery.trim()
        : DEFAULT_NAMING_TEMPLATES.delivery,
    run:
      typeof namingRecord.run === "string" && namingRecord.run.trim().length > 0
        ? namingRecord.run.trim()
        : DEFAULT_NAMING_TEMPLATES.run,
  };
}

function readNamingTokens(rawConfig: Record<string, unknown>): NamingTokenRegistry {
  const idRaw = typeof rawConfig.id === "object" && rawConfig.id !== null ? (rawConfig.id as Record<string, unknown>) : {};
  const tokensRaw = typeof idRaw.tokens === "object" && idRaw.tokens !== null ? (idRaw.tokens as Record<string, unknown>) : {};
  const tokens: NamingTokenRegistry = {};
  for (const [rawName, rawValue] of Object.entries(tokensRaw)) {
    const name = normalizeNamingTokenName(rawName);
    const valuesRecord = typeof rawValue === "object" && rawValue !== null ? (rawValue as Record<string, unknown>) : {};
    const values = Array.isArray(valuesRecord.values)
      ? Array.from(
          new Set(
            valuesRecord.values
              .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
              .map((entry) => normalizeNamingTokenValue(entry)),
          ),
        ).sort((a, b) => a.localeCompare(b))
      : [];
    const defaultValue =
      typeof valuesRecord.default === "string" && valuesRecord.default.trim().length > 0
        ? normalizeNamingTokenValue(valuesRecord.default)
        : undefined;
    if (defaultValue && values.length > 0 && !values.includes(defaultValue)) {
      throw new Error(`Naming token '${name}' default '${defaultValue}' is not present in its allowed values.`);
    }
    tokens[name] = { values, default: defaultValue };
  }
  return tokens;
}

export function repoDisplayName(root: string): string {
  const base = path.basename(path.resolve(root)).trim();
  return base || "COOP Workspace";
}

export function repoIdentityId(root: string): string {
  return sanitizeIdentityPart(repoDisplayName(root), "workspace");
}

export function readCoopIdentity(root: string): CoopIdentity {
  const config = readCoopConfig(root);
  return {
    name: config.projectName,
    id: config.projectId,
    aliases: [...config.projectAliases],
    repoName: repoDisplayName(root),
    repoRoot: path.resolve(root),
  };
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

export function listTrackFiles(root: string): string[] {
  return walkFiles(path.join(ensureCoopInitialized(root), "tracks"), new Set([".yml", ".yaml"]));
}

export function listDeliveryFiles(root: string): string[] {
  return walkFiles(path.join(ensureCoopInitialized(root), "deliveries"), new Set([".yml", ".yaml", ".md"]));
}

export function loadTasks(root: string): Task[] {
  return listTaskFiles(root).map((filePath) => parseTaskFile(filePath).task);
}

export function findTaskFileById(root: string, id: string): string {
  const target = `${id}.md`.toLowerCase();
  const match = listTaskFiles(root).find((filePath) => path.basename(filePath).toLowerCase() === target);
  if (!match) {
    throw new Error(`Task '${id}' not found in the active COOP project.`);
  }
  return match;
}

export function nextNumericId(prefix: string, ids: string[]): string {
  return nextDistributedId(prefix, ids);
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

function normalizeIdPart(input: string, fallback: string, maxLength = 12): string {
  const normalized = input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-")
    .replace(/-/g, "");
  if (!normalized) return fallback;
  return normalized.slice(0, maxLength);
}

function resolveGitConfigValue(root: string, key: string): string | null {
  const result = spawnSync("git", ["config", "--get", key], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  if (result.status !== 0) return null;
  const value = result.stdout.trim();
  return value.length > 0 ? value : null;
}

function inferActor(root: string): string {
  const fromEnv =
    process.env.COOP_ID_NAMESPACE ||
    process.env.GIT_AUTHOR_NAME ||
    process.env.GIT_COMMITTER_NAME ||
    process.env.GIT_AUTHOR_EMAIL ||
    process.env.GIT_COMMITTER_EMAIL ||
    process.env.USERNAME ||
    process.env.USER;
  if (fromEnv) {
    return fromEnv.split("@")[0] ?? fromEnv;
  }

  const gitEmail = resolveGitConfigValue(root, "user.email");
  if (gitEmail) {
    return gitEmail.split("@")[0] ?? gitEmail;
  }

  const gitName = resolveGitConfigValue(root, "user.name");
  if (gitName) {
    return gitName;
  }

  return os.userInfo().username;
}

function shortDateToken(now = new Date()): string {
  const full = now.toISOString().slice(0, 10).replace(/-/g, "");
  return full.slice(2);
}

function randomToken(): string {
  return crypto.randomBytes(4).toString("hex").toUpperCase();
}

function sanitizeTemplateValue(input: string, fallback = "X"): string {
  const normalized = input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  return normalized || fallback;
}

function normalizeEntityIdValue(entityType: IdGenerationEntity, input: string, fallback = "COOP-ID"): string {
  if (entityType === "track" || entityType === "delivery") {
    return slugifyLower(input, slugifyLower(fallback, "item"));
  }
  return sanitizeTemplateValue(input, fallback);
}

function extractTemplateTokens(template: string): string[] {
  return Array.from(
    new Set(
      Array.from(template.matchAll(/<([^>]+)>/g))
        .map((match) => match[1]?.trim().toUpperCase())
        .filter((token): token is string => Boolean(token)),
    ),
  );
}

function sanitizeSemanticWord(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "")
    .trim();
}

function semanticWords(input: string): string[] {
  const rawWords = input
    .split(/[^a-zA-Z0-9]+/g)
    .map(sanitizeSemanticWord)
    .filter(Boolean);
  if (rawWords.length <= 1) {
    return rawWords;
  }
  const filtered = rawWords.filter((word) => !SEMANTIC_STOP_WORDS.has(word));
  return filtered.length > 0 ? filtered : rawWords;
}

export function semanticTitleToken(input: string, maxLength = DEFAULT_TITLE_TOKEN_LENGTH): string {
  const safeMaxLength = Number.isFinite(maxLength) ? Math.max(4, Math.floor(maxLength)) : DEFAULT_TITLE_TOKEN_LENGTH;
  const words = semanticWords(input);
  if (words.length === 0) {
    return "UNTITLED";
  }

  if (words.length === 1) {
    return words[0]!.slice(0, safeMaxLength) || "UNTITLED";
  }

  const segments: string[] = [];
  let used = 0;
  for (const word of words) {
    const remaining = safeMaxLength - used;
    if (remaining < 2) {
      break;
    }
    const segment = word.slice(0, Math.min(SEMANTIC_WORD_MAX, remaining));
    if (!segment) {
      continue;
    }
    segments.push(segment);
    used += segment.length;
  }

  if (segments.length > 0) {
    return segments.join("-");
  }

  return words[0]!.slice(0, safeMaxLength) || "UNTITLED";
}

export function namingTokenExamples(title = "Natural-language COOP command recommender"): Record<string, string> {
  return {
    "<TYPE>": "IDEA",
    "<TITLE>": semanticTitleToken(title, DEFAULT_TITLE_TOKEN_LENGTH),
    "<TITLE16>": semanticTitleToken(title, 16),
    "<TITLE24>": semanticTitleToken(title, 24),
    "<TRACK>": "MVP",
    "<SEQ>": "1",
    "<USER>": "PKVSI",
    "<YYMMDD>": "260320",
    "<RAND>": "AB12CD34",
    "<PREFIX>": "PM",
  };
}

function sequenceForPattern(existingIds: string[], prefix: string, suffix: string): number {
  const escapedPrefix = prefix.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedSuffix = suffix.toUpperCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const regex = new RegExp(`^${escapedPrefix}(\\d+)${escapedSuffix}$`);
  let max = 0;
  for (const id of existingIds) {
    const match = regex.exec(id.toUpperCase());
    if (!match) continue;
    const value = Number(match[1]);
    if (Number.isInteger(value) && value > max) {
      max = value;
    }
  }
  return max + 1;
}

function padSequence(value: number, size: number): string {
  const next = String(value);
  if (size <= 0) return next;
  return next.padStart(size, "0");
}

function buildIdContext(
  root: string,
  config: CoopConfigView,
  context: IdGenerationContext,
): Record<string, string> {
  const now = new Date();
  const entityType = context.entityType.toUpperCase();
  const fields = context.fields ?? {};
  const taskType = context.taskType?.trim() || "";
  const track = context.track?.trim() || "";
  const status = context.status?.trim() || "";
  const title = context.title?.trim() || "";
  const name = context.name?.trim() || context.title?.trim() || "";
  const prefix = context.prefix?.trim() || (context.entityType === "idea" ? config.ideaPrefix : config.taskPrefix);
  const actor = inferActor(root);

  const map: Record<string, string> = {
    TYPE: sanitizeTemplateValue(entityType, entityType),
    ENTITY: sanitizeTemplateValue(entityType, entityType),
    USER: normalizeIdPart(actor, "USER", 16),
    YYMMDD: shortDateToken(now),
    TITLE_SOURCE: title,
    TITLE: semanticTitleToken(title, DEFAULT_TITLE_TOKEN_LENGTH),
    TITLE16: semanticTitleToken(title, 16),
    TITLE24: semanticTitleToken(title, 24),
    TRACK: sanitizeTemplateValue(track || "UNASSIGNED", "UNASSIGNED"),
    STATUS: sanitizeTemplateValue(status || "TODO", "TODO"),
    TASK_TYPE: sanitizeTemplateValue(taskType || "FEATURE", "FEATURE"),
    PREFIX: sanitizeTemplateValue(prefix, "COOP"),
    NAME: name || "item",
    NAME_SLUG: slugifyLower(name || "item"),
    RAND: randomToken(),
  };

  const resolvedFields = { ...fields };
  for (const [tokenName, tokenConfig] of Object.entries(config.idTokens)) {
    if (!resolvedFields[tokenName] && tokenConfig.default) {
      resolvedFields[tokenName] = tokenConfig.default;
    }
  }

  for (const [key, value] of Object.entries(resolvedFields)) {
    if (!value || !value.trim()) continue;
    const tokenName = normalizeNamingTokenName(key);
    const upper = tokenName.toUpperCase();
    if (Object.prototype.hasOwnProperty.call(map, upper)) continue;
    const tokenConfig = config.idTokens[tokenName];
    if (!tokenConfig) {
      continue;
    }
    const normalizedValue = normalizeNamingTokenValue(value);
    if (tokenConfig.values.length > 0 && !tokenConfig.values.includes(normalizedValue)) {
      throw new Error(
        `Invalid value '${value}' for naming token '${tokenName}'. Allowed values: ${tokenConfig.values.join(", ")}.`,
      );
    }
    map[upper] = normalizedValue;
  }

  return map;
}

function replaceTemplateToken(token: string, contextMap: Record<string, string>): string {
  const upper = token.toUpperCase();
  if (upper === "SEQ") return SEQ_MARKER;
  if (upper === "RAND") return contextMap.RAND;
  if (upper === "YYMMDD") return contextMap.YYMMDD;
  if (upper === "USER") return contextMap.USER;
  if (upper === "TYPE" || upper === "ENTITY") return contextMap.TYPE;
  if (upper === "TITLE") return contextMap.TITLE;
  if (/^TITLE\d+$/.test(upper)) {
    const parsed = Number(upper.slice("TITLE".length));
    if (Number.isInteger(parsed) && parsed > 0) {
      return semanticTitleToken(contextMap.TITLE_SOURCE ?? "", parsed);
    }
    return contextMap.TITLE;
  }
  if (upper === "TRACK") return contextMap.TRACK;
  if (upper === "TASK_TYPE") return contextMap.TASK_TYPE;
  if (upper === "STATUS") return contextMap.STATUS;
  if (upper === "PREFIX") return contextMap.PREFIX;
  if (upper === "NAME") return contextMap.NAME;
  if (upper === "NAME_SLUG") return contextMap.NAME_SLUG;

  const dynamic = contextMap[upper];
  if (dynamic) return dynamic;
  return sanitizeTemplateValue(upper);
}

function renderNamingTemplate(template: string, contextMap: Record<string, string>, entityType: IdGenerationEntity): string {
  const normalizedTemplate = template.trim().length > 0 ? template : DEFAULT_ID_NAMING_TEMPLATE;
  const replaced = normalizedTemplate.replace(/<([^>]+)>/g, (_, token: string) => replaceTemplateToken(token, contextMap));
  return normalizeEntityIdValue(entityType, replaced, "COOP-ID");
}

export function defaultCoopAuthor(root: string): string {
  const actor = inferActor(root);
  return actor.trim() || "unknown";
}

export function normalizeEntityId(entityType: IdGenerationEntity, value: string): string {
  const trimmed = value.trim();
  if (!trimmed) {
    throw new Error(`Invalid ${entityType} id. Provide a non-empty value.`);
  }
  return normalizeEntityIdValue(entityType, trimmed, entityType);
}

export function namingTemplatesForRoot(root: string): NamingTemplates {
  return readCoopConfig(root).idNamingTemplates;
}

export function namingTokensForRoot(root: string): NamingTokenRegistry {
  return readCoopConfig(root).idTokens;
}

export function requiredCustomNamingTokens(root: string, entityType: IdGenerationEntity): string[] {
  const config = readCoopConfig(root);
  const template = config.idNamingTemplates[entityType];
  return extractTemplateTokens(template)
    .filter((token) => !isBuiltInNamingToken(token))
    .map((token) => token.toLowerCase())
    .filter((token) => !config.idTokens[token]?.default);
}

export function generateStableShortId(
  root: string,
  entityType: Exclude<IdGenerationEntity, "run">,
  primaryId: string,
  existingShortIds: string[] = [],
): string {
  const config = readCoopConfig(root);
  const digest = crypto
    .createHash("sha256")
    .update(`${config.projectId}:${entityType}:${primaryId}`)
    .digest("hex")
    .toLowerCase();
  const existing = new Set(existingShortIds.map((value) => value.toLowerCase()));
  for (let width = 12; width <= digest.length; width += 2) {
    const candidate = digest.slice(0, width);
    if (!existing.has(candidate)) {
      return candidate;
    }
  }
  throw new Error(`Unable to generate a unique short id for ${entityType} '${primaryId}'.`);
}

export function extractDynamicTokenFlags(
  commandPath: string[],
  knownValueOptions: string[],
  knownBooleanOptions: string[] = [],
  argv: string[] = process.argv.slice(2),
): Record<string, string> {
  const start = argv.findIndex((_, index) => commandPath.every((segment, offset) => argv[index + offset] === segment));
  if (start < 0) {
    return {};
  }
  const result: Record<string, string> = {};
  const valueOptions = new Set(knownValueOptions);
  const booleanOptions = new Set(knownBooleanOptions);
  for (let index = start + commandPath.length; index < argv.length; index += 1) {
    const token = argv[index] ?? "";
    if (!token.startsWith("--")) {
      continue;
    }
    const [rawName, inlineValue] = token.slice(2).split("=", 2);
    const name = rawName.trim();
    if (!name) {
      continue;
    }
    if (valueOptions.has(name)) {
      if (inlineValue === undefined) {
        index += 1;
      }
      continue;
    }
    if (booleanOptions.has(name) || name.startsWith("no-")) {
      continue;
    }
    const value = inlineValue ?? argv[index + 1];
    if (!value || value.startsWith("-")) {
      throw new Error(`Dynamic naming flag '--${name}' requires a value.`);
    }
    result[name] = value;
    if (inlineValue === undefined) {
      index += 1;
    }
  }
  return result;
}

export function nextDistributedId(prefix: string, existingIds: string[], root = process.cwd()): string {
  const normalizedPrefix = normalizeIdPart(prefix, "COOP", 10);
  const actor = normalizeIdPart(inferActor(root), "USER", 10);
  const date = shortDateToken();
  const existing = new Set(existingIds.map((id) => id.toUpperCase()));

  for (let attempt = 0; attempt < 32; attempt += 1) {
    const candidate = `${normalizedPrefix}-${actor}-${date}-${randomToken()}`;
    if (!existing.has(candidate)) {
      return candidate;
    }
  }

  throw new Error("Unable to generate a unique id. Retry or pass --id.");
}

export function previewNamingTemplate(template: string, context: IdGenerationContext, root = process.cwd()): string {
  const config = readCoopConfig(root);
  const usedTemplate = template.trim().length > 0 ? template : config.idNamingTemplates[context.entityType];
  const referencedTokens = extractTemplateTokens(usedTemplate);
  for (const token of referencedTokens) {
    if (!isBuiltInNamingToken(token) && !config.idTokens[token.toLowerCase()]) {
      throw new Error(`Naming template references unknown token <${token}>.`);
    }
  }
  const contextMap = buildIdContext(root, config, context);
  const rendered = renderNamingTemplate(usedTemplate, {
    ...contextMap,
    RAND: "AB12CD34",
    YYMMDD: "260320",
    USER: "PKVSI",
  }, context.entityType);
  return rendered.replace(SEQ_MARKER, "1");
}

export function generateConfiguredId(root: string, existingIds: string[], context: IdGenerationContext): string {
  const config = readCoopConfig(root);
  const template = config.idNamingTemplates[context.entityType];
  const referencedTokens = extractTemplateTokens(template);
  for (const token of referencedTokens) {
    if (isBuiltInNamingToken(token)) {
      continue;
    }
    if (!config.idTokens[token.toLowerCase()]) {
      throw new Error(`Naming template references unknown token <${token}>.`);
    }
    const normalizedToken = token.toLowerCase();
    const hasField =
      context.fields && Object.keys(context.fields).some((key) => normalizeNamingTokenName(key) === normalizedToken);
    if (!hasField && !config.idTokens[normalizedToken]?.default) {
      throw new Error(`Naming template requires token <${token}>. Pass --${token.toLowerCase()} <value>.`);
    }
  }
  const contextMap = buildIdContext(root, config, context);
  const existing = existingIds.map((id) => id.toUpperCase());

  for (let attempt = 0; attempt < 32; attempt += 1) {
    const rendered = renderNamingTemplate(template, {
      ...contextMap,
      RAND: randomToken(),
    }, context.entityType);
    const seqMarker = SEQ_MARKER;
    const normalizedRendered = context.entityType === "track" || context.entityType === "delivery" ? rendered : rendered.toUpperCase();

    if (!normalizedRendered.includes(seqMarker)) {
      if (!existing.includes(normalizedRendered.toUpperCase())) {
        return normalizedRendered;
      }
      continue;
    }

    const [prefix, suffix] = normalizedRendered.split(seqMarker);
    const nextSeq = sequenceForPattern(existing, prefix ?? "", suffix ?? "");
    const seq = padSequence(nextSeq, config.idSeqPadding);
    const candidate = `${prefix ?? ""}${seq}${suffix ?? ""}`
      .replace(/-+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!existing.includes(candidate.toUpperCase())) {
      return candidate;
    }
  }

  throw new Error("Unable to generate a unique id with configured id.naming. Retry or pass --id.");
}
