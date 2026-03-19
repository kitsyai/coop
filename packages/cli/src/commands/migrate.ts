import fs from "node:fs";
import path from "node:path";

import type { Command } from "commander";
import { CURRENT_SCHEMA_VERSION, IndexManager, migrate_repository } from "@kitsy/coop-core";

import {
  coopConfigPath,
  coopDir,
  coopWorkspaceDir,
  ensureCoopInitialized,
  readCoopConfig,
  readWorkspaceConfig,
  repoIdentityId,
  resolveRepoRoot,
  writeCoopConfig,
  writeWorkspaceConfig,
} from "../utils/repo";

type MigrateOptions = {
  dryRun?: boolean;
  to?: string;
};

type WorkspaceLayoutOptions = {
  dryRun?: boolean;
  to?: string;
  force?: boolean;
};

function parseTargetVersion(raw: string | undefined): number {
  if (!raw) return CURRENT_SCHEMA_VERSION;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid target schema version '${raw}'.`);
  }
  return parsed;
}

function legacyWorkspaceProjectEntries(root: string): string[] {
  const workspaceDir = coopWorkspaceDir(root);
  return [
    "config.yml",
    "schema-version",
    "ideas",
    "tasks",
    "tracks",
    "deliveries",
    "resources",
    "templates",
    "plugins",
    "hooks",
    "runs",
    "decisions",
    "history",
    ".index",
    "views",
    "backlog",
    "plans",
    "releases",
  ].filter((entry) => fs.existsSync(path.join(workspaceDir, entry)));
}

function migrateWorkspaceLayout(root: string, options: WorkspaceLayoutOptions): void {
  const target = (options.to ?? "").trim().toLowerCase();
  if (target !== "v2") {
    throw new Error(`Unsupported workspace-layout target '${options.to ?? ""}'. Expected 'v2'.`);
  }

  const workspaceDir = coopWorkspaceDir(root);
  if (!fs.existsSync(workspaceDir)) {
    throw new Error("Missing .coop directory. Run 'coop init' first.");
  }

  const projectsDir = path.join(workspaceDir, "projects");
  const legacyEntries = legacyWorkspaceProjectEntries(root);
  if (legacyEntries.length === 0 && fs.existsSync(projectsDir)) {
    console.log("[COOP] workspace layout already uses v2.");
    return;
  }

  const projectConfig = readCoopConfig(root);
  const projectId = projectConfig.projectId || repoIdentityId(root);
  const projectRoot = path.join(projectsDir, projectId);
  if (fs.existsSync(projectRoot) && !options.force) {
    throw new Error(`Project destination '${path.relative(root, projectRoot)}' already exists. Re-run with --force.`);
  }

  const changed: string[] = legacyEntries.map((entry) => `${path.join(".coop", entry)} -> ${path.join(".coop", "projects", projectId, entry)}`);
  changed.push(`.coop/config.yml -> workspace current_project=${projectId}`);

  console.log(`Workspace layout migration (${options.dryRun ? "DRY RUN" : "APPLY"})`);
  console.log(`- from: v1 flat layout`);
  console.log(`- to:   v2 multi-project layout`);
  console.log(`- project: ${projectId}`);
  console.log(`- entries: ${legacyEntries.length}`);
  for (const entry of changed) {
    console.log(`  - ${entry}`);
  }

  if (options.dryRun) {
    console.log("- no files were modified.");
    return;
  }

  fs.mkdirSync(projectsDir, { recursive: true });
  fs.mkdirSync(projectRoot, { recursive: true });
  for (const entry of legacyEntries) {
    const source = path.join(workspaceDir, entry);
    const destination = path.join(projectRoot, entry);
    if (fs.existsSync(destination)) {
      if (!options.force) {
        throw new Error(`Destination '${path.relative(root, destination)}' already exists.`);
      }
      fs.rmSync(destination, { recursive: true, force: true });
    }
    fs.renameSync(source, destination);
  }

  const movedConfigPath = path.join(projectRoot, "config.yml");
  if (fs.existsSync(movedConfigPath)) {
    const movedConfig = readCoopConfig(root, projectId).raw;
    const nextHooks =
      typeof movedConfig.hooks === "object" && movedConfig.hooks !== null
        ? { ...(movedConfig.hooks as Record<string, unknown>) }
        : {};
    nextHooks.on_task_transition = `.coop/projects/${projectId}/hooks/on-task-transition.sh`;
    nextHooks.on_delivery_complete = `.coop/projects/${projectId}/hooks/on-delivery-complete.sh`;
    writeCoopConfig(root, {
      ...movedConfig,
      hooks: nextHooks,
    });
  }

  const workspace = readWorkspaceConfig(root);
  writeWorkspaceConfig(root, { ...workspace, version: 2, current_project: projectId });

  const manager = new IndexManager(projectRoot);
  manager.build_full_index();
  console.log(`[COOP] migrated workspace to v2 at ${path.relative(root, projectRoot)}`);
}

export function registerMigrateCommand(program: Command): void {
  const migrate = program
    .command("migrate")
    .description("Migrate COOP data and workspace layouts")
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

  migrate
    .command("workspace-layout")
    .description("Migrate a flat v1 workspace layout to the v2 multi-project layout")
    .option("--dry-run", "Preview migration without writing files")
    .option("--to <version>", "Target workspace layout version", "v2")
    .option("--force", "Overwrite an existing destination project directory")
    .action((options: WorkspaceLayoutOptions) => {
      const root = resolveRepoRoot();
      migrateWorkspaceLayout(root, options);
    });
}
