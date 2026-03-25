import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

import { readCoopIdentity } from "./repo";

export type WorkingContext = {
  track?: string;
  delivery?: string;
  version?: string;
};

type PersistedWorkingContext = {
  repo_root: string;
  project_id: string;
  updated_at: string;
  values: WorkingContext;
};

function stableKey(root: string, projectId: string): string {
  return crypto.createHash("sha256").update(`${path.resolve(root)}::${projectId}`).digest("hex").slice(0, 16);
}

function contextFilePath(root: string, coopHome: string): string {
  const identity = readCoopIdentity(root);
  return path.join(coopHome, "contexts", `${stableKey(root, identity.id)}.json`);
}

function readPersistedContext(root: string, coopHome: string): PersistedWorkingContext | null {
  const filePath = contextFilePath(root, coopHome);
  if (!fs.existsSync(filePath)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8")) as PersistedWorkingContext;
  } catch {
    return null;
  }
}

export function readWorkingContext(root: string, coopHome: string): WorkingContext {
  return readPersistedContext(root, coopHome)?.values ?? {};
}

export function writeWorkingContext(root: string, coopHome: string, values: WorkingContext): WorkingContext {
  const identity = readCoopIdentity(root);
  const filePath = contextFilePath(root, coopHome);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const normalized: WorkingContext = {
    track: values.track?.trim() || undefined,
    delivery: values.delivery?.trim() || undefined,
    version: values.version?.trim() || undefined,
  };
  const payload: PersistedWorkingContext = {
    repo_root: path.resolve(root),
    project_id: identity.id,
    updated_at: new Date().toISOString(),
    values: normalized,
  };
  fs.writeFileSync(filePath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  return normalized;
}

export function updateWorkingContext(
  root: string,
  coopHome: string,
  patch: Partial<WorkingContext>,
): WorkingContext {
  return writeWorkingContext(root, coopHome, { ...readWorkingContext(root, coopHome), ...patch });
}

export function clearWorkingContext(
  root: string,
  coopHome: string,
  scope: "track" | "delivery" | "version" | "all",
): WorkingContext {
  if (scope === "all") {
    const filePath = contextFilePath(root, coopHome);
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
    return {};
  }
  const next = { ...readWorkingContext(root, coopHome) };
  delete next[scope];
  return writeWorkingContext(root, coopHome, next);
}

export function resolveContextValue(
  explicit: string | undefined,
  contextValue: string | undefined,
  sharedDefault?: string,
): string | undefined {
  return explicit?.trim() || contextValue?.trim() || sharedDefault?.trim() || undefined;
}
