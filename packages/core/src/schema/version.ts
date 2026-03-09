import fs from "node:fs";
import path from "node:path";

export const CURRENT_SCHEMA_VERSION = 2;

function schemaVersionFile(coopDir: string): string {
  return path.join(coopDir, "schema-version");
}

export function read_schema_version(coopDir: string): number {
  const filePath = schemaVersionFile(coopDir);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing schema-version file at ${filePath}.`);
  }

  const raw = fs.readFileSync(filePath, "utf8").trim();
  if (!raw) {
    throw new Error(`Schema version file is empty at ${filePath}.`);
  }

  const version = Number(raw);
  if (!Number.isInteger(version) || version <= 0) {
    throw new Error(`Invalid schema version '${raw}' in ${filePath}.`);
  }

  return version;
}

export function write_schema_version(coopDir: string, version: number): void {
  if (!Number.isInteger(version) || version <= 0) {
    throw new Error(`Schema version must be a positive integer. Received: ${String(version)}.`);
  }

  const filePath = schemaVersionFile(coopDir);
  fs.writeFileSync(filePath, `${version}\n`, "utf8");
}

