import fs from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { stdin as input, stdout as output } from "node:process";

import type { Command } from "commander";
import { CURRENT_SCHEMA_VERSION, IndexManager, migrate_repository, parseYamlFile, writeYamlFile } from "@kitsy/coop-core";

import {
  coopConfigPath,
  coopDir,
  coopWorkspaceDir,
  ensureCoopInitialized,
  readCoopConfig,
  readWorkspaceConfig,
  repoIdentityId,
  resolveRepoRoot,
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
  name?: string;
  id?: string;
  aliases?: string;
  yes?: boolean;
  interactive?: boolean;
};

type ProjectIdentity = {
  projectName: string;
  projectId: string;
  projectAliases: string[];
};

const COOP_IGNORE_TEMPLATE = `.index/
logs/
tmp/
*.log
*.tmp
`;

function parseTargetVersion(raw: string | undefined): number {
  if (!raw) return CURRENT_SCHEMA_VERSION;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`Invalid target schema version '${raw}'.`);
  }
  return parsed;
}

function writeIfMissing(filePath: string, content: string): void {
  if (!fs.existsSync(filePath)) {
    fs.writeFileSync(filePath, content, "utf8");
  }
}

function ensureGitignoreEntry(root: string, entry: string): void {
  const gitignorePath = path.join(root, ".gitignore");
  if (!fs.existsSync(gitignorePath)) {
    fs.writeFileSync(gitignorePath, `${entry}\n`, "utf8");
    return;
  }
  const content = fs.readFileSync(gitignorePath, "utf8");
  const lines = content.split(/\r?\n/).map((line) => line.trim());
  if (!lines.includes(entry)) {
    const suffix = content.endsWith("\n") ? "" : "\n";
    fs.writeFileSync(gitignorePath, `${content}${suffix}${entry}\n`, "utf8");
  }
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

function normalizeProjectId(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
}

function parseAliases(value: string | undefined): string[] {
  if (!value) return [];
  return Array.from(
    new Set(
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter(Boolean)
        .map((entry) =>
          entry
            .toLowerCase()
            .replace(/[^a-z0-9._-]+/g, "-")
            .replace(/^-+|-+$/g, "")
            .replace(/-+/g, "-"),
        )
        .filter(Boolean),
    ),
  );
}

async function promptProjectIdentity(defaults: ProjectIdentity, options: WorkspaceLayoutOptions): Promise<ProjectIdentity> {
  const rl = createInterface({ input, output });
  const ask = async (question: string, fallback: string) => {
    try {
      const answer = await rl.question(`${question} [${fallback}]: `);
      return answer.trim() || fallback;
    } catch {
      return fallback;
    }
  };

  try {
    const projectName = options.name?.trim() || (await ask("Project name", defaults.projectName));
    const projectIdRaw = options.id?.trim() || (await ask("Project id", defaults.projectId));
    const projectId = normalizeProjectId(projectIdRaw);
    if (!projectId) {
      throw new Error("Invalid project id. Use letters, numbers, and hyphens.");
    }
    const aliasesInput =
      options.aliases !== undefined ? options.aliases : await ask("Aliases (csv, optional)", defaults.projectAliases.join(","));
    return {
      projectName,
      projectId,
      projectAliases: parseAliases(aliasesInput),
    };
  } finally {
    rl.close();
  }
}

async function resolveMigrationIdentity(root: string, options: WorkspaceLayoutOptions): Promise<ProjectIdentity> {
  const existing = readCoopConfig(root);
  const defaults: ProjectIdentity = {
    projectName: existing.projectName || path.basename(root),
    projectId: normalizeProjectId(existing.projectId || repoIdentityId(root)) || repoIdentityId(root),
    projectAliases: options.aliases !== undefined ? parseAliases(options.aliases) : existing.projectAliases,
  };

  const interactive = Boolean(options.interactive || (!options.yes && input.isTTY && output.isTTY));
  if (interactive) {
    return promptProjectIdentity(defaults, options);
  }

  return {
    projectName: options.name?.trim() || defaults.projectName,
    projectId: normalizeProjectId(options.id?.trim() || defaults.projectId) || defaults.projectId,
    projectAliases: options.aliases !== undefined ? parseAliases(options.aliases) : defaults.projectAliases,
  };
}

async function migrateWorkspaceLayout(root: string, options: WorkspaceLayoutOptions): Promise<void> {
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

  const identity = await resolveMigrationIdentity(root, options);
  const projectId = identity.projectId;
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
  console.log(`- name: ${identity.projectName}`);
  console.log(`- aliases: ${identity.projectAliases.length > 0 ? identity.projectAliases.join(", ") : "(none)"}`);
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
    const movedConfig = parseYamlFile<Record<string, unknown>>(movedConfigPath);
    const nextProject =
      typeof movedConfig.project === "object" && movedConfig.project !== null
        ? { ...(movedConfig.project as Record<string, unknown>) }
        : {};
    nextProject.name = identity.projectName;
    nextProject.id = projectId;
    nextProject.aliases = identity.projectAliases;
    const nextHooks =
      typeof movedConfig.hooks === "object" && movedConfig.hooks !== null
        ? { ...(movedConfig.hooks as Record<string, unknown>) }
        : {};
    nextHooks.on_task_transition = `.coop/projects/${projectId}/hooks/on-task-transition.sh`;
    nextHooks.on_delivery_complete = `.coop/projects/${projectId}/hooks/on-delivery-complete.sh`;
    writeYamlFile(movedConfigPath, {
      ...movedConfig,
      project: nextProject,
      hooks: nextHooks,
    });
  }

  const workspace = readWorkspaceConfig(root);
  writeWorkspaceConfig(root, { ...workspace, version: 2, current_project: projectId });
  writeIfMissing(path.join(workspaceDir, ".ignore"), COOP_IGNORE_TEMPLATE);
  writeIfMissing(path.join(workspaceDir, ".gitignore"), COOP_IGNORE_TEMPLATE);
  ensureGitignoreEntry(root, ".coop/logs/");
  ensureGitignoreEntry(root, ".coop/tmp/");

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
    .option("--name <name>", "Project display name")
    .option("--id <id>", "Project id")
    .option("--aliases <csv>", "Comma-separated project aliases")
    .option("-y, --yes", "Use existing project identity defaults without prompting")
    .option("--interactive", "Prompt for project identity during migration")
    .action(async (options: WorkspaceLayoutOptions) => {
      const root = resolveRepoRoot();
      const parentOptions = migrate.opts() as WorkspaceLayoutOptions;
      await migrateWorkspaceLayout(root, {
        ...parentOptions,
        ...options,
        dryRun: Boolean(options.dryRun || parentOptions.dryRun),
      });
    });
}
