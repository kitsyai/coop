import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { coopWorkspaceDir, resolveCoopHome } from "./repo";

export type CliLogEntry = {
  timestamp: string;
  level: "error";
  message: string;
  stack?: string;
  command?: string;
  cwd?: string;
};

function resolveWorkspaceRoot(start = process.cwd()): string | null {
  let current = path.resolve(start);
  const configuredCoopHome = path.resolve(resolveCoopHome());
  const defaultCoopHome = path.resolve(path.join(os.homedir(), ".coop"));
  while (true) {
    const gitDir = path.join(current, ".git");
    const coopDir = coopWorkspaceDir(current);
    const workspaceConfig = path.join(coopDir, "config.yml");

    if (fs.existsSync(gitDir)) {
      return current;
    }
    const resolvedCoopDir = path.resolve(coopDir);
    if (
      resolvedCoopDir !== configuredCoopHome &&
      resolvedCoopDir !== defaultCoopHome &&
      fs.existsSync(workspaceConfig)
    ) {
      return current;
    }

    const parent = path.dirname(current);
    if (parent === current) {
      return null;
    }
    current = parent;
  }
}

export function resolveCliLogFile(start = process.cwd()): string {
  const root = resolveWorkspaceRoot(start);
  if (root) {
    const workspace = coopWorkspaceDir(root);
    return path.join(workspace, "logs", "cli.log");
  }
  return path.join(resolveCoopHome(), "logs", "cli.log");
}

function appendLogEntry(entry: CliLogEntry, logFile: string): void {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.appendFileSync(logFile, `${JSON.stringify(entry)}\n`, "utf8");
}

export function logCliError(error: unknown, start = process.cwd()): string {
  const message = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? (error.stack ?? new Error(message).stack) : new Error(message).stack;
  const entry: CliLogEntry = {
    timestamp: new Date().toISOString(),
    level: "error",
    message,
    stack,
    command: process.argv.slice(2).join(" "),
    cwd: process.cwd(),
  };

  const logFile = resolveCliLogFile(start);
  appendLogEntry(entry, logFile);
  return logFile;
}

function parseLogLine(line: string): CliLogEntry | null {
  try {
    const parsed = JSON.parse(line) as Partial<CliLogEntry>;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.timestamp !== "string") return null;
    if (parsed.level !== "error") return null;
    if (typeof parsed.message !== "string") return null;
    return {
      timestamp: parsed.timestamp,
      level: parsed.level,
      message: parsed.message,
      stack: typeof parsed.stack === "string" ? parsed.stack : undefined,
      command: typeof parsed.command === "string" ? parsed.command : undefined,
      cwd: typeof parsed.cwd === "string" ? parsed.cwd : undefined,
    };
  } catch {
    return null;
  }
}

export function readLastCliLog(start = process.cwd()): CliLogEntry | null {
  const logFile = resolveCliLogFile(start);
  if (!fs.existsSync(logFile)) return null;

  const content = fs.readFileSync(logFile, "utf8");
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const entry = parseLogLine(lines[i] ?? "");
    if (entry) return entry;
  }
  return null;
}
