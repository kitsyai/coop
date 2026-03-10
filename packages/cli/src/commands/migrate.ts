import path from "node:path";

import type { Command } from "commander";
import { CURRENT_SCHEMA_VERSION, migrate_repository } from "@kitsy/coop-core";

import { coopDir, ensureCoopInitialized, resolveRepoRoot } from "../utils/repo";

type MigrateOptions = {
  dryRun?: boolean;
  to?: string;
};

function parseTargetVersion(raw: string | undefined): number {
  if (!raw) return CURRENT_SCHEMA_VERSION;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid target schema version '${raw}'.`);
  }
  return parsed;
}

export function registerMigrateCommand(program: Command): void {
  program
    .command("migrate")
    .description("Migrate .coop data to a schema version")
    .option("--dry-run", "Preview migration without writing files")
    .option("--to <version>", "Target schema version", String(CURRENT_SCHEMA_VERSION))
    .action((options: MigrateOptions) => {
      const root = resolveRepoRoot();
      ensureCoopInitialized(root);
      const target = parseTargetVersion(options.to);
      const report = migrate_repository(coopDir(root), target, {
        dry_run: Boolean(options.dryRun),
      });

      const mode = report.dry_run ? "DRY RUN" : "APPLY";
      console.log(`Schema migration (${mode})`);
      console.log(`- from: v${report.from_version}`);
      console.log(`- to:   v${report.to_version}`);
      console.log(`- files scanned: ${report.files_scanned}`);
      console.log(`- files changed: ${report.files_changed}`);
      if (report.changed_files.length > 0) {
        console.log("- changed files:");
        for (const filePath of report.changed_files) {
          console.log(`  - ${path.relative(root, filePath)}`);
        }
      }
      if (report.dry_run) {
        console.log("- no files were modified.");
      } else {
        console.log(`- schema-version updated to v${report.to_version}`);
      }
    });
}
