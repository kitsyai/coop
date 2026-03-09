import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";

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

export function defaultCoopAuthor(root: string): string {
  const actor = inferActor(root);
  return actor.trim() || "unknown";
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
