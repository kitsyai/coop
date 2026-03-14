import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

import { stringifyFrontmatter, parseFrontmatterContent, parseYamlContent, stringifyYamlContent } from "@kitsy/coop-core";

type MergeKind = "task" | "delivery";

type MergeResult = {
  ok: boolean;
  output: string;
};

type ParsedTaskDoc = {
  frontmatter: Record<string, unknown>;
  body: string;
};

const STATUS_RANK: Record<string, number> = {
  blocked: 0,
  canceled: 0,
  todo: 1,
  in_progress: 2,
  in_review: 3,
  done: 4,
};

function deepEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function asTimestamp(value: unknown): number {
  if (typeof value !== "string" || value.trim().length === 0) return 0;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : 0;
}

function parseTaskDocument(content: string, source: string): ParsedTaskDoc {
  const parsed = parseFrontmatterContent(content, source);
  return {
    frontmatter: parsed.frontmatter,
    body: parsed.body,
  };
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((entry) => String(entry)).filter(Boolean);
}

function unionDependsOn(ours: unknown, theirs: unknown): string[] {
  return Array.from(new Set([...asStringArray(ours), ...asStringArray(theirs)]));
}

function mergeStatus(
  baseStatus: unknown,
  oursStatus: unknown,
  theirsStatus: unknown,
): string {
  const base = typeof baseStatus === "string" ? baseStatus : "todo";
  const ours = typeof oursStatus === "string" ? oursStatus : base;
  const theirs = typeof theirsStatus === "string" ? theirsStatus : base;
  if (ours === theirs) return ours;
  const oursRank = STATUS_RANK[ours] ?? -1;
  const theirsRank = STATUS_RANK[theirs] ?? -1;
  if (oursRank === theirsRank) return ours;
  return oursRank > theirsRank ? ours : theirs;
}

function chooseFieldValue(
  key: string,
  baseValue: unknown,
  oursValue: unknown,
  theirsValue: unknown,
  oursUpdated: number,
  theirsUpdated: number,
): unknown {
  if (key === "depends_on") {
    return unionDependsOn(oursValue, theirsValue);
  }
  if (key === "status") {
    return mergeStatus(baseValue, oursValue, theirsValue);
  }

  const oursChanged = !deepEqual(oursValue, baseValue);
  const theirsChanged = !deepEqual(theirsValue, baseValue);

  if (oursChanged && !theirsChanged) return oursValue;
  if (theirsChanged && !oursChanged) return theirsValue;
  if (!oursChanged && !theirsChanged) return oursValue;
  return oursUpdated >= theirsUpdated ? oursValue : theirsValue;
}

export function mergeTaskFrontmatter(
  base: Record<string, unknown>,
  ours: Record<string, unknown>,
  theirs: Record<string, unknown>,
): Record<string, unknown> {
  const keys = new Set<string>([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)]);
  const output: Record<string, unknown> = {};
  const oursUpdated = asTimestamp(ours.updated);
  const theirsUpdated = asTimestamp(theirs.updated);

  for (const key of keys) {
    const merged = chooseFieldValue(key, base[key], ours[key], theirs[key], oursUpdated, theirsUpdated);
    if (merged !== undefined) {
      output[key] = merged;
    }
  }

  return output;
}

function mergeTextWithGit(ancestor: string, ours: string, theirs: string): MergeResult {
  const result = spawnSync("git", ["merge-file", "-p", ours, ancestor, theirs], {
    encoding: "utf8",
    windowsHide: true,
  });

  const stdout = result.stdout ?? "";
  const code = result.status ?? 1;
  if (code === 0) {
    return { ok: true, output: stdout };
  }
  return { ok: false, output: stdout };
}

function mergeTaskFile(ancestorPath: string, oursPath: string, theirsPath: string): number {
  const ancestorRaw = fs.readFileSync(ancestorPath, "utf8");
  const oursRaw = fs.readFileSync(oursPath, "utf8");
  const theirsRaw = fs.readFileSync(theirsPath, "utf8");

  const ancestor = parseTaskDocument(ancestorRaw, ancestorPath);
  const ours = parseTaskDocument(oursRaw, oursPath);
  const theirs = parseTaskDocument(theirsRaw, theirsPath);

  const mergedFrontmatter = mergeTaskFrontmatter(ancestor.frontmatter, ours.frontmatter, theirs.frontmatter);

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "coop-merge-body-"));
  try {
    const ancestorBody = path.join(tempDir, "ancestor.md");
    const oursBody = path.join(tempDir, "ours.md");
    const theirsBody = path.join(tempDir, "theirs.md");
    fs.writeFileSync(ancestorBody, ancestor.body, "utf8");
    fs.writeFileSync(oursBody, ours.body, "utf8");
    fs.writeFileSync(theirsBody, theirs.body, "utf8");

    const mergedBody = mergeTextWithGit(ancestorBody, oursBody, theirsBody);
    const output = stringifyFrontmatter(mergedFrontmatter, mergedBody.output);
    fs.writeFileSync(oursPath, output, "utf8");
    return mergedBody.ok ? 0 : 1;
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function mergeDeliveryFile(ancestorPath: string, oursPath: string, theirsPath: string): number {
  const ancestor = parseYamlContent<Record<string, unknown>>(fs.readFileSync(ancestorPath, "utf8"), ancestorPath);
  const ours = parseYamlContent<Record<string, unknown>>(fs.readFileSync(oursPath, "utf8"), oursPath);
  const theirs = parseYamlContent<Record<string, unknown>>(fs.readFileSync(theirsPath, "utf8"), theirsPath);
  const oursUpdated = asTimestamp(ours.updated);
  const theirsUpdated = asTimestamp(theirs.updated);
  const base = ancestor;
  const keys = new Set([...Object.keys(base), ...Object.keys(ours), ...Object.keys(theirs)]);
  const merged: Record<string, unknown> = {};

  for (const key of keys) {
    const value = chooseFieldValue(key, base[key], ours[key], theirs[key], oursUpdated, theirsUpdated);
    if (value !== undefined) merged[key] = value;
  }
  fs.writeFileSync(oursPath, stringifyYamlContent(merged), "utf8");
  return 0;
}

export function runMergeDriver(kind: MergeKind, ancestorPath: string, oursPath: string, theirsPath: string): number {
  if (kind === "delivery") {
    return mergeDeliveryFile(ancestorPath, oursPath, theirsPath);
  }
  return mergeTaskFile(ancestorPath, oursPath, theirsPath);
}
