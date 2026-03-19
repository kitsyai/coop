import fs from "node:fs";
import path from "node:path";

import { parseYamlFile, writeYamlFile } from "./parser";
import type { CoopConfig } from "./models";

export type CoopWorkspaceConfig = {
  version?: number;
  current_project?: string;
};

export type CoopProjectRef = {
  id: string;
  name: string;
  aliases: string[];
  root: string;
  repo_root: string;
  layout: "legacy" | "v2";
};

type ResolveProjectOptions = {
  project?: string;
  require?: boolean;
};

const COOP_DIR_NAME = ".coop";

function sanitizeProjectId(value: string, fallback: string): string {
  const normalized = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-+/g, "-");
  return normalized || fallback;
}

export function coop_workspace_dir(repoRoot: string): string {
  return path.join(path.resolve(repoRoot), COOP_DIR_NAME);
}

export function coop_projects_dir(repoRoot: string): string {
  return path.join(coop_workspace_dir(repoRoot), "projects");
}

export function coop_workspace_config_path(repoRoot: string): string {
  return path.join(coop_workspace_dir(repoRoot), "config.yml");
}

export function coop_project_root(repoRoot: string, projectId: string): string {
  return path.join(coop_projects_dir(repoRoot), projectId);
}

export function coop_project_config_path(projectRoot: string): string {
  return path.join(projectRoot, "config.yml");
}

export function repo_default_project_id(repoRoot: string): string {
  return sanitizeProjectId(path.basename(path.resolve(repoRoot)), "workspace");
}

export function repo_default_project_name(repoRoot: string): string {
  const base = path.basename(path.resolve(repoRoot)).trim();
  return base || "COOP Workspace";
}

export function has_v2_projects_layout(repoRoot: string): boolean {
  return fs.existsSync(coop_projects_dir(repoRoot));
}

export function has_legacy_project_layout(repoRoot: string): boolean {
  const workspaceDir = coop_workspace_dir(repoRoot);
  return (
    fs.existsSync(workspaceDir) &&
    fs.existsSync(path.join(workspaceDir, "config.yml")) &&
    !fs.existsSync(coop_projects_dir(repoRoot))
  );
}

export function read_workspace_config(repoRoot: string): CoopWorkspaceConfig {
  const configPath = coop_workspace_config_path(repoRoot);
  if (!fs.existsSync(configPath) || has_legacy_project_layout(repoRoot)) {
    return { version: 2 };
  }
  return parseYamlFile<CoopWorkspaceConfig>(configPath);
}

export function write_workspace_config(repoRoot: string, config: CoopWorkspaceConfig): void {
  fs.mkdirSync(coop_workspace_dir(repoRoot), { recursive: true });
  writeYamlFile(coop_workspace_config_path(repoRoot), {
    version: config.version ?? 2,
    ...(config.current_project ? { current_project: config.current_project } : {}),
  });
}

export function read_project_config(projectRoot: string): CoopConfig {
  return parseYamlFile<CoopConfig>(coop_project_config_path(projectRoot));
}

function project_ref_from_config(repoRoot: string, projectRoot: string, layout: "legacy" | "v2"): CoopProjectRef {
  const config = read_project_config(projectRoot);
  const repoName = repo_default_project_name(repoRoot);
  const fallbackId = repo_default_project_id(repoRoot);
  return {
    id: sanitizeProjectId(config.project?.id ?? fallbackId, fallbackId),
    name: config.project?.name?.trim() || repoName,
    aliases: Array.isArray(config.project?.aliases)
      ? config.project.aliases.filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      : [],
    root: projectRoot,
    repo_root: path.resolve(repoRoot),
    layout,
  };
}

export function list_projects(repoRoot: string): CoopProjectRef[] {
  if (has_v2_projects_layout(repoRoot)) {
    const projectsDir = coop_projects_dir(repoRoot);
    return fs
      .readdirSync(projectsDir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(projectsDir, entry.name))
      .filter((projectRoot) => fs.existsSync(coop_project_config_path(projectRoot)))
      .map((projectRoot) => project_ref_from_config(repoRoot, projectRoot, "v2"))
      .sort((a, b) => a.id.localeCompare(b.id));
  }

  if (has_legacy_project_layout(repoRoot)) {
    return [project_ref_from_config(repoRoot, coop_workspace_dir(repoRoot), "legacy")];
  }

  return [];
}

export function resolve_project(repoRoot: string, options: ResolveProjectOptions = {}): CoopProjectRef {
  const projects = list_projects(repoRoot);
  const requested = options.project?.trim().toLowerCase();

  if (requested) {
    const match = projects.find(
      (project) =>
        project.id.toLowerCase() === requested ||
        project.name.toLowerCase() === requested ||
        project.aliases.some((alias) => alias.toLowerCase() === requested),
    );
    if (!match) {
      throw new Error(`Project '${options.project}' not found.`);
    }
    return match;
  }

  if (projects.length === 1) {
    return projects[0]!;
  }

  const workspaceConfig = read_workspace_config(repoRoot);
  if (workspaceConfig.current_project) {
    const match = projects.find((project) => project.id === workspaceConfig.current_project);
    if (match) return match;
  }

  if (!options.require && projects.length === 0) {
    return {
      id: repo_default_project_id(repoRoot),
      name: repo_default_project_name(repoRoot),
      aliases: [],
      root: coop_project_root(repoRoot, repo_default_project_id(repoRoot)),
      repo_root: path.resolve(repoRoot),
      layout: "v2",
    };
  }

  if (projects.length === 0) {
    throw new Error("No COOP project found. Run 'coop init'.");
  }

  throw new Error("Multiple COOP projects found. Pass --project <id> or run 'coop project use <id>'.");
}

export function ensure_workspace_layout(repoRoot: string): string {
  const workspaceDir = coop_workspace_dir(repoRoot);
  fs.mkdirSync(workspaceDir, { recursive: true });
  fs.mkdirSync(coop_projects_dir(repoRoot), { recursive: true });
  return workspaceDir;
}

export function is_project_initialized(projectRoot: string): boolean {
  return fs.existsSync(coop_project_config_path(projectRoot));
}
