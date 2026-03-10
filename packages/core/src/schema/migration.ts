import fs from "node:fs";
import path from "node:path";

import { parseFrontmatterFile, stringifyFrontmatter } from "../parser/frontmatter";
import { CURRENT_SCHEMA_VERSION, read_schema_version, write_schema_version } from "./version";

export interface MigrationContext {
  file_path?: string;
  file_mtime_iso?: string;
}

export interface MigrationDefinition {
  from: number;
  to: number;
  description: string;
  migrate: (raw: Record<string, unknown>, context?: MigrationContext) => Record<string, unknown>;
}

export interface MigrationReport {
  from_version: number;
  to_version: number;
  dry_run: boolean;
  files_scanned: number;
  files_changed: number;
  changed_files: string[];
}

export interface MigrateRepositoryOptions {
  dry_run?: boolean;
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function cloneRaw(raw: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
}

function estimate_to_three_point(value: number): {
  optimistic_hours: number;
  expected_hours: number;
  pessimistic_hours: number;
} {
  return {
    optimistic_hours: Number((value * 0.7).toFixed(2)),
    expected_hours: Number(value.toFixed(2)),
    pessimistic_hours: Number((value * 1.8).toFixed(2)),
  };
}

function walk_files(dirPath: string, extensions: Set<string>): string[] {
  if (!fs.existsSync(dirPath)) return [];
  const out: string[] = [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...walk_files(fullPath, extensions));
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

function file_mtime_iso(filePath: string): string {
  const stats = fs.statSync(filePath);
  return stats.mtime.toISOString().slice(0, 10);
}

function migration_v1_to_v2(
  rawTask: Record<string, unknown>,
  context: MigrationContext = {},
): Record<string, unknown> {
  const migrated = { ...rawTask };

  if (migrated.status === "dropped") {
    migrated.status = "canceled";
  }

  if (migrated.type === "task") {
    migrated.type = "chore";
  } else if (migrated.type === "research") {
    migrated.type = "spike";
  }

  if (!Object.prototype.hasOwnProperty.call(migrated, "updated")) {
    migrated.updated = context.file_mtime_iso ?? new Date().toISOString().slice(0, 10);
  }

  if (!Object.prototype.hasOwnProperty.call(migrated, "assignee")) {
    migrated.assignee = null;
  }

  const deliveryRecord = asRecord(migrated.delivery);
  if (deliveryRecord) {
    const include = deliveryRecord.include;
    if (Array.isArray(include)) {
      const first = include.find((entry) => typeof entry === "string");
      migrated.delivery = asString(first) ?? null;
    } else if (typeof include === "string" && include.trim().length > 0) {
      migrated.delivery = include.trim();
    } else {
      migrated.delivery = null;
    }
  }

  const estimate = migrated.estimate;
  if (typeof estimate === "number" && Number.isFinite(estimate) && estimate > 0) {
    migrated.estimate = estimate_to_three_point(estimate);
  } else if (asRecord(estimate)) {
    const estimateRecord = estimate as Record<string, unknown>;
    const hasExpectedHours = typeof estimateRecord.expected_hours === "number" && Number.isFinite(estimateRecord.expected_hours);
    const hasOptimisticHours =
      typeof estimateRecord.optimistic_hours === "number" && Number.isFinite(estimateRecord.optimistic_hours);
    const hasPessimisticHours =
      typeof estimateRecord.pessimistic_hours === "number" && Number.isFinite(estimateRecord.pessimistic_hours);

    if (hasExpectedHours && (!hasOptimisticHours || !hasPessimisticHours)) {
      migrated.estimate = {
        ...estimateRecord,
        optimistic_hours: hasOptimisticHours
          ? estimateRecord.optimistic_hours
          : Number((Number(estimateRecord.expected_hours) * 0.7).toFixed(2)),
        pessimistic_hours: hasPessimisticHours
          ? estimateRecord.pessimistic_hours
          : Number((Number(estimateRecord.expected_hours) * 1.8).toFixed(2)),
      };
    }
  }

  return migrated;
}

export const MIGRATIONS: MigrationDefinition[] = [
  {
    from: 1,
    to: 2,
    description: "COOP schema v1 to v2 task migration.",
    migrate: migration_v1_to_v2,
  },
];

function migration_for_step(fromVersion: number, toVersion: number): MigrationDefinition {
  const found = MIGRATIONS.find((migration) => migration.from === fromVersion && migration.to === toVersion);
  if (!found) {
    throw new Error(`No schema migration registered for v${fromVersion} -> v${toVersion}.`);
  }
  return found;
}

export function migrate_task(
  rawTask: Record<string, unknown>,
  fromVersion: number,
  toVersion: number,
  context: MigrationContext = {},
): Record<string, unknown> {
  if (!Number.isInteger(fromVersion) || fromVersion <= 0) {
    throw new Error(`Invalid fromVersion '${String(fromVersion)}'.`);
  }
  if (!Number.isInteger(toVersion) || toVersion <= 0) {
    throw new Error(`Invalid toVersion '${String(toVersion)}'.`);
  }
  if (fromVersion > toVersion) {
    throw new Error(`Downgrade migration is not supported: v${fromVersion} -> v${toVersion}.`);
  }
  if (fromVersion === toVersion) {
    return cloneRaw(rawTask);
  }

  let current = cloneRaw(rawTask);
  for (let version = fromVersion; version < toVersion; version += 1) {
    const migration = migration_for_step(version, version + 1);
    current = migration.migrate(current, context);
  }
  return current;
}

export function migrate_repository(
  coopDir: string,
  targetVersion: number = CURRENT_SCHEMA_VERSION,
  options: MigrateRepositoryOptions = {},
): MigrationReport {
  if (!Number.isInteger(targetVersion) || targetVersion <= 0) {
    throw new Error(`Target version must be a positive integer. Received: ${String(targetVersion)}.`);
  }

  const dry_run = Boolean(options.dry_run);
  const from_version = read_schema_version(coopDir);
  if (from_version > targetVersion) {
    throw new Error(`Cannot migrate backwards from v${from_version} to v${targetVersion}.`);
  }

  const taskFiles = walk_files(path.join(coopDir, "tasks"), new Set([".md"]));
  const changed_files: string[] = [];

  for (const filePath of taskFiles) {
    const { frontmatter, body } = parseFrontmatterFile(filePath);
    const migrated = migrate_task(frontmatter, from_version, targetVersion, {
      file_path: filePath,
      file_mtime_iso: file_mtime_iso(filePath),
    });

    const before = JSON.stringify(frontmatter);
    const after = JSON.stringify(migrated);
    if (before === after) continue;

    changed_files.push(filePath);
    if (!dry_run) {
      fs.writeFileSync(filePath, stringifyFrontmatter(migrated, body), "utf8");
    }
  }

  if (!dry_run && from_version !== targetVersion) {
    write_schema_version(coopDir, targetVersion);
  }

  return {
    from_version,
    to_version: targetVersion,
    dry_run,
    files_scanned: taskFiles.length,
    files_changed: changed_files.length,
    changed_files,
  };
}

